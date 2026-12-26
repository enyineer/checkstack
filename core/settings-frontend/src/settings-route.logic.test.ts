import { describe, expect, it } from "bun:test";
import {
  defineSettingsPage,
  defineSettingsSection,
  filterVisibleSettings,
  type GatePrincipal,
  type SettingsSearchEntry,
  NO_TEAM_GRANTS,
  settingsRoutes,
} from "@checkstack/common";
import type { AppRoute } from "@checkstack/frontend-api";
import {
  activeSettingsPageId,
  anchorFromHash,
  deniedOutcome,
  deniedText,
  firstSettingsPath,
  groupSettingsPages,
  moveSelection,
  pageHits,
  parseSettingsPath,
  resolveRegisteredPages,
  resolveSettingsLocation,
} from "./settings-route.logic";

const ADMIN_RULE = {
  id: "secret.manage",
  qualifiedId: "secrets.secret.manage",
  pluginId: "secrets",
  resource: "secret",
  resourceLabel: "Secret",
  resourceLabelPlural: "Secrets",
  level: "manage" as const,
  description: "Manage secrets",
};

const profile = defineSettingsPage({
  pluginId: "auth",
  id: "profile",
  group: "personal",
  label: "Profile",
  description: "Your account.",
  icon: "UserRound",
  sections: [
    { id: "account", label: "Account", gate: { signedIn: true } },
    { id: "password", label: "Password", gate: { signedIn: true } },
  ],
});

const secrets = defineSettingsPage({
  pluginId: "secrets",
  id: "secrets",
  group: "organization",
  label: "Secrets",
  description: "One list.",
  icon: "KeyRound",
  sections: [
    { id: "list", label: "Secrets", gate: { signedIn: true } },
    { id: "storage", label: "Storage", gate: { anyRule: [ADMIN_RULE] } },
  ],
});

const queue = defineSettingsPage({
  pluginId: "queue",
  id: "queue-and-cache",
  group: "platform",
  label: "Queue and cache",
  description: "Jobs and cache.",
  icon: "Gauge",
  sections: [{ id: "queue", label: "Queue", gate: { anyRule: [ADMIN_RULE] } }],
});

const cacheSection = defineSettingsSection({
  pageId: "queue-and-cache",
  pluginId: "cache",
  section: {
    id: "cache",
    label: "Cache",
    gate: { anyRule: [ADMIN_RULE] },
    order: 1,
  },
});

const Body = async () => ({ default: () => null });

const registered = resolveRegisteredPages({
  settings: {
    pages: [
      { descriptor: profile, load: Body },
      { descriptor: secrets, load: Body, sectionLayout: "tabs" },
      { descriptor: queue, load: Body, sectionLayout: "tabs" },
    ],
    sections: [{ contribution: cacheSection }],
  },
});

const member: GatePrincipal = {
  isAuthenticated: true,
  accessRules: [],
  isInAnyTeam: false,
  managesAnyTeam: false,
  teamGrants: NO_TEAM_GRANTS,
};
const admin: GatePrincipal = { ...member, accessRules: ["*"] };

function locate({
  pathname,
  principal,
  matchedRouteId,
}: {
  pathname: string;
  principal: GatePrincipal;
  matchedRouteId?: string;
}) {
  return resolveSettingsLocation({
    pathname,
    allPages: registered.pages,
    visiblePages: filterVisibleSettings({ pages: registered.pages, principal }),
    layouts: registered.layouts,
    matchedRouteId,
  });
}

describe("resolveRegisteredPages", () => {
  it("merges contributed sections and keeps the declared layout", () => {
    const page = registered.pages.find((p) => p.id === "queue-and-cache");
    expect(page?.sections.map((s) => s.id)).toEqual(["queue", "cache"]);
    expect(registered.layouts.get("secrets")).toBe("tabs");
    expect(registered.layouts.get("profile")).toBe("stack");
  });
});

describe("parseSettingsPath", () => {
  it("splits page and segment", () => {
    expect(parseSettingsPath("/settings/secrets/storage")).toEqual({
      pageId: "secrets",
      segment: "storage",
    });
    expect(parseSettingsPath("/settings/profile")).toEqual({
      pageId: "profile",
      segment: undefined,
    });
    expect(parseSettingsPath("/systems")).toEqual({});
  });
});

describe("resolveSettingsLocation", () => {
  it("resolves the index", () => {
    expect(locate({ pathname: "/settings", principal: member })).toEqual({
      kind: "index",
    });
    expect(locate({ pathname: "/settings/", principal: member }).kind).toBe(
      "index",
    );
  });

  it("passes unregistered paths through", () => {
    expect(locate({ pathname: "/settings/nowhere", principal: member }).kind).toBe(
      "unregistered",
    );
  });

  it("selects the first visible section of a tabs page without a segment", () => {
    const location = locate({ pathname: "/settings/secrets", principal: admin });
    expect(location.kind).toBe("page");
    if (location.kind !== "page") return;
    expect(location.view.activeSectionId).toBe("list");
    expect(location.view.sections.map((s) => s.href)).toEqual([
      "/settings/secrets/list",
      "/settings/secrets/storage",
    ]);
  });

  it("selects the section named by the URL", () => {
    const location = locate({
      pathname: "/settings/secrets/storage",
      principal: admin,
    });
    expect(location.kind === "page" && location.view.activeSectionId).toBe(
      "storage",
    );
  });

  it("hides sections the caller may not see and denies their deep link", () => {
    const location = locate({ pathname: "/settings/secrets", principal: member });
    expect(
      location.kind === "page" && location.view.sections.map((s) => s.id),
    ).toEqual(["list"]);
    expect(
      locate({ pathname: "/settings/secrets/storage", principal: member }).kind,
    ).toBe("denied");
  });

  it("denies a page with no visible section", () => {
    expect(
      locate({ pathname: "/settings/queue-and-cache", principal: member }).kind,
    ).toBe("denied");
  });

  it("leaves a sub-route segment on the page default", () => {
    const location = locate({
      pathname: "/settings/profile/sub-route",
      principal: member,
      matchedRouteId: "auth.subRoute",
    });
    expect(location.kind === "page" && location.view.activeSectionId).toBe(
      undefined,
    );
    expect(location.kind === "page" && location.view.subRoute).toBe(true);
  });

  it("tells a name that is no section from a sub-route", () => {
    const at = (principal: GatePrincipal) =>
      locate({
        pathname: "/settings/queue-and-cache/OLD_NAME",
        principal,
        matchedRouteId: settingsRoutes(queue).section.id,
      }).kind;
    expect(at(admin)).toBe("unknownSection");
    // Someone who may not open the page learns nothing about its addresses.
    expect(at(member)).toBe("denied");
  });

  it("does not mark a section deep link as a sub-route", () => {
    const location = locate({
      pathname: "/settings/secrets/storage",
      principal: admin,
    });
    expect(location.kind === "page" && location.view.subRoute).toBe(false);
  });

  it("selects a section of a stack page for scrolling", () => {
    const location = locate({
      pathname: "/settings/profile/password",
      principal: member,
    });
    expect(location.kind === "page" && location.view.activeSectionId).toBe(
      "password",
    );
  });
});

describe("groupSettingsPages / firstSettingsPath", () => {
  it("groups by Personal, Organization, Platform and drops empty groups", () => {
    const visible = filterVisibleSettings({
      pages: registered.pages,
      principal: member,
    });
    expect(groupSettingsPages({ pages: visible }).map((g) => g.group)).toEqual(
      ["personal", "organization"],
    );
    expect(firstSettingsPath({ pages: visible })).toBe("/settings/profile");
  });

  it("returns undefined when nothing is visible", () => {
    expect(firstSettingsPath({ pages: [] })).toBeUndefined();
  });
});

describe("moveSelection", () => {
  it("wraps in both directions and starts at the edge", () => {
    expect(moveSelection({ current: -1, count: 3, delta: 1 })).toBe(0);
    expect(moveSelection({ current: -1, count: 3, delta: -1 })).toBe(2);
    expect(moveSelection({ current: 2, count: 3, delta: 1 })).toBe(0);
    expect(moveSelection({ current: 0, count: 3, delta: -1 })).toBe(2);
    expect(moveSelection({ current: 0, count: 0, delta: 1 })).toBe(-1);
  });
});

describe("anchorFromHash", () => {
  it("takes the address of a field or a section, and nothing else", () => {
    expect(anchorFromHash("#field-vault-address")).toBe("field-vault-address");
    expect(anchorFromHash("#section-links")).toBe("section-links");
    expect(anchorFromHash("#other")).toBeUndefined();
    expect(anchorFromHash("")).toBeUndefined();
  });
});

describe("deniedOutcome", () => {
  it("waits while access facts load", () => {
    expect(deniedOutcome({ loading: true, isAuthenticated: false })).toBe(
      "loading",
    );
  });

  it("sends a signed-out visitor to sign in", () => {
    expect(deniedOutcome({ loading: false, isAuthenticated: false })).toBe(
      "sign-in",
    );
  });

  it("shows access denied to a signed-in user without access", () => {
    expect(deniedOutcome({ loading: false, isAuthenticated: true })).toBe(
      "denied",
    );
  });
});

describe("deniedText", () => {
  const queuePage = registered.pages.find((page) => page.id === "queue-and-cache");
  const secretsPage = registered.pages.find((page) => page.id === "secrets");

  it("derives the line from the denied page's gates", () => {
    if (!queuePage) throw new Error("queue page missing");
    expect(deniedText({ page: queuePage })).toEqual({
      reason: "You need the right to manage secrets to open this page.",
      ask: "Ask an administrator.",
    });
  });

  it("uses just the denied section when the URL names one", () => {
    if (!secretsPage) throw new Error("secrets page missing");
    expect(deniedText({ page: secretsPage, segment: "storage" })).toEqual({
      reason: "You need the right to manage secrets to open this page.",
      ask: "Ask an administrator.",
    });
  });

  it("matches the denied location for a member", () => {
    const location = locate({ pathname: "/settings/queue-and-cache", principal: member });
    expect(location.kind).toBe("denied");
    if (location.kind !== "denied") return;
    expect(deniedText({ page: location.page }).ask).toBe("Ask an administrator.");
  });
});

describe("pageHits (UX critic M14: the search box is also the page picker)", () => {
  it("lists only page entries, in index order", () => {
    const base = {
      pluginId: "p",
      group: "personal" as const,
      text: { label: [], keyword: [], field: [], description: [] },
    };
    const index: SettingsSearchEntry[] = [
      { ...base, pageId: "a", label: "Profile", breadcrumb: "Settings > You > Profile", path: "/settings/a" },
      { ...base, pageId: "a", sectionId: "s", label: "Email", breadcrumb: "x", path: "/settings/a/s" },
      { ...base, pageId: "a", fieldId: "f", label: "Name", breadcrumb: "y", path: "/settings/a#field-f" },
      { ...base, pageId: "b", label: "Theme", breadcrumb: "Settings > You > Theme", path: "/settings/b" },
    ];
    expect(pageHits({ index }).map((hit) => hit.entry.label)).toEqual(["Profile", "Theme"]);
  });
});

describe("activeSettingsPageId", () => {
  const routes = [
    { id: "auth.teams", fullPath: "/settings/access/teams", path: "/settings/access/teams" },
    {
      id: "notification.teamChannelEdit",
      fullPath: "/settings/team-channels/:teamId/:channelId",
      path: "/settings/team-channels/:teamId/:channelId",
      ia: { parentRoute: "auth.teams", label: "Edit team channel" },
    },
  ] as unknown as AppRoute[];
  const active = (pathname: string) =>
    activeSettingsPageId({ pathname, pageIds: new Set(["access", "profile"]), routes });

  it("is the page in the address", () => {
    expect(active("/settings/profile/language")).toBe("profile");
    expect(active("/settings")).toBeUndefined();
  });

  it("is the page above another plugin's page", () => {
    expect(active("/settings/team-channels/t1/c1")).toBe("access");
  });

  it("stays the unknown segment when nothing above is a settings page", () => {
    expect(active("/settings/gone")).toBe("gone");
  });
});
