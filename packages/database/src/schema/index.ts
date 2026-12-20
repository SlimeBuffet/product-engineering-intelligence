import {
  jsonb,
  pgSchema,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const peiSchema = pgSchema("pei");

export const platformMetadata = peiSchema.table("platform_metadata", {
  key: text("key").primaryKey(),
  value: jsonb("value")
    .$type<Record<string, unknown>>()
    .notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
    mode: "date",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
    mode: "date",
  })
    .defaultNow()
    .notNull(),
});

export const schema = {
  platformMetadata,
};
