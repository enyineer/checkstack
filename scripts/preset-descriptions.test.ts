import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import {
  PRESET_ROLES,
  presetForLevel,
  type CapabilityDefinition,
} from "../core/common/src/index.ts";
import { GUEST_ACCESS_PRESETS } from "../core/auth-common/src/guest-presets.ts";
import { collectCapabilities } from "../core/scripts/src/doctor/capabilities.logic.ts";

/**
 * The preset descriptions are shown to admins choosing a role, so every claim
 * they make is pinned against the REAL capability registry: if a plugin adds a
 * capability that makes a description untrue, this fails.
 */
const files: string[] = [];
for (const pattern of [
  "core/*-common/src/capabilities.ts",
  "plugins/*-common/src/capabilities.ts",
]) {
  for await (const file of new Glob(pattern).scan(".")) files.push(file);
}
const modules = await Promise.all(
  files.toSorted().map((file) => import(`../${file}`)),
);
const registry: readonly CapabilityDefinition[] = collectCapabilities({ modules });

const description = (id: string) =>
  PRESET_ROLES.find((preset) => preset.id === id)!.description;
const idsOf = (level: "view" | "operate" | "edit" | "admin") =>
  presetForLevel({ level, registry }).capabilityIds;
const pluginOf = (id: string) => id.split(".")[0]!;

describe("preset descriptions match what each preset includes", () => {
  it("Viewer never claims to see everything, and really cannot see users, roles or settings", () => {
    expect(description("viewer")).not.toMatch(/everything/i);
    expect(description("viewer")).toMatch(/cannot see users, roles, teams or platform settings/i);
    const viewer = idsOf("view");
    // No platform-administration capability at the view level.
    for (const plugin of ["auth", "cache", "queue", "pluginmanager", "usage-reporting"]) {
      expect(viewer.filter((id) => pluginOf(id) === plugin)).toEqual([]);
    }
    expect(viewer.some((id) => registry.find((c) => c.id === id)?.level !== "view")).toBe(false);
  });

  it("each listed area really is in Viewer", () => {
    const plugins = new Set(idsOf("view").map(pluginOf));
    for (const plugin of [
      "catalog",
      "healthcheck",
      "incident",
      "maintenance",
      "slo",
      "dashboards",
      "statuspage",
      "logstream",
      "metricstream",
      "tracestream",
    ]) {
      expect(plugins.has(plugin)).toBe(true);
    }
  });

  it("Responder's actions exist at the operate level, and Editor/Admin differ as described", () => {
    const operate = new Set(idsOf("operate"));
    const view = new Set(idsOf("view"));
    const added = [...operate].filter((id) => !view.has(id));
    expect(added.length).toBeGreaterThan(0);
    expect(added.some((id) => id.startsWith("incident."))).toBe(true);
    expect(added.some((id) => id.startsWith("healthcheck."))).toBe(true);
    expect(added.some((id) => id.startsWith("anomaly."))).toBe(true);
    // Editor cannot publish status pages or manage users, roles or secrets.
    const editor = idsOf("edit");
    expect(editor).not.toContain("statuspage.publish");
    expect(editor.filter((id) => pluginOf(id) === "auth")).toEqual([]);
    expect(editor).not.toContain("secrets.manage");
    expect(description("editor")).toMatch(/cannot publish status pages/i);
    // Admin is the wildcard and holds the admin-only areas.
    expect(presetForLevel({ level: "admin", registry }).wildcard).toBe(true);
    expect(description("admin")).toMatch(/users, roles and teams/i);
  });
});

describe("guest goals", () => {
  const byId = (id: string) => GUEST_ACCESS_PRESETS.find((p) => p.id === id)!;

  it("only the goals that include the wall and published-page capabilities claim them", () => {
    const claimsPages = (id: string) =>
      /status pages|wall screens/i.test(byId(id).description);
    for (const preset of GUEST_ACCESS_PRESETS) {
      const has =
        preset.capabilityIds.includes("statuspage.viewPublished") ||
        preset.capabilityIds.includes("triage.viewWalls");
      expect(claimsPages(preset.id)).toBe(has);
    }
  });

  it("every guest goal is distinct from doing nothing", () => {
    for (const preset of GUEST_ACCESS_PRESETS) {
      expect(preset.capabilityIds.length).toBeGreaterThan(0);
    }
  });
});
