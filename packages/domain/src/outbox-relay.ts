import type { OutboxEnvelope } from "@pei/contracts";

export interface OutboxLease {
  messageId: string;
  claimToken: string;
  attempt: number;
  leaseExpiresAt: Date;
  envelope: OutboxEnvelope;
}

export interface ClaimOutboxOptions {
  now: Date;
  limit: number;
  leaseMs: number;
}

export interface RetryOutboxOptions {
  messageId: string;
  claimToken: string;
  availableAt: Date;
  deadLetter: boolean;
  errorCode: string;
}

export interface OutboxRelayStore {
  claimAvailableMessages(options: ClaimOutboxOptions): Promise<OutboxLease[]>;
  markPublished(
    messageId: string,
    claimToken: string,
    publishedAt: Date,
  ): Promise<boolean>;
  scheduleRetry(options: RetryOutboxOptions): Promise<boolean>;
}

export interface OutboxPublisher {
  /**
   * Delivery is at-least-once. Consumers should use envelope.messageId as
   * their idempotency key because a process can crash after publish and
   * before the outbox row is acknowledged.
   */
  publish(envelope: OutboxEnvelope): Promise<void>;
}

export interface OutboxRelayOptions {
  now?: () => Date;
  batchSize?: number;
  leaseMs?: number;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

export interface OutboxRelayResult {
  claimed: number;
  published: number;
  retried: number;
  deadLettered: number;
  staleClaims: number;
}

function normalizeErrorCode(error: unknown): string {
  const raw =
    error instanceof Error && error.name.trim() ? error.name : "PUBLISH_FAILED";
  return raw.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "PUBLISH_FAILED";
}

export class OutboxRelay {
  private readonly now: () => Date;
  private readonly batchSize: number;
  private readonly leaseMs: number;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;

  constructor(
    private readonly store: OutboxRelayStore,
    private readonly publisher: OutboxPublisher,
    options: OutboxRelayOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.batchSize = options.batchSize ?? 25;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.maxAttempts = options.maxAttempts ?? 8;
    this.baseBackoffMs = options.baseBackoffMs ?? 1_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 300_000;

    if (
      !Number.isInteger(this.batchSize) ||
      this.batchSize < 1 ||
      this.batchSize > 500
    ) {
      throw new Error("batchSize must be an integer between 1 and 500.");
    }
    if (
      !Number.isInteger(this.leaseMs) ||
      this.leaseMs < 1_000 ||
      this.leaseMs > 600_000
    ) {
      throw new Error("leaseMs must be an integer between 1000 and 600000.");
    }
    if (
      !Number.isInteger(this.maxAttempts) ||
      this.maxAttempts < 1 ||
      this.maxAttempts > 100
    ) {
      throw new Error("maxAttempts must be an integer between 1 and 100.");
    }
    if (
      !Number.isInteger(this.baseBackoffMs) ||
      this.baseBackoffMs < 1 ||
      this.baseBackoffMs > 300_000
    ) {
      throw new Error("baseBackoffMs must be an integer between 1 and 300000.");
    }
    if (
      !Number.isInteger(this.maxBackoffMs) ||
      this.maxBackoffMs < this.baseBackoffMs ||
      this.maxBackoffMs > 3_600_000
    ) {
      throw new Error(
        "maxBackoffMs must be between baseBackoffMs and 3600000.",
      );
    }
  }

  async runOnce(): Promise<OutboxRelayResult> {
    const startedAt = this.now();
    const leases = await this.store.claimAvailableMessages({
      now: startedAt,
      limit: this.batchSize,
      leaseMs: this.leaseMs,
    });
    const result: OutboxRelayResult = {
      claimed: leases.length,
      published: 0,
      retried: 0,
      deadLettered: 0,
      staleClaims: 0,
    };

    for (const lease of leases) {
      try {
        await this.publisher.publish(lease.envelope);
        const acknowledged = await this.store.markPublished(
          lease.messageId,
          lease.claimToken,
          this.now(),
        );
        if (acknowledged) result.published += 1;
        else result.staleClaims += 1;
      } catch (error) {
        const deadLetter = lease.attempt >= this.maxAttempts;
        const exponent = Math.min(lease.attempt - 1, 30);
        const delay = Math.min(
          this.maxBackoffMs,
          this.baseBackoffMs * 2 ** exponent,
        );
        const scheduled = await this.store.scheduleRetry({
          messageId: lease.messageId,
          claimToken: lease.claimToken,
          availableAt: new Date(this.now().getTime() + delay),
          deadLetter,
          errorCode: normalizeErrorCode(error),
        });

        if (!scheduled) {
          result.staleClaims += 1;
        } else if (deadLetter) {
          result.deadLettered += 1;
        } else {
          result.retried += 1;
        }
      }
    }

    return result;
  }
}
