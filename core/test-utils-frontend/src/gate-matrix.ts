import {
  DEV_PERSONAS,
  evaluateGate,
  type AccessRule,
  type DevPersona,
  type Gate,
} from "@checkstack/common";
import { devPersonaPrincipal, gateRules, gateTeamTypes } from "@checkstack/common/host";
import { resolvePluginRoutes, type FrontendPlugin } from "@checkstack/frontend-api";
import { resolveAppRoute } from "@checkstack/frontend-api/host";

/**
 * The persona gate matrix: for every route a plugin declares (its own routes
 * and the routes synthesized from its settings pages and sections), whether
 * each dev persona (`admin`, `editor`, `viewer`, `guest`) may open it, computed
 * WITHOUT a browser.
 *
 * It evaluates the very gate the shell guards the route with (`evaluateGate`)
 * against the caller facts of the persona that `checkstack-dev --as <persona>`
 * seeds (`devPersonaPrincipal`), so a unit test pins what the Playwright run
 * (`expectRoutePersonas`) then confirms against a real dev server.
 */

/** One route of the matrix. */
export interface GateMatrixRow {
  /** Route id (`<pluginId>.<name>`). */
  id: string;
  /** Absolute path (may hold `:params`). */
  path: string;
  /** The route has a sidebar entry (a listed IA placement). */
  listed: boolean;
  gate: Gate;
  /** Whether each persona passes the gate (the route guard AND the nav entry). */
  verdicts: Readonly<Record<DevPersona, boolean>>;
}

export interface GateMatrix {
  personas: readonly DevPersona[];
  rows: readonly GateMatrixRow[];
}

/** Who may open a route: an explicit persona list, or a shorthand. */
export type GateMatrixAudience =
  | readonly DevPersona[]
  /** Every persona, guest included. */
  | "everyone"
  /** Every signed-in persona (admin, editor, viewer). */
  | "signed-in"
  /** Nobody (the route is unreachable for every persona). */
  | "nobody";

/** Route id to the personas that may open it. */
export type GateMatrixExpectation = Readonly<Record<string, GateMatrixAudience>>;

export interface BuildGateMatrixOptions {
  /** The plugin under test (its default export). */
  plugin: FrontendPlugin;
  /**
   * Every registered plugin, when the plugin's settings pages receive sections
   * from other plugins (default: just `plugin`).
   */
  plugins?: readonly FrontendPlugin[];
  /** Personas to evaluate (default: all four). */
  personas?: readonly DevPersona[];
  /**
   * Access rules beyond those the gates name (the rule universe the Viewer and
   * Anonymous roles are computed from). Default: the rules of the gates.
   */
  rules?: readonly AccessRule[];
  /**
   * Resource types the editor's team may create. Default: every team-scoped
   * type the gates touch, which is what `checkstack-dev` seeds.
   */
  createCapableTypes?: readonly string[];
  /** Override the Viewer preset (qualified rule ids); see `devPersonaPrincipal`. */
  viewerRules?: readonly string[];
  /** Override the Anonymous role (qualified rule ids). */
  guestRules?: readonly string[];
}

/**
 * Resolve a plugin's routes and evaluate each gate for each persona.
 *
 * @public A test reads which persona may open which page.
 */
export function buildGateMatrix({
  plugin,
  plugins,
  personas = DEV_PERSONAS,
  rules = [],
  createCapableTypes,
  viewerRules,
  guestRules,
}: BuildGateMatrixOptions): GateMatrix {
  const routes = resolvePluginRoutes({
    plugin,
    plugins: plugins ?? [plugin],
  }).map((route) => resolveAppRoute(route));

  const gates = routes.map((route) => route.gate);
  const ruleUniverse = new Map<string, AccessRule>();
  for (const rule of [...rules, ...gates.flatMap((gate) => gateRules({ gate }))]) {
    ruleUniverse.set(rule.qualifiedId, rule);
  }
  const types = createCapableTypes ?? [
    ...new Set(gates.flatMap((gate) => gateTeamTypes({ gate }))),
  ];

  const principals = personas.map((persona) => ({
    persona,
    principal: devPersonaPrincipal({
      persona,
      rules: [...ruleUniverse.values()],
      createCapableTypes: types,
      viewerRules,
      guestRules,
    }),
  }));

  return {
    personas,
    rows: routes.map((route) => ({
      id: route.id,
      path: route.path,
      listed: route.nav !== undefined,
      gate: route.gate,
      verdicts: Object.fromEntries(
        principals.map(({ persona, principal }) => [
          persona,
          evaluateGate({ gate: route.gate, principal }),
        ]),
      ) as Record<DevPersona, boolean>,
    })),
  };
}

/** The personas a route admits, in persona order. */
export function personasOfRoute({
  row,
}: {
  row: GateMatrixRow;
}): DevPersona[] {
  return DEV_PERSONAS.filter((persona) => row.verdicts[persona] === true);
}

/** The route ids whose sidebar entry a persona sees (listed and admitted). */
export function navEntriesOfPersona({
  matrix,
  persona,
}: {
  matrix: GateMatrix;
  persona: DevPersona;
}): string[] {
  return matrix.rows
    .filter((row) => row.listed && row.verdicts[persona] === true)
    .map((row) => row.id);
}

/** Expand an audience shorthand into the persona list. */
export function audiencePersonas({
  audience,
}: {
  audience: GateMatrixAudience;
}): DevPersona[] {
  if (audience === "everyone") return [...DEV_PERSONAS];
  if (audience === "signed-in") {
    return DEV_PERSONAS.filter((persona) => persona !== "guest");
  }
  if (audience === "nobody") return [];
  return DEV_PERSONAS.filter((persona) => audience.includes(persona));
}

function renderMatrix({ matrix }: { matrix: GateMatrix }): string {
  const idWidth = Math.max(5, ...matrix.rows.map((row) => row.id.length));
  const header = [
    "route".padEnd(idWidth),
    ...matrix.personas,
  ].join("  ");
  const lines = matrix.rows.map((row) =>
    [
      row.id.padEnd(idWidth),
      ...matrix.personas.map((persona) =>
        (row.verdicts[persona] ? "yes" : "no").padEnd(persona.length),
      ),
    ].join("  "),
  );
  return [header, ...lines].join("\n");
}

/**
 * Compare a matrix with an expectation. Returns one readable line per
 * difference (empty when they agree): a persona that may open a route it
 * should not (or the reverse), a route the plugin declares but the
 * expectation does not mention, an expected route the plugin does not declare.
 *
 * @public A test compares the pages each persona may open with the expected ones.
 */
export function diffGateMatrix({
  matrix,
  expected,
  exhaustive = true,
}: {
  matrix: GateMatrix;
  expected: GateMatrixExpectation;
  /** Require every route of the plugin to be listed in `expected` (default). */
  exhaustive?: boolean;
}): string[] {
  const problems: string[] = [];
  const known = new Set(matrix.rows.map((row) => row.id));
  for (const id of Object.keys(expected)) {
    if (!known.has(id)) {
      problems.push(
        `${id}: expected, but the plugin declares no such route (declared: ${[...known].join(", ") || "none"})`,
      );
    }
  }
  for (const row of matrix.rows) {
    const audience = expected[row.id];
    if (audience === undefined) {
      if (exhaustive) {
        problems.push(
          `${row.id} (${row.path}): not in the expectation; add it (now admits: ${personasOfRoute({ row }).join(", ") || "nobody"})`,
        );
      }
      continue;
    }
    const wanted = new Set(audiencePersonas({ audience }));
    for (const persona of matrix.personas) {
      const actual = row.verdicts[persona] === true;
      if (actual === wanted.has(persona)) continue;
      problems.push(
        `${row.id} (${row.path}): ${persona} ${actual ? "may open it" : "is denied"}, expected ${wanted.has(persona) ? "allowed" : "denied"}`,
      );
    }
  }
  return problems;
}

/**
 * Assert which persona may open which page, without a browser. Throws one
 * error listing every difference and the actual matrix, so a changed gate shows
 * the whole picture at once.
 *
 * ```ts
 * expectGateMatrix({
 *   plugin: stationFrontendPlugin,
 *   expected: {
 *     "stations.home": ["admin", "editor", "viewer"],
 *     "stations.create": ["admin", "editor"],
 *   },
 * });
 * ```
 *
 * `nav` additionally pins each persona's sidebar entries (route ids), which
 * are the listed routes the persona may open.
 */
export function expectGateMatrix({
  expected,
  nav,
  exhaustive,
  ...options
}: BuildGateMatrixOptions & {
  expected: GateMatrixExpectation;
  nav?: Partial<Record<DevPersona, readonly string[]>>;
  exhaustive?: boolean;
}): GateMatrix {
  const matrix = buildGateMatrix(options);
  const problems = diffGateMatrix({ matrix, expected, exhaustive });
  for (const [persona, ids] of Object.entries(nav ?? {}) as Array<
    [DevPersona, readonly string[]]
  >) {
    const actual = navEntriesOfPersona({ matrix, persona });
    const want = new Set(ids);
    for (const id of actual) {
      if (!want.has(id)) {
        problems.push(`nav: ${persona} sees the sidebar entry ${id}, expected none`);
      }
    }
    for (const id of ids) {
      if (!actual.includes(id)) {
        problems.push(`nav: ${persona} does not see the sidebar entry ${id}, expected it`);
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Gate matrix mismatch (${problems.length}):\n${problems
        .map((problem) => `  - ${problem}`)
        .join("\n")}\n\nActual matrix:\n${renderMatrix({ matrix })
        .split("\n")
        .map((line) => `  ${line}`)
        .join("\n")}`,
    );
  }
  return matrix;
}
