import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

import type { AppDatabase } from "./index.js";

const packageDirectory = fileURLToPath(new URL("../", import.meta.url));

export const DEFAULT_MIGRATIONS_FOLDER = path.join(
  packageDirectory,
  "drizzle",
);

interface MigrationJournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface MigrationJournal {
  version: string;
  dialect: string;
  entries: MigrationJournalEntry[];
}

interface AppliedMigrationRecord {
  id: number;
  hash: string;
  created_at: string;
}

export interface MigrationEntryStatus {
  tag: string;
  appliedAt: number;
  status: "applied" | "pending" | "drifted";
}

export interface DatabaseMigrationStatus {
  migrations: MigrationEntryStatus[];
  appliedCount: number;
  pendingCount: number;
  driftedCount: number;
  unknownAppliedCount: number;
  isCurrent: boolean;
}

async function readJournal(
  migrationsFolder: string,
): Promise<MigrationJournal> {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const raw = await readFile(journalPath, "utf8");
  const journal = JSON.parse(raw) as MigrationJournal;

  if (
    journal.dialect !== "postgresql" ||
    !Array.isArray(journal.entries) ||
    journal.entries.some(
      (entry) =>
        !Number.isInteger(entry.idx) ||
        !Number.isFinite(entry.when) ||
        !entry.tag ||
        typeof entry.breakpoints !== "boolean",
    )
  ) {
    throw new Error("The Drizzle migration journal is invalid.");
  }

  return journal;
}

export async function migrateDatabase(
  db: AppDatabase,
  migrationsFolder = DEFAULT_MIGRATIONS_FOLDER,
): Promise<void> {
  await migrate(db, {
    migrationsFolder,
    migrationsSchema: "drizzle",
    migrationsTable: "__drizzle_migrations",
  });
}

export async function getMigrationStatus(
  pool: Pool,
  migrationsFolder = DEFAULT_MIGRATIONS_FOLDER,
): Promise<DatabaseMigrationStatus> {
  const journal = await readJournal(migrationsFolder);

  const tableCheck = await pool.query<{ exists: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as exists",
  );

  let appliedRecords: AppliedMigrationRecord[] = [];
  if (tableCheck.rows[0]?.exists) {
    const result = await pool.query<AppliedMigrationRecord>(
      'select id, hash, created_at from "drizzle"."__drizzle_migrations" order by created_at asc',
    );
    appliedRecords = result.rows;
  }

  const appliedByTimestamp = new Map(
    appliedRecords.map((record) => [Number(record.created_at), record]),
  );

  const migrations: MigrationEntryStatus[] = [];
  for (const entry of journal.entries) {
    const record = appliedByTimestamp.get(entry.when);
    if (!record) {
      migrations.push({
        tag: entry.tag,
        appliedAt: entry.when,
        status: "pending",
      });
      continue;
    }

    const migrationSql = await readFile(
      path.join(migrationsFolder, `${entry.tag}.sql`),
      "utf8",
    );
    const expectedHash = createHash("sha256")
      .update(migrationSql)
      .digest("hex");

    migrations.push({
      tag: entry.tag,
      appliedAt: entry.when,
      status: expectedHash === record.hash ? "applied" : "drifted",
    });
  }

  const journalTimestamps = new Set(
    journal.entries.map((entry) => entry.when),
  );
  const unknownAppliedCount = appliedRecords.filter(
    (record) => !journalTimestamps.has(Number(record.created_at)),
  ).length;
  const appliedCount = migrations.filter(
    (entry) => entry.status === "applied",
  ).length;
  const pendingCount = migrations.filter(
    (entry) => entry.status === "pending",
  ).length;
  const driftedCount = migrations.filter(
    (entry) => entry.status === "drifted",
  ).length;

  return {
    migrations,
    appliedCount,
    pendingCount,
    driftedCount,
    unknownAppliedCount,
    isCurrent:
      pendingCount === 0 &&
      driftedCount === 0 &&
      unknownAppliedCount === 0,
  };
}
