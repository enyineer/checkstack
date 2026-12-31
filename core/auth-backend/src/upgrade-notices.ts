import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import { authRoutes, GUEST_ACCESS_PRESETS, PUBLISHED_CAPABILITY_IDS } from "@checkstack/auth-common";
import type { UpgradeNotice } from "@checkstack/updates-backend-api";
import { and, count, eq, inArray, ne, sql } from "drizzle-orm";
import * as schema from "./schema";
import { ADMIN_ROLE_ID, ANONYMOUS_ROLE_ID } from "./role-ids";

/** What a guest needs to look around: anything beyond published pages and walls. */
export const BROWSING_CAPABILITY_IDS =
  GUEST_ACCESS_PRESETS.find((preset) => preset.id === "degraded-systems")?.capabilityIds.filter(
    (id) => !PUBLISHED_CAPABILITY_IDS.includes(id),
  ) ?? [];

const section = (id: string): string =>
  resolveRoute(authRoutes.routes.accessSection, { section: id });

/** What the access model of 1.0 changed for an upgraded instance. */
export function authUpgradeNotices({
  db,
  hasExternalSignIn,
}: {
  db: SafeDatabase<typeof schema>;
  /** Whether a sign-in method other than the password is on. */
  hasExternalSignIn: () => Promise<boolean>;
}): UpgradeNotice[] {
  return [
    {
      id: "unstable-external-identity",
      since: "1.0.0",
      kind: "action",
      label: "Your identity provider does not identify people reliably",
      body:
        "At least one person arrives with a new identity at every sign-in, so Checkstack cannot recognize them and asks for approval each time. With SAML this is a transient NameID: in your identity provider, set the NameID format of the Checkstack application to persistent (urn:oasis:names:tc:SAML:2.0:nameid-format:persistent). Each person's next sign-in then needs one last approval.",
      link: { label: "Link requests", href: section("link-requests") },
      applies: async () => {
        // The old release added one account row per sign-in for such a person;
        // the current one records a link request although they are connected.
        const { account, accountLinkRequest } = schema;
        const [repeated] = await db
          .select({ n: count() })
          .from(account)
          .where(ne(account.providerId, "credential"))
          .groupBy(account.userId, account.providerId)
          .having(sql`count(*) > 1`)
          .limit(1);
        if (repeated) return true;
        const [again] = await db
          .select({ id: accountLinkRequest.id })
          .from(accountLinkRequest)
          .innerJoin(
            account,
            and(
              eq(account.userId, accountLinkRequest.targetUserId),
              eq(account.providerId, accountLinkRequest.providerId),
            ),
          )
          .where(eq(accountLinkRequest.status, "pending"))
          .limit(1);
        return again !== undefined;
      },
    },
    {
      id: "guests-see-nothing",
      since: "1.0.0",
      kind: "changed",
      label: "Visitors who are not signed in see nothing by default",
      body:
        "Published status pages, wall links and public dashboards keep working, but a public dashboard shows visitors only what they may see. Choose what that is under Visitors.",
      link: { label: "Visitors", href: section("guests") },
      applies: async () => {
        const [granted] = await db
          .select({ id: schema.roleCapability.capabilityId })
          .from(schema.roleCapability)
          .where(
            and(
              eq(schema.roleCapability.roleId, ANONYMOUS_ROLE_ID),
              inArray(schema.roleCapability.capabilityId, BROWSING_CAPABILITY_IDS),
            ),
          )
          .limit(1);
        return granted === undefined;
      },
    },
    {
      id: "sign-ins-need-approval",
      since: "1.0.0",
      kind: "changed",
      label: "A new sign-in method is never connected by email alone",
      body:
        "When somebody signs in through LDAP, SAML or GitHub for the first time and the email already belongs to a person here, that person or an administrator has to approve it. People who signed in that way before the upgrade are not affected.",
      link: { label: "Link requests", href: section("link-requests") },
      applies: hasExternalSignIn,
    },
    {
      id: "merged-role-permissions",
      since: "1.0.0",
      kind: "changed",
      label: "Some permissions were merged",
      body:
        "Creating, changing and deleting roles is one permission now, reading the dependency map includes reading dependencies, and sending notifications belongs to responding. A custom role that held only a part holds the whole. Check your custom roles.",
      link: { label: "Roles", href: section("roles") },
      applies: async () => {
        const [custom] = await db
          .select({ id: schema.role.id })
          .from(schema.role)
          .where(and(eq(schema.role.isSystem, false), ne(schema.role.id, ADMIN_ROLE_ID)))
          .limit(1);
        return custom !== undefined;
      },
    },
    {
      id: "team-roles-reach-further",
      since: "1.0.0",
      kind: "changed",
      label: "A team's role on a system covers what belongs to it",
      body:
        "Incidents, maintenances, health checks and SLOs of a system follow the team's role on it, and a private system hides them from everybody else. Only a team with the Owner role on a resource can share it with other teams.",
      link: { label: "Teams", href: section("teams") },
      applies: async () => {
        const [team] = await db.select({ id: schema.team.id }).from(schema.team).limit(1);
        return team !== undefined;
      },
    },
  ];
}
