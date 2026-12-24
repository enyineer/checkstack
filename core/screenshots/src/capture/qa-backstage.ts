import { planBackstageImport, planDirectoryMatches, planTeamSync, type BackstageCatalogEntity, type IdentityMappingPreview } from "@checkstack/backstage-common";
import type { Page } from "@playwright/test";
import { stub } from "./qa-mocks.ts";

/**
 * Previews of the Backstage setup page with a catalog of a real company in
 * them. The seeded catalog has no groups and no users, so the backend would
 * answer with empty plans. Only the catalog is made up: the plans come from the
 * product's own planners, so the numbers and lines are the ones people get.
 */

const entity = ({ name, title, namespace = "default", kind = "Component" }: { name: string; title?: string; namespace?: string; kind?: string }): BackstageCatalogEntity => ({
  apiVersion: "backstage.io/v1alpha1",
  kind,
  metadata: { name, namespace, ...(title ? { title } : {}), annotations: { "checkstack.dev/import": "true" } },
});

/** Two systems whose title changed since the last sync, and one Backstage no longer has. */
function managedSystems(): Parameters<typeof planBackstageImport>[0]["managed"] {
  const known = planBackstageImport({
    entities: [entity({ name: "ledger-service", title: "Ledger" }), entity({ name: "notification-gateway", title: "Notifications" }), entity({ name: "legacy-basket", title: "Legacy basket" })],
    namespaces: ["default"],
    kinds: ["Component"],
    managed: [],
  });
  return known.create.map((entry) => ({ name: entry.systemKey, title: entry.systemName, isUnchanged: () => false }));
}

export function importPlan(): ReturnType<typeof planBackstageImport> {
  return planBackstageImport({
    entities: [
      entity({ name: "ledger-service", title: "Ledger service" }),
      entity({ name: "notification-gateway", title: "Notification gateway" }),
      entity({ name: "card-vault", title: "Card vault" }),
      entity({ name: "invoice-renderer" }),
      entity({ name: "payments-api", title: "Payments API", namespace: "finance", kind: "API" }),
      entity({ name: "fraud-scoring", title: "Fraud scoring", namespace: "finance" }),
      entity({ name: "warehouse-stock-reservation-service", title: "Warehouse stock reservation service (Europe and Asia)" }),
      entity({ name: "search-indexer", title: "Search indexer" }),
    ],
    namespaces: ["default", "finance"],
    kinds: ["Component", "API"],
    managed: managedSystems(),
    baseUrl: "https://backstage.acme.dev",
  });
}

const synced = (ids: readonly string[]) => ids.map((userId) => ({ userId, source: "backstage" as const }));
const dn = (name: string): string => `uid=${name},ou=people,dc=acme,dc=dev`;
const people = (names: readonly string[]): string[] => names.map((name) => `user:default/${name}`);

export function teamPlan(): ReturnType<typeof planTeamSync> {
  return planTeamSync({
    groups: [
      { groupRef: "group:default/payments", teamName: "Payments", memberUserIds: ["u-alex", "u-priya", "u-marcus"], unresolvedMembers: people(["tomasz.kowalski", "li.wei"]) },
      { groupRef: "group:default/platform", teamName: "Platform", memberUserIds: ["u-sofia", "u-jonas"], unresolvedMembers: [] },
      { groupRef: "group:default/storefront", teamName: "Storefront", memberUserIds: ["u-hannah", "u-ines", "u-omar", "u-kate"], unresolvedMembers: people(["dana.fields"]) },
      { groupRef: "group:finance/risk-and-fraud-operations", teamName: "Risk and fraud operations", memberUserIds: ["u-lena"], unresolvedMembers: [] },
    ],
    teams: [
      { id: "t-payments", name: "Payments", managedByBackstage: false, members: [{ userId: "u-alex", source: "manual" }, ...synced(["u-erik"])] },
      { id: "t-platform", name: "Platform", managedByBackstage: true, groupRef: "group:default/platform", members: synced(["u-sofia", "u-jonas"]) },
      { id: "t-basket", name: "Basket", managedByBackstage: true, groupRef: "group:default/basket", members: synced(["u-omar"]) },
    ],
    options: { createTeamPerGroup: true },
  });
}

/** Name and email of a made-up account, as the backend adds them to a match. */
const account = (userId: string) => {
  const login = userId.replace(/^u-/, "");
  const name = login.split(".").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
  return { userId, name, email: `${login}@acme.dev` };
};

export function identityPreview(): IdentityMappingPreview {
  const matching = ["alex.rivera", "priya.nair", "marcus.weber", "sofia.alvarez", "jonas.becker", "hannah.lindqvist"];
  const plan = planDirectoryMatches({
    backstage: [
      ...matching.map((name) => ({ userRef: `user:default/${name}`, key: dn(name) })),
      { userRef: "user:default/tomasz.kowalski", key: dn("tomasz.kowalski") },
      { userRef: "user:default/li.wei", key: dn("li.wei") },
      { userRef: "user:default/dana.fields", key: dn("dana.fields") },
      { userRef: "user:default/build-bot", key: dn("shared.ops") },
      { userRef: "user:default/deploy-bot", key: dn("shared.ops") },
    ],
    checkstack: [...matching.map((name) => ({ userId: `u-${name}`, key: dn(name) })), { userId: "u-shared", key: dn("shared.ops") }],
  });
  // Counted like the backend does: a user under an ambiguous key is not "no account".
  const ambiguousRefs = new Set(plan.ambiguous.flatMap((entry) => entry.userRefs));
  const noAccount = plan.unmatchedBackstage.filter((ref) => !ambiguousRefs.has(ref)).length;
  const counts = { matched: plan.matched.length, ambiguous: plan.ambiguous.length, noAccount };
  return {
    method: "directory" as const,
    counts,
    matched: plan.matched.map((match) => ({ ...match, account: account(match.userId) })),
    ambiguous: plan.ambiguous.map(({ userIds, ...entry }) => ({ ...entry, accounts: userIds.map((user) => account(user)) })),
    unmatchedBackstage: plan.unmatchedBackstage,
    summary: `${counts.matched} matched, ${counts.noAccount} without an account, ${counts.ambiguous} key shared by several people`,
  };
}

/** Answer the three previews of the setup page from the made-up catalog. */
export async function stubBackstagePreviews(page: Page): Promise<void> {
  await stub({ page, procedure: "backstage/previewImport", reply: () => ({ ok: true, plan: importPlan(), error: null }) });
  await stub({ page, procedure: "backstage/previewTeamSync", reply: () => ({ ...teamPlan(), previewId: "preview-of-the-made-up-catalog" }) });
  await stub({ page, procedure: "backstage/previewIdentityMapping", reply: () => identityPreview() });
}
