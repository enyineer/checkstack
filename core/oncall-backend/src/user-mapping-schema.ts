import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Manual mapping of an external schedule provider's person to a Checkstack
 * user, for the people whose email does not match a verified Checkstack email.
 * Keyed by the provider, the connection it was read through (a company can
 * connect two GoAlert instances) and the provider's own person id.
 *
 * `user_id` is a Checkstack user id (an auth-plugin id, no foreign key across
 * plugins); a deleted user's rows are removed by the user-deleted hook.
 */
export const externalUserMappings = pgTable(
  "external_user_mappings",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id").notNull(),
    /** Integration connection id; empty when the provider has no connection. */
    connectionRef: text("connection_ref").notNull().default(""),
    externalId: text("external_id").notNull(),
    /** The provider's display name when mapped, for the admin's list. */
    externalName: text("external_name"),
    userId: text("user_id").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    externalUnique: uniqueIndex("external_user_mappings_external_unique").on(
      t.providerId,
      t.connectionRef,
      t.externalId,
    ),
    userIdx: index("external_user_mappings_user_idx").on(t.userId),
  }),
);
