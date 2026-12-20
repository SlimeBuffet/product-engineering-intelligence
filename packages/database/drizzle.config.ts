import { defineConfig } from "drizzle-kit";
import { fileURLToPath } from "node:url";

const packageDirectory = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  dialect: "postgresql",
  schema: `${packageDirectory}src/schema/index.ts`,
  out: `${packageDirectory}drizzle`,
  dbCredentials: {
    url:
      process.env["DATABASE_URL"] ??
      "postgresql://pei:pei-local-only@127.0.0.1:5432/pei",
  },
  migrations: {
    schema: "drizzle",
    table: "__drizzle_migrations",
  },
  strict: true,
  verbose: true,
});
