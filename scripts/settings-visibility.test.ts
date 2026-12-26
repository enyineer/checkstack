import { NO_TEAM_GRANTS, teamGrantTypes } from "../core/common/src/index";
/**
 * "Settings show only what you can change": the REAL settings descriptors of
 * every `*-common` package evaluated for each kind of caller. Organization and
 * Platform pages must be visible to a person who can change something on them
 * (a global manage rule OR a team capability) and invisible to a read-only
 * caller. This is the behavioral guard for the rule; the structural guard is
 * `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`).
 */
import { Glob } from "bun";
import { beforeAll, describe, expect, it } from "bun:test";
import {
  buildSettingsRegistry,
  describeWhoCanOpen,
  evaluateGate,
  filterVisibleSettings,
  presetForLevel,
  rulesForCapabilities,
  qualifyResourceType,
  resolveText,
  type ContributedSettingsSection,
  type ResolvedSettingsPage,
  type SettingsPageDescriptor,
  type GatePrincipal,
} from "../core/common/src/index.ts";
import { gateTeamTypes } from "../core/common/src/gate.ts";
import {
  isContributedSettingsSection,
  isSettingsPageDescriptor,
} from "../core/common/src/settings.ts";
import { collectCapabilities } from "../core/scripts/src/doctor/capabilities.logic.ts";
import { secretsContract } from "../core/secrets-common/src/rpc-contract.ts";
import { secretsResourceTypes } from "../core/secrets-common/src/access.ts";
import { logstreamResourceTypes } from "../core/logstream-common/src/access.ts";
import { telemetryResourceTypes } from "../core/telemetry-common/src/access.ts";

interface RuleLike {
  id: string;
  pluginId: string;
  resource: string;
  level: string;
}

function isRuleLike(value: unknown): value is RuleLike {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.pluginId === "string" &&
    typeof v.resource === "string" &&
    typeof v.level === "string"
  );
}

function collectRules({
  value,
  into,
  depth = 0,
}: {
  value: unknown;
  into: Map<string, RuleLike>;
  depth?: number;
}): void {
  if (depth > 4 || typeof value !== "object" || value === null) return;
  if (isRuleLike(value)) {
    into.set(`${value.pluginId}.${value.id}`, value);
    return;
  }
  for (const child of Object.values(value)) {
    collectRules({ value: child, into, depth: depth + 1 });
  }
}

let pages: ResolvedSettingsPage[] = [];
let descriptors: SettingsPageDescriptor[] = [];
let contributions: ContributedSettingsSection[] = [];
let allRules: RuleLike[] = [];
/** What a default signed-in user holds: the Viewer preset's rules. */
let viewerRules: string[] = [];

beforeAll(async () => {
  descriptors = [];
  contributions = [];
  for await (const file of new Glob("core/*-common/src/settings.ts").scan(".")) {
    const mod = (await import(`../${file}`)) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (isSettingsPageDescriptor(exported)) descriptors.push(exported);
      else if (isContributedSettingsSection(exported)) {
        contributions.push(exported);
      }
    }
  }
  pages = buildSettingsRegistry({
    pages: descriptors,
    sections: contributions,
  }).pages;
  const rules = new Map<string, RuleLike>();
  for await (const file of new Glob("core/*-common/src/access.ts").scan(".")) {
    collectRules({ value: await import(`../${file}`), into: rules });
  }
  allRules = [...rules.values()];
  const capabilityModules: Record<string, unknown>[] = [];
  for await (const file of new Glob("core/*-common/src/capabilities.ts").scan(".")) {
    capabilityModules.push((await import(`../${file}`)) as Record<string, unknown>);
  }
  const registry = collectCapabilities({ modules: capabilityModules });
  viewerRules = rulesForCapabilities({
    ids: presetForLevel({ level: "view", registry }).capabilityIds,
    registry,
  });
});

function principal(overrides: Partial<GatePrincipal> = {}): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
    ...overrides,
  };
}

function qualified(rule: RuleLike): string {
  return `${rule.pluginId}.${rule.id}`;
}

/**
 * Page id -> visible section ids, for every group but Personal. The version tab
 * of the Installation page is for everyone, so it says nothing here.
 */
function visibleAdminSettings(
  who: GatePrincipal,
): Record<string, string[]> {
  const visible = filterVisibleSettings({ pages, principal: who });
  return Object.fromEntries(
    visible
      .filter((page) => page.group !== "personal")
      .map((page): [string, string[]] => [
        page.id,
        page.sections.map((section) => section.id).filter((id) => id !== "version"),
      ])
      .filter(([, sections]) => sections.length > 0),
  );
}

describe("settings show only what you can change", () => {
  it("loads the real registry", () => {
    expect(pages.length).toBeGreaterThan(15);
    expect(allRules.length).toBeGreaterThan(50);
  });

  it("a read-only caller (every read rule, member of a team) sees no Organization or Platform page", () => {
    const viewer = principal({
      accessRules: allRules
        .filter((rule) => rule.level === "read")
        .map((rule) => qualified(rule)),
      isInAnyTeam: true,
    });
    expect(visibleAdminSettings(viewer)).toEqual({});
  });

  it("a default signed-in user sees no Organization or Platform page (and no Secrets)", () => {
    const user = principal({
      accessRules: viewerRules,
    });
    const visible = visibleAdminSettings(user);
    expect(visible).toEqual({});
    expect(visible.secrets).toBeUndefined();
  });

  it("the secret picker read still works for a default user", () => {
    const user = principal({
      accessRules: viewerRules,
    });
    // `listSecretNames` feeds every secret picker: read-level, type-scoped.
    expect(
      evaluateGate({
        gate: { procedure: secretsContract.listSecretNames },
        principal: user,
      }),
    ).toBe(true);
    // ...while the Secrets settings page stays hidden.
    expect(visibleAdminSettings(user).secrets).toBeUndefined();
  });

  it("a global admin sees every Organization and Platform page", () => {
    const visible = visibleAdminSettings(principal({ accessRules: ["*"] }));
    for (const page of pages.filter((p) => p.group !== "personal")) {
      expect(visible[page.id]).toBeDefined();
    }
  });

  it("a global manage-rule holder sees exactly the page they can change", () => {
    const manageSecrets = principal({
      accessRules: ["secrets.secret.manage"],
    });
    expect(visibleAdminSettings(manageSecrets)).toEqual({
      secrets: ["list", "storage"],
    });
    const manageQueue = principal({
      accessRules: ["queue.queue.manage"],
    });
    expect(visibleAdminSettings(manageQueue)).toEqual({
      "queue-and-cache": ["queue"],
    });
  });

  it("a team-scoped secret owner with no global rule sees Secrets (list only)", () => {
    const owner = principal({
      accessRules: [],
      teamGrants: teamGrantTypes({ manage: [secretsResourceTypes.secret as string], create: [secretsResourceTypes.secret as string] }),
    });
    expect(visibleAdminSettings(owner)).toEqual({ secrets: ["list"] });
  });

  it("a team-scoped stream or source manager sees only the matching Telemetry sections", () => {
    const streams = principal({
      teamGrants: teamGrantTypes({ manage: [logstreamResourceTypes.stream as string], create: [logstreamResourceTypes.stream as string] }),
    });
    expect(visibleAdminSettings(streams)).toEqual({
      telemetry: ["log-streams"],
    });
    const sources = principal({
      teamGrants: teamGrantTypes({ manage: [telemetryResourceTypes.source as string], create: [telemetryResourceTypes.source as string] }),
    });
    expect(visibleAdminSettings(sources)).toEqual({ telemetry: ["sources"] });
  });

  it("a team manager sees Teams and access; a plain member does not", () => {
    const manager = principal({ isInAnyTeam: true, managesAnyTeam: true });
    const member = principal({ isInAnyTeam: true });
    expect(visibleAdminSettings(manager).access).toEqual(["teams", "checker"]);
    expect(visibleAdminSettings(member).access).toBeUndefined();
  });

  it("a plain team member sees 'Your teams' on Profile; a person in no team does not", () => {
    const profileSections = (who: GatePrincipal): string[] =>
      filterVisibleSettings({ pages, principal: who })
        .find((page) => page.id === "profile")
        ?.sections.map((section) => section.id) ?? [];
    expect(profileSections(principal({ isInAnyTeam: true }))).toContain(
      "teams",
    );
    expect(profileSections(principal())).not.toContain("teams");
  });

  it("a GitOps operator sees providers (run a sync) but not the manager-only sync status", () => {
    const operator = principal({ accessRules: ["gitops.provider.operate"] });
    expect(visibleAdminSettings(operator)).toEqual({ gitops: ["providers"] });
    expect(
      visibleAdminSettings(principal({ accessRules: ["gitops.provider.read"] })),
    ).toEqual({});
  });

  it("an anonymous caller sees no Organization or Platform page", () => {
    expect(
      visibleAdminSettings(principal({ isAuthenticated: false, accessRules: [] })),
    ).toEqual({});
    // Even a guest role that somehow holds a manage rule never gets an
    // authenticated-only settings surface through team facts.
    expect(
      visibleAdminSettings(
        principal({
          isAuthenticated: false,
          managesAnyTeam: true,
          isInAnyTeam: true,
          teamGrants: teamGrantTypes({ manage: [secretsResourceTypes.secret as string], create: [secretsResourceTypes.secret as string] }),
        }),
      ),
    ).toEqual({});
  });

  it("a section a creator of a type reaches is also open to an Editor of one object", () => {
    // `{ procedure: createX }` alone answers "may create", so a section that
    // LISTS things to edit must name its update procedure too.
    const closed: string[] = [];
    let checked = 0;
    for (const page of pages) {
      for (const { id, gate } of page.sections) {
        for (const type of gateTeamTypes({ gate })) {
          const opens = (teamGrants: GatePrincipal["teamGrants"]) =>
            evaluateGate({ gate, principal: principal({ isInAnyTeam: true, teamGrants }) });
          if (!opens(teamGrantTypes({ create: [type] }))) continue;
          checked += 1;
          if (!opens(teamGrantTypes({ manage: [type] }))) {
            closed.push(`${page.id}/${id}: ${type}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(4);
    expect(closed).toEqual([]);
  });

  it("Developer tools stays a reference page every signed-in user can open", () => {
    const user = principal({
      accessRules: viewerRules,
    });
    const visible = filterVisibleSettings({ pages, principal: user });
    expect(visible.some((page) => page.id === "developer")).toBe(true);
  });

  it("qualifyResourceType keys the secret type the way the descriptor expects", () => {
    expect(qualifyResourceType({ pluginId: "secrets", resource: "secret" })).toBe(
      secretsResourceTypes.secret as string,
    );
  });
});

describe("a closed settings page says one thing (X-5)", () => {
  it("gives exactly one reason, that names the right, and one person to ask", () => {
    const vague: string[] = [];
    for (const page of pages.filter((candidate) => candidate.group !== "personal")) {
      const { reason, ask } = describeWhoCanOpen({
        gate: { any: page.sections.map((section) => section.gate) },
      });
      const oneSentence = (text: string) => /^[A-Z][^.]*\.$/.test(text);
      // The version tab is open to everyone signed in; such a page is never closed.
      const open = page.sections.some((section) => "signedIn" in section.gate);
      if (!open && !/^You need (the right )?to /.test(reason)) vague.push(`${page.id}: ${reason}`);
      if (!oneSentence(reason) || !oneSentence(ask)) vague.push(`${page.id}: ${reason} ${ask}`);
    }
    expect(vague).toEqual([]);
  });
});

/**
 * The settings sidebar is one fixed column (`w-56`, 224px). What is left for a
 * label beside its icon is 163px. The open page is bold, so bold is what has to
 * fit. Widths are those of the interface font in em, rounded up.
 */
const NAV_LABEL_PX = 163;
const NAV_FONT_PX = 14;

function boldWidthPx({ text }: { text: string }): number {
  const em = [...text].reduce((sum, char) => {
    if (/[\siljtfrI.,'()]/.test(char)) return sum + 0.36;
    if (/[mwMW]/.test(char)) return sum + 0.94;
    if (/[A-Z]/.test(char)) return sum + 0.75;
    return sum + 0.61;
  }, 0);
  return em * NAV_FONT_PX;
}

describe("the settings sidebar", () => {
  it("has room for the whole name of every page", async () => {
    const labels: string[] = [];
    for await (const file of new Glob("{core,plugins}/*-common/src/settings.ts").scan(".")) {
      const mod = (await import(`../${file}`)) as Record<string, unknown>;
      for (const exported of Object.values(mod)) {
        if (isSettingsPageDescriptor(exported)) labels.push(resolveText(exported.label));
      }
    }
    expect(labels.length).toBeGreaterThan(25);
    expect(labels.filter((text) => boldWidthPx({ text }) > NAV_LABEL_PX)).toEqual([]);
    expect(boldWidthPx({ text: "Search and navigation statistics" })).toBeGreaterThan(NAV_LABEL_PX);
  });
});
