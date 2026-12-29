import {
  boolean,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * The persisted component-to-system links a Backstage host reported, plus the
 * audited ignore list (plan v2, decision 8).
 *
 * One row per `(entityRef, systemId)`. `ignored` is the deny list: a rejected
 * annotation link is recorded here and checked before the link is re-applied, so
 * it does not silently re-appear on the next catalog sync. `ignoredBy` /
 * `ignoredAt` are the audit trail. Lives in the shared database, so every pod
 * agrees.
 */
export const backstageEntityLinks = pgTable(
  "backstage_entity_links",
  {
    entityRef: text("entity_ref").notNull(),
    systemId: text("system_id").notNull(),
    location: text("location").notNull(),
    provenance: text("provenance").notNull().default("annotation"),
    /** The import provider whose catalog declares the link (null: a host or a person did). */
    providerId: text("provider_id"),
    ignored: boolean("ignored").notNull().default(false),
    ignoredBy: text("ignored_by"),
    ignoredAt: timestamp("ignored_at", { withTimezone: true }),
    reason: text("reason"),
    reportedAt: timestamp("reported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.entityRef, t.systemId] }),
  }),
);

/**
 * The imported systems that got their owning team from the import. Each gets it
 * once: afterwards the team access of a system belongs to the people, who may
 * change or remove it.
 */
export const backstageSystemOwners = pgTable("backstage_system_owners", {
  systemId: text("system_id").primaryKey(),
  teamId: text("team_id").notNull(),
  assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The Checkstack teams the Backstage import created and manages (plan v2,
 * decision 3). A team marked here is kept in step with its Backstage owner
 * group; one no current group maps to is reported as an orphan. A team a person
 * created by hand is never marked, so the sync never touches it.
 */
export const backstageManagedTeams = pgTable(
  "backstage_managed_teams",
  {
    teamId: text("team_id").primaryKey(),
    /** The provider whose import created this team. */
    providerId: text("provider_id").notNull(),
    /** The Backstage group ref (`group:default/payments`) it syncs with. */
    groupRef: text("group_ref").notNull(),
    teamName: text("team_name").notNull(),
    managedAt: timestamp("managed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    providerIdx: index("backstage_managed_teams_provider_idx").on(t.providerId),
    // One team per (provider, group): the stable external key. A repeated or
    // concurrent sync can never bind a second team to the same Backstage group.
    groupUnique: uniqueIndex("backstage_managed_teams_group_unique").on(
      t.providerId,
      t.groupRef,
    ),
  }),
);

/**
 * The team members the Backstage import added itself. The sync removes a member
 * ONLY when it is recorded here: a member a person added by hand is never
 * removed, so a group losing a member never drops someone added manually.
 */
export const backstageTeamMembers = pgTable(
  "backstage_team_members",
  {
    teamId: text("team_id").notNull(),
    userId: text("user_id").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.teamId, t.userId] }),
  }),
);
