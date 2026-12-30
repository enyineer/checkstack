/**
 * Repo guard: server code reaches another server only through a client that
 * limits the size of the answer, so `.text()` / `.json()` / `.arrayBuffer()`
 * cannot fill the memory of a pod. The limit is in the shared clients of
 * `@checkstack/backend-api` (`boundedFetch`, `createExternalFetch`,
 * `createGuardedFetch`); this test fails on a use of the global `fetch`.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

const ROOT = resolve(import.meta.dir, "..");

/** The shared clients themselves, and streams with limits of their own. */
const ALLOWED = new Set([
  "core/backend-api/src/response-cap.ts",
  "core/backend-api/src/external-fetch.ts",
  "core/backend-api/src/guarded-fetch.ts",
  // Only ever calls this instance.
  "core/backend-api/src/instance-fetch.ts",
  "core/backend-api/src/outbound-tls-trust.ts",
  // Large downloads, limited by the download itself.
  "core/outbound-proxy-backend/src/transport.ts",
  // Objects are streamed to the caller; every other answer is limited.
  "plugins/storage-s3-backend/src/s3-client.ts",
]);

/** TEMPORARY: remove each entry when the file uses a shared client. */
const PENDING = new Set([
  "core/ai-backend/src/openai-provider.ts",
  "plugins/healthcheck-container-backend/src/runtime-api.ts",
  "plugins/healthcheck-http-backend/src/strategy.ts",
  "plugins/healthcheck-jenkins-backend/src/strategy.ts",
  "plugins/healthcheck-kubernetes-backend/src/strategy.ts",
]);

/** Browser code, developer tools and test helpers call no third party here. */
const NOT_SERVER =
  /^core\/(frontend|ui|e2e|screenshots|dev-server|create-checkstack-plugin|scripts|test-utils[^/]*|[^/]*-frontend(-api)?)\/|\/(testing|generated)\/|(\.test|\.it\.test|\.d|test-support|test-utils|-fake|testing)\.ts$/;

const declaresFetch = (node: ts.Node): boolean => {
  const named = (name: ts.BindingName): boolean =>
    ts.isIdentifier(name)
      ? name.text === "fetch"
      : name.elements.some((e) => ts.isBindingElement(e) && named(e.name));
  if (ts.isFunctionLike(node)) {
    return node.parameters.some((p) => named(p.name));
  }
  if (ts.isBlock(node) || ts.isSourceFile(node)) {
    return node.statements.some(
      (s) =>
        (ts.isVariableStatement(s) &&
          s.declarationList.declarations.some((d) => named(d.name))) ||
        (ts.isFunctionDeclaration(s) && s.name?.text === "fetch"),
    );
  }
  return false;
};

const isShadowed = (node: ts.Node): boolean => {
  for (let up: ts.Node | undefined = node.parent; up; up = up.parent) {
    if (declaresFetch(up)) return true;
  }
  return false;
};

/** True for an identifier that reads the value of the global `fetch`. */
const isGlobalFetch = (node: ts.Identifier): boolean => {
  if (node.text !== "fetch") return false;
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) {
    if (parent.name === node) {
      return parent.expression.getText() === "globalThis";
    }
    return parent.name.text !== "preconnect" && !isShadowed(node);
  }
  const isRead =
    (ts.isCallExpression(parent) &&
      (parent.expression === node || parent.arguments.includes(node))) ||
    (ts.isBinaryExpression(parent) && parent.right === node) ||
    (ts.isConditionalExpression(parent) && parent.condition !== node) ||
    ((ts.isPropertyAssignment(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isVariableDeclaration(parent)) &&
      parent.initializer === node) ||
    ts.isShorthandPropertyAssignment(parent);
  return isRead && !isShadowed(node);
};

export function findGlobalFetch({ source }: { source: string }): number[] {
  const file = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && isGlobalFetch(node)) {
      lines.push(file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

const offenders = new Map<string, number[]>();
for (const pattern of ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]) {
  for (const path of new Glob(pattern).scanSync({ cwd: ROOT })) {
    if (path.includes("node_modules") || NOT_SERVER.test(path)) continue;
    const source = readFileSync(resolve(ROOT, path), "utf8");
    if (!source.includes("fetch")) continue;
    const lines = findGlobalFetch({ source });
    if (lines.length > 0) offenders.set(path, lines);
  }
}

describe("answers of other servers are size limited", () => {
  it("finds every way of using the global fetch", () => {
    for (const source of [
      "await fetch(url);",
      "const send = options.fetchImpl ?? fetch;",
      "const f = ({ fetchImpl = fetch }) => fetchImpl;",
      "const send = globalThis.fetch;",
      "call({ fetchImpl: fetch });",
    ]) {
      expect(findGlobalFetch({ source })).toEqual([1]);
    }
    for (const source of [
      "const f = (fetch: Send) => fetch(url);",
      "let impl: typeof fetch;",
      "client.fetch(url);",
      "const s = `await fetch(url)`;",
    ]) {
      expect(findGlobalFetch({ source })).toEqual([]);
    }
  });

  it("uses a shared client in all server code", () => {
    const unexpected = [...offenders]
      .filter(([path]) => !ALLOWED.has(path) && !PENDING.has(path))
      .map(([path, lines]) => `${path}:${lines.join(",")}`);
    expect(unexpected).toEqual([]);
  });

  it("lists no file as pending that is done", () => {
    expect([...PENDING].filter((path) => !offenders.has(path))).toEqual([]);
  });
});
