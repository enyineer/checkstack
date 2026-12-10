/**
 * The principal catalog of the gate visibility matrix
 * (`scripts/gate-visibility-matrix.test.ts`).
 *
 * A principal is the set of facts a gate is evaluated against. The catalog is
 * derived from the rule ids and resource types stored in the baseline fixture,
 * so the matrix covers every kind of caller for every rule and type that any
 * route, nav entry or settings section ever named:
 *
 *  - `guest`: not signed in, no rules.
 *  - `guest+<rule>`: not signed in, the Anonymous role holds one rule.
 *  - `user`: signed in, no rules, no teams.
 *  - `user+<rule>`: signed in, one global rule (a global rule holder).
 *  - `member`: signed in, belongs to a team but manages none.
 *  - `manager`: signed in, manages a team, holds no grant on a type.
 *  - `team+<type>`: signed in, a team grant on one resource type, no rule.
 *  - `admin`: signed in with the `*` wildcard.
 */

export interface MatrixPrincipal {
  name: string;
  isAuthenticated: boolean;
  accessRules: readonly string[];
  isInAnyTeam: boolean;
  managesAnyTeam: boolean;
  manageableTypes: ReadonlySet<string>;
}

function principal({
  name,
  isAuthenticated,
  accessRules = [],
  isInAnyTeam = false,
  managesAnyTeam = false,
  manageableTypes = [],
}: {
  name: string;
  isAuthenticated: boolean;
  accessRules?: readonly string[];
  isInAnyTeam?: boolean;
  managesAnyTeam?: boolean;
  manageableTypes?: readonly string[];
}): MatrixPrincipal {
  return {
    name,
    isAuthenticated,
    accessRules,
    isInAnyTeam,
    managesAnyTeam,
    manageableTypes: new Set(manageableTypes),
  };
}

export function buildMatrixPrincipals({
  rules,
  types,
}: {
  rules: readonly string[];
  types: readonly string[];
}): MatrixPrincipal[] {
  return [
    principal({ name: "guest", isAuthenticated: false }),
    ...rules.map((rule) =>
      principal({
        name: `guest+${rule}`,
        isAuthenticated: false,
        accessRules: [rule],
      }),
    ),
    principal({ name: "user", isAuthenticated: true }),
    ...rules.map((rule) =>
      principal({
        name: `user+${rule}`,
        isAuthenticated: true,
        accessRules: [rule],
      }),
    ),
    principal({ name: "member", isAuthenticated: true, isInAnyTeam: true }),
    principal({
      name: "manager",
      isAuthenticated: true,
      isInAnyTeam: true,
      managesAnyTeam: true,
    }),
    ...types.map((type) =>
      principal({
        name: `team+${type}`,
        isAuthenticated: true,
        isInAnyTeam: true,
        manageableTypes: [type],
      }),
    ),
    principal({ name: "admin", isAuthenticated: true, accessRules: ["*"] }),
  ];
}
