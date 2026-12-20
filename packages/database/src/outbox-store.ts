import { randomUUID } from "node:crypto";

import type { OutboxEnvelope } from "@pei/contracts";
import type { OutboxLease, OutboxRelayStore } from "@pei/domain";
import type { Pool, PoolClient } from "pg";

interface ClaimedOutboxRow {
  id: string;
  attempts: number;
  envelope: OutboxEnvelope;
}

async function withClient<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    return await operation(client);
  } finally {
    client.release();
  }
}

export function createOutboxRelayStore(pool: Pool): OutboxRelayStore {
  return {
    claimAvailableMessages: async ({ now, limit, leaseMs }) =>
      withClient(pool, async (client) => {
        await client.query("begin");
        try {
          const selected = await client.query<ClaimedOutboxRow>(
            `select id, attempts, envelope
             from pei.outbox_messages
             where (
               (status = 'pending' and available_at <= $1)
               or
               (status = 'processing' and lease_expires_at <= $1)
             )
             order by available_at asc, created_at asc
             limit $2
             for update skip locked`,
            [now, limit],
          );

          const leases: OutboxLease[] = [];
          const leaseExpiresAt = new Date(now.getTime() + leaseMs);
          for (const row of selected.rows) {
            const claimToken = randomUUID();
            const updated = await client.query<{
              attempts: number;
              envelope: OutboxEnvelope;
            }>(
              `update pei.outbox_messages
               set status = 'processing',
                   attempts = attempts + 1,
                   locked_at = $2,
                   lease_expires_at = $3,
                   claim_token = $4,
                   updated_at = $2
               where id = $1
               returning attempts, envelope`,
              [row.id, now, leaseExpiresAt, claimToken],
            );
            const claimed = updated.rows[0];
            if (!claimed) {
              throw new Error(
                "Claimed outbox row disappeared during its transaction.",
              );
            }
            leases.push({
              messageId: row.id,
              claimToken,
              attempt: claimed.attempts,
              leaseExpiresAt,
              envelope: { ...claimed.envelope, attempt: claimed.attempts },
            });
          }

          await client.query("commit");
          return leases;
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }),

    markPublished: async (messageId, claimToken, publishedAt) =>
      withClient(pool, async (client) => {
        const result = await client.query(
          `update pei.outbox_messages
           set status = 'published',
               published_at = $3,
               locked_at = null,
               lease_expires_at = null,
               claim_token = null,
               last_error = null,
               updated_at = $3
           where id = $1
             and claim_token = $2
             and status = 'processing'`,
          [messageId, claimToken, publishedAt],
        );
        return result.rowCount === 1;
      }),

    scheduleRetry: async ({
      messageId,
      claimToken,
      availableAt,
      deadLetter,
      errorCode,
    }) =>
      withClient(pool, async (client) => {
        const result = await client.query(
          `update pei.outbox_messages
           set status = $4,
               available_at = $3,
               locked_at = null,
               lease_expires_at = null,
               claim_token = null,
               last_error = $5,
               updated_at = now()
           where id = $1
             and claim_token = $2
             and status = 'processing'`,
          [
            messageId,
            claimToken,
            availableAt,
            deadLetter ? "dead" : "pending",
            errorCode,
          ],
        );
        return result.rowCount === 1;
      }),
  };
}

/**
 * Applies a database-only consumer effect at most once per (consumer, message).
 * The processed marker and handler writes share one transaction; the handler
 * must not perform network calls or other non-transactional side effects.
 */
export async function processMessageOnce<TResult>(
  pool: Pool,
  consumerName: string,
  messageId: string,
  handler: (client: PoolClient) => Promise<TResult>,
): Promise<{ processed: boolean; result?: TResult }> {
  if (!consumerName.trim() || consumerName.length > 120) {
    throw new Error("consumerName must contain between 1 and 120 characters.");
  }
  if (!messageId.trim() || messageId.length > 128) {
    throw new Error("messageId must contain between 1 and 128 characters.");
  }

  return withClient(pool, async (client) => {
    await client.query("begin");
    try {
      const inserted = await client.query(
        `insert into pei.processed_messages (consumer_name, message_id)
         values ($1, $2)
         on conflict (consumer_name, message_id) do nothing
         returning message_id`,
        [consumerName, messageId],
      );

      if (inserted.rowCount !== 1) {
        await client.query("commit");
        return { processed: false };
      }

      const result = await handler(client);
      await client.query("commit");
      return { processed: true, result };
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  });
}
