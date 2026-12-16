/**
 * Shared implementation of the "no cross-domain imports" ESLint rules
 * (`no-cross-domain-frontend-imports`, `no-cross-domain-backend-imports`).
 *
 * A DOMAIN plugin's `*-<flavour>` package must not import ANOTHER domain
 * plugin's `*-<flavour>` package (see `.claude/rules/dependencies.md`).
 * Frontends and backends are the leaves of the dependency graph: what two
 * domain plugins share lives in a `*-common` or, for backends, in the owner's
 * `*-backend-api` contract package. Importing a platform package, a `*-common`,
 * a `*-backend-api` or a foundation package is fine.
 *
 * The domain and platform lists are the SAME ones the package-level guard
 * (`bun run check:dependency-direction`) uses, imported from
 * `core/scripts/src/doctor/dependency-direction.logic.ts`, so the two cannot drift. The
 * rules are the editor feedback; the guard is the CI backstop for `package.json`.
 */

import {
  DOMAIN_PLUGINS,
  PLATFORM_PLUGINS,
} from "../../core/scripts/src/doctor/dependency-direction.logic.ts";

const domainStems = new Set(DOMAIN_PLUGINS);
const platformStems = new Set(PLATFORM_PLUGINS);

/**
 * @param {{ flavour: "frontend" | "backend", description: string, advice: string }} options
 * @returns {import("eslint").Rule.RuleModule}
 */
export function createCrossDomainImportsRule({ flavour, description, advice }) {
  // `@checkstack/<stem>-<flavour>` and its subpaths; a `-backend-api` contract
  // package does not match (the flavour must end the package name).
  const importedPackage = new RegExp(`^@checkstack/(.+)-${flavour}(?:/.*)?$`);
  const ownDirectory = new RegExp(
    String.raw`[/\\](core|plugins)[/\\]([^/\\]+)-${flavour}[/\\]`,
  );

  /**
   * The stem of the domain package `filePath` belongs to, or `null` when the
   * file is not in a domain `*-<flavour>`. A package under `plugins/` is domain
   * by its location.
   */
  function ownDomainStem(filePath) {
    const match = ownDirectory.exec(filePath);
    if (!match) return null;
    const [, root, stem] = match;
    return root === "plugins" || domainStems.has(stem) ? stem : null;
  }

  /**
   * The stem of the OTHER domain package `source` imports, or `null`. Every
   * `core/` stem is classified (the guard fails otherwise), so a `*-<flavour>`
   * that is not platform is a domain plugin under `plugins/`.
   */
  function importedDomainStem(source) {
    const match = importedPackage.exec(source);
    if (!match) return null;
    const stem = match[1];
    return platformStems.has(stem) ? null : stem;
  }

  return {
    meta: {
      type: "problem",
      docs: { description },
      messages: {
        crossDomain: `"@checkstack/{{own}}-${flavour}" is a domain ${flavour} and must not import "{{source}}", another domain plugin's ${flavour}. ${advice} See .claude/rules/dependencies.md.`,
      },
      schema: [],
    },

    create(context) {
      const own = ownDomainStem(context.filename || context.getFilename());
      if (own === null) return {};

      /** @param {import("estree").Node} node @param {unknown} source */
      function check(node, source) {
        if (typeof source !== "string") return;
        const imported = importedDomainStem(source);
        if (imported === null || imported === own) return;
        context.report({
          node,
          messageId: "crossDomain",
          data: { own, source, imported },
        });
      }

      return {
        ImportDeclaration: (node) => check(node, node.source.value),
        ExportAllDeclaration: (node) => check(node, node.source.value),
        ExportNamedDeclaration: (node) => {
          if (node.source) check(node, node.source.value);
        },
        ImportExpression: (node) => {
          if (node.source.type === "Literal") check(node, node.source.value);
        },
      };
    },
  };
}
