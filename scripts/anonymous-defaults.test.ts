/**
 * Guard: anonymous visitors see nothing by default. The only access rules
 * granted to the Anonymous role automatically (`isPublic`) are the ones behind
 * surfaces an admin explicitly publishes or shares by link. Any other data is
 * opt-in: an admin adds the rule to the Anonymous role. A new `isPublic` rule
 * must be added here deliberately, with a reason.
 */
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { GUEST_ACCESS_PRESETS } from "../core/auth-common/src/guest-presets.ts";
import { buildCapabilityCatalog } from "../core/auth-backend/src/roles-service.ts";
import {
  describeGuestAccess,
  guestAccessDirty,
  guestDraft,
  rulesOfGuestDraft,
  storedGuestSelection,
  visitorSummary,
} from "../core/auth-frontend/src/components/access/guest-access.logic.ts";
import {
  collectCapabilities,
  type LoadedModule,
} from "../core/scripts/src/doctor/capabilities.logic.ts";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * The exact set of `isPublic` rules (a security record, compared for equality
 * like the stability snapshots): each only exposes something an admin
 * published or shared. Changing it is a deliberate, reviewed decision.
 */
const PUBLIC_RULES_RECORD = new Set([
  // Status pages an admin published.
  "statuspage.published.read",
  // Dashboards an admin published to `public` (panels still load with the
  // anonymous role's own rules).
  "dashboards.published.read",
  // Wall screens shared through a secret link.
  "triage.wall.read",
]);

/** Former public defaults revoked from the Anonymous role on the 1.0 upgrade. */
const REVOKED_ON_UPGRADE = [
  "catalog.system.read",
  "catalog.group.read",
  "catalog.environment.read",
  "healthcheck.healthcheck.status.read",
  "incident.incident.read",
  "maintenance.maintenance.read",
  "slo.slo.read",
  "anomaly.anomaly_feed.read",
  "dependency.dependency.read",
];

interface RuleLike {
  id: string;
  pluginId: string;
  level: string;
  isPublic?: boolean;
}

const isRuleLike = (value: unknown): value is RuleLike => {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.pluginId === "string" &&
    typeof record.level === "string"
  );
};

function collectRules({ value, into }: { value: unknown; into: Map<string, RuleLike> }): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRules({ value: item, into });
    return;
  }
  if (isRuleLike(value)) {
    into.set(`${value.pluginId}.${value.id}`, value);
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const nested of Object.values(value)) collectRules({ value: nested, into });
  }
}

async function loadAllRules(): Promise<Map<string, RuleLike>> {
  const rules = new Map<string, RuleLike>();
  for (const base of ["core", "plugins"]) {
    const dir = path.join(ROOT, base);
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith("-common")) continue;
      const accessFile = path.join(dir, name, "src", "access.ts");
      if (!fs.existsSync(accessFile)) continue;
      const mod: Record<string, unknown> = await import(accessFile);
      for (const exported of Object.values(mod)) collectRules({ value: exported, into: rules });
    }
  }
  return rules;
}

describe("anonymous defaults", () => {
  it("grants the Anonymous role only rules behind published or link-shared surfaces", async () => {
    const rules = await loadAllRules();
    expect(rules.size).toBeGreaterThan(20);
    const publicRules = [...rules.values()]
      .filter((rule) => rule.isPublic)
      .map((rule) => `${rule.pluginId}.${rule.id}`)
      .toSorted();
    expect(publicRules).toEqual([...PUBLIC_RULES_RECORD].toSorted());
  });

  it("revokes exactly the former public defaults on upgrade, and they are no longer public", async () => {
    const sql = fs.readFileSync(
      path.join(ROOT, "core/auth-backend/drizzle/0016_revoke_anonymous_defaults.sql"),
      "utf8",
    );
    const rules = await loadAllRules();
    for (const id of REVOKED_ON_UPGRADE) {
      expect(sql).toContain(`'${id}'`);
      expect(rules.get(id)?.isPublic).toBeUndefined();
    }
    for (const id of PUBLIC_RULES_RECORD) expect(sql).not.toContain(`'${id}'`);
  });
});

/**
 * What is open by default must be what the Visitors page says. A new `isPublic`
 * rule needs a public-safe permission that names it, and every guest preset
 * must keep it open.
 */
describe("the Visitors page represents every public default", async () => {
  const defaults = [...(await loadAllRules()).values()]
    .filter((rule) => rule.isPublic)
    .map((rule) => `${rule.pluginId}.${rule.id}`)
    .toSorted();
  const files = [
    ...new Bun.Glob("{core,plugins}/*-common/src/capabilities.ts").scanSync(ROOT),
  ].toSorted();
  const modules = await Promise.all(
    files.map(async (file): Promise<LoadedModule> => import(path.join(ROOT, file))),
  );
  const registry = collectCapabilities({ modules });
  const catalog = buildCapabilityCatalog({ registry });
  const fresh = {
    accessRules: defaults,
    capabilities: { added: [], removed: [], effective: [] },
  };
  const draftOf = (choice: string) =>
    guestDraft({
      selection: { choice, selected: new Set(), extraRules: new Set() },
      catalog,
    });

  it("names each one with a permission visitors may have", () => {
    expect(defaults.length).toBeGreaterThan(0);
    for (const rule of defaults) {
      const { areas, otherRules } = describeGuestAccess({ catalog, rules: [rule] });
      const named = areas.flatMap((area) => area.capabilities);
      expect({ rule, named: named.length, otherRules }).toEqual({ rule, named: 1, otherRules: [] });
      expect(registry.find((capability) => capability.id === named[0]!.id)?.publicSafe).toBe(true);
      expect(visitorSummary({ role: { accessRules: [rule] }, catalog })).toContain(named[0]!.title);
    }
  });

  it("shows a fresh instance as the first preset, exactly", () => {
    expect(storedGuestSelection({ catalog, role: fresh }).choice).toBe("published-pages-only");
    const draft = draftOf("published-pages-only");
    expect(rulesOfGuestDraft({ draft, catalog }).toSorted()).toEqual(defaults);
  });

  it("closes them all with Nothing and keeps them all with every preset", () => {
    const nothing = draftOf("none");
    expect(rulesOfGuestDraft({ draft: nothing, catalog })).toEqual([]);
    expect(guestAccessDirty({ draft: nothing, catalog, role: fresh })).toBe(true);
    for (const preset of GUEST_ACCESS_PRESETS) {
      const rules = rulesOfGuestDraft({ draft: draftOf(preset.id), catalog });
      expect(rules).toEqual(expect.arrayContaining(defaults));
    }
  });
});
