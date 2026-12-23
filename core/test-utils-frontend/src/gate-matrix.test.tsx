import { describe, expect, it } from "bun:test";
import {
  createFrontendPlugin,
  type FrontendPlugin,
} from "@checkstack/frontend-api";
import {
  createRoutes,
  defineAccessRule,
  defineResource,
  IaNodes,
  proc,
  type PluginMetadata, testPluginMetadata } from "@checkstack/common";
import { z } from "zod";
import {
  buildGateMatrix,
  diffGateMatrix,
  expectGateMatrix,
  navEntriesOfPersona,
  personasOfRoute,
} from "./gate-matrix";

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "widgets" });
const widget = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});
const adminRule = defineAccessRule({
  plugin: pluginMetadata, label: "Admin", labelPlural: "Admins",
  resource: "admin",
  level: "manage",
  description: "Administer widgets",
});
const publicRule = defineAccessRule({
  plugin: pluginMetadata, label: "Board", labelPlural: "Boards",
  resource: "board",
  level: "read",
  description: "See the public board",
  isPublic: true,
});

const createWidget = proc({
  ai: { title: "Test tool", effect: "mutate", description: "Create a widget." },
  userType: "authenticated",
  access: [widget.rules.manage],
  instanceAccess: { by: "create" },
}).output(z.object({ id: z.string() }));

const routes = createRoutes({
  plugin: { pluginId: "widgets" },
  mount: "/widgets",
  routes: {
    home: {
      path: "/",
      ia: { parent: IaNodes.settings, label: "Widgets", icon: "Box" },
    },
    create: {
      path: "/new",
      ia: { parentRoute: "home", label: "New widget" },
    },
    admin: {
      path: "/admin",
      ia: { parent: IaNodes.settings, label: "Admin", icon: "Shield" },
    },
    me: {
      path: "/me",
      ia: { parent: IaNodes.settings, label: "Mine", icon: "User" },
    },
    board: {
      path: "/board",
      ia: { parent: IaNodes.settings, label: "Board", icon: "Box" },
    },
    open: {
      path: "/open",
      ia: { parentRoute: "home", label: "Open" },
    },
  },
});

const Nothing = () => null;

const plugin: FrontendPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: routes.routes.home,
      element: <Nothing />,
      gate: { anyRule: [widget.rules.read] },
    },
    {
      route: routes.routes.create,
      element: <Nothing />,
      gate: { procedure: createWidget },
    },
    {
      route: routes.routes.admin,
      element: <Nothing />,
      gate: { anyRule: [adminRule] },
    },
    {
      route: routes.routes.me,
      element: <Nothing />,
      gate: { signedIn: true },
    },
    {
      route: routes.routes.board,
      element: <Nothing />,
      gate: { anyRule: [publicRule] },
    },
    {
      route: routes.routes.open,
      element: <Nothing />,
      gate: { public: true },
    },
  ],
});

const expected = {
  "widgets.home": ["admin", "editor", "viewer"],
  // The editor holds no global manage rule, only the team creator grant.
  "widgets.create": ["admin", "editor"],
  "widgets.admin": ["admin"],
  "widgets.me": "signed-in",
  "widgets.board": "everyone",
  "widgets.open": "everyone",
} as const;

describe("buildGateMatrix", () => {
  const matrix = buildGateMatrix({ plugin, rules: [publicRule] });
  const row = (id: string) => {
    const found = matrix.rows.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`no row ${id}`);
    return found;
  };

  it("has one row per route with its path and listing", () => {
    expect(matrix.rows.map((candidate) => candidate.id)).toEqual(
      Object.keys(expected),
    );
    expect(row("widgets.home").path).toBe("/widgets");
    expect(row("widgets.home").listed).toBe(true);
    expect(row("widgets.create").listed).toBe(false);
  });

  it("evaluates a plain read rule: the viewer role holds it, the guest does not", () => {
    expect(personasOfRoute({ row: row("widgets.home") })).toEqual([
      "admin",
      "editor",
      "viewer",
    ]);
  });

  it("lets the editor in through the team creator grant, not a global rule", () => {
    expect(personasOfRoute({ row: row("widgets.create") })).toEqual([
      "admin",
      "editor",
    ]);
  });

  it("keeps a manage-only page admin-only", () => {
    expect(personasOfRoute({ row: row("widgets.admin") })).toEqual(["admin"]);
  });

  it("admits every signed-in persona to a personal page, never the guest", () => {
    expect(personasOfRoute({ row: row("widgets.me") })).toEqual([
      "admin",
      "editor",
      "viewer",
    ]);
  });

  it("gives the guest only the public rules of the Anonymous role", () => {
    expect(row("widgets.board").verdicts.guest).toBe(true);
    expect(row("widgets.home").verdicts.guest).toBe(false);
  });

  it("admits everyone to a public page", () => {
    expect(personasOfRoute({ row: row("widgets.open") })).toEqual([
      "admin",
      "editor",
      "viewer",
      "guest",
    ]);
  });

  it("derives each persona's sidebar from the listed routes it may open", () => {
    expect(navEntriesOfPersona({ matrix, persona: "viewer" })).toEqual([
      "widgets.home",
      "widgets.me",
      "widgets.board",
    ]);
    expect(navEntriesOfPersona({ matrix, persona: "guest" })).toEqual([
      "widgets.board",
    ]);
  });

  it("honours a Viewer preset override for plugins with custom capabilities", () => {
    const custom = buildGateMatrix({
      plugin,
      viewerRules: [],
    });
    expect(
      personasOfRoute({
        row: custom.rows.find((candidate) => candidate.id === "widgets.home")!,
      }),
    ).toEqual(["admin"]);
  });

  it("limits the evaluation to the requested personas", () => {
    const small = buildGateMatrix({ plugin, personas: ["admin", "guest"] });
    expect(small.personas).toEqual(["admin", "guest"]);
    expect(Object.keys(small.rows[0]!.verdicts)).toEqual(["admin", "guest"]);
  });
});

describe("expectGateMatrix", () => {
  it("passes when the expectation matches every route", () => {
    expect(() =>
      expectGateMatrix({
        plugin,
        rules: [publicRule],
        expected,
        nav: {
          viewer: ["widgets.home", "widgets.me", "widgets.board"],
          guest: ["widgets.board"],
        },
      }),
    ).not.toThrow();
  });

  it("reports every difference at once, readably, with the actual matrix", () => {
    let message = "";
    try {
      expectGateMatrix({
        plugin,
        rules: [publicRule],
        expected: {
          ...expected,
          "widgets.admin": ["admin", "viewer"],
          "widgets.me": "everyone",
        },
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("Gate matrix mismatch (2):");
    expect(message).toContain(
      "widgets.admin (/widgets/admin): viewer is denied, expected allowed",
    );
    expect(message).toContain(
      "widgets.me (/widgets/me): guest is denied, expected allowed",
    );
    expect(message).toContain("Actual matrix:");
    expect(message).toMatch(/widgets\.home\s+yes\s+yes\s+yes\s+no/);
  });

  it("flags a persona that may open a page it should not", () => {
    const matrix = buildGateMatrix({ plugin, rules: [publicRule] });
    const problems = diffGateMatrix({
      matrix,
      expected: { ...expected, "widgets.home": ["admin"] },
    });
    expect(problems).toEqual([
      "widgets.home (/widgets): editor may open it, expected denied",
      "widgets.home (/widgets): viewer may open it, expected denied",
    ]);
  });

  it("fails on a route the expectation forgot, and on a route that does not exist", () => {
    const matrix = buildGateMatrix({ plugin, rules: [publicRule] });
    const { "widgets.open": _open, ...withoutOpen } = expected;
    const problems = diffGateMatrix({
      matrix,
      expected: { ...withoutOpen, "widgets.ghost": "nobody" },
    });
    expect(problems.some((line) => line.startsWith("widgets.ghost: expected, but"))).toBe(true);
    expect(
      problems.some((line) =>
        line.startsWith("widgets.open (/widgets/open): not in the expectation"),
      ),
    ).toBe(true);
    expect(
      diffGateMatrix({ matrix, expected: withoutOpen, exhaustive: false }),
    ).toEqual([]);
  });

  it("reports a wrong sidebar expectation", () => {
    expect(() =>
      expectGateMatrix({
        plugin,
        rules: [publicRule],
        expected,
        nav: { guest: ["widgets.home"] },
      }),
    ).toThrow(
      /nav: guest sees the sidebar entry widgets\.board, expected none[\s\S]*nav: guest does not see the sidebar entry widgets\.home, expected it/,
    );
  });
});
