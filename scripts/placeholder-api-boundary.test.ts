/**
 * Guard (UX re-check N1): a hook-free placeholder API that a plugin later
 * replaces with a hook-calling implementation must never be read by a
 * component that renders ACROSS that swap. A hard load of `/` crashed the
 * whole shell because `HomeRoute` called `useApi(accessApiRef).useGatePrincipal()`
 * on the placeholder and then on the real AccessApi, with a different hook
 * count.
 *
 * The invariant, checked over every non-test source in `core/` and `plugins/`:
 *
 * 1. A host default registered as an object literal with `use*` hooks is
 *    wrapped in `placeholderApi(...)`, so the boundary can see it.
 * 2. Every module that registers a placeholder renders
 *    `<PlaceholderApiBoundary>` inside its `<ApiProvider>`; the boundary
 *    remounts everything below it on the swap.
 * 3. No component rendered between `<ApiProvider>` and the boundary (the
 *    providers above it) calls `useApi(<placeholder ref>)`: it would render
 *    across the swap.
 * 4. No provider that opens a connection (the signals WebSocket) renders
 *    below the boundary: the remount would open it twice.
 * 5. The admin shell mounts its chrome only through `AccessApiReady`: the swap
 *    lands while plugins are still registering, so chrome mounted earlier
 *    (the command palette, the sidebar) lost its state at a random moment.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated" || entry === "dist") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (/\.tsx?$/.test(entry) && !/\.(test|stories|it\.test)\./.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function packageSources(): string[] {
  return ["core", "plugins"].flatMap((group) =>
    readdirSync(path.join(ROOT, group)).flatMap((name) => {
      const dir = path.join(ROOT, group, name, "src");
      try {
        return statSync(dir).isDirectory() ? listSources(dir) : [];
      } catch {
        return [];
      }
    }),
  );
}

const sources = packageSources().map((file) => ({
  file,
  rel: path.relative(ROOT, file),
  text: readFileSync(file, "utf8"),
}));

/** The balanced `{...}` starting at `start` (which must be a `{`). */
function balancedObject({ text, start }: { text: string; start: number }): string {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === "{") depth++;
    else if (text[index] === "}") {
      depth--;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return text.slice(start);
}

/**
 * `.register(fooApiRef, { useX: ... })` or `{ ref: fooApiRef, impl: { useX: ... } }`
 * (the host API list): a literal host default with hooks.
 */
function unmarkedHookLiterals({ text }: { text: string }): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(
    /(?:\.register\(\s*|\bref:\s*)(\w+),\s*(?:impl:\s*)?\{/g,
  )) {
    const literal = balancedObject({ text, start: match.index + match[0].length - 1 });
    if (/\buse[A-Z]\w*\s*[:(]/.test(literal)) found.push(match[1]);
  }
  return found;
}

/** The refs registered through `placeholderApi(...)` in this module. */
function placeholderRefs({ text }: { text: string }): string[] {
  return [
    ...text.matchAll(
      /(?:\.register\(\s*|\bref:\s*)(\w+),\s*(?:impl:\s*)?placeholderApi\b/g,
    ),
  ].map((match) => match[1]);
}

/** JSX tags opened between `<ApiProvider` and `<PlaceholderApiBoundary`. */
function tagsAboveBoundary({ text }: { text: string }): string[] | undefined {
  const provider = text.indexOf("<ApiProvider");
  const boundary = text.indexOf("<PlaceholderApiBoundary");
  if (provider === -1 || boundary === -1 || boundary < provider) return undefined;
  const between = text.slice(provider + "<ApiProvider".length, boundary);
  return [...between.matchAll(/<([A-Z]\w*)/g)].map((match) => match[1]);
}

/** JSX tags opened inside `<PlaceholderApiBoundary>...</PlaceholderApiBoundary>`. */
function tagsBelowBoundary({ text }: { text: string }): string[] | undefined {
  const open = text.indexOf("<PlaceholderApiBoundary");
  const close = text.indexOf("</PlaceholderApiBoundary>");
  if (open === -1 || close === -1 || close < open) return undefined;
  const inside = text.slice(open + "<PlaceholderApiBoundary".length, close);
  return [...inside.matchAll(/<([A-Z]\w*)/g)].map((match) => match[1]);
}

/** The source of the component `name`, from its definition to the next export. */
function componentBody({ name }: { name: string }): string | undefined {
  const definition = new RegExp(
    String.raw`export (?:const|function) ${name}\b`,
  );
  for (const { text } of sources) {
    const match = definition.exec(text);
    if (!match) continue;
    const rest = text.slice(match.index + match[0].length);
    const next = rest.search(/\nexport /);
    return next === -1 ? rest : rest.slice(0, next);
  }
  return undefined;
}

const hosts = sources.filter(({ text }) => placeholderRefs({ text }).length > 0);
const allPlaceholderRefs = [...new Set(hosts.flatMap(({ text }) => placeholderRefs({ text })))];

describe("placeholder APIs", () => {
  it("finds the shell's placeholder AccessApi (the guard is wired up)", () => {
    expect(hosts.map(({ rel }) => rel)).toContain("core/frontend/src/App.tsx");
    expect(allPlaceholderRefs).toContain("accessApiRef");
  });

  it("marks every literal host default that has hooks as a placeholder", () => {
    const offenders = sources.flatMap(({ rel, text }) =>
      unmarkedHookLiterals({ text }).map(
        (ref) => `${rel}: wrap the ${ref} default in placeholderApi(...)`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("renders a PlaceholderApiBoundary inside every host's ApiProvider", () => {
    const offenders = hosts
      .filter(({ text }) => tagsAboveBoundary({ text }) === undefined)
      .map(({ rel }) => `${rel}: render <PlaceholderApiBoundary> inside <ApiProvider>`);
    expect(offenders).toEqual([]);
  });

  // Smoke-test regression: the boundary remounts everything below it on the
  // swap, so a provider that opens a connection there opens it twice and
  // closes the first one mid-handshake (a console error on every page load).
  it("renders connection-opening providers above the boundary, never below it", () => {
    const opensConnection =
      /new (?:WebSocket|EventSource)\(|openSignalConnection\(/;
    const offenders = hosts.flatMap(({ rel, text }) =>
      (tagsBelowBoundary({ text }) ?? []).flatMap((tag) => {
        const body = componentBody({ name: tag });
        return tag === "SignalProvider" ||
          (body !== undefined && opensConnection.test(body))
          ? [`${rel}: <${tag}> opens a connection; render it above <PlaceholderApiBoundary>`]
          : [];
      }),
    );
    expect(offenders).toEqual([]);
    // The admin shell's signals socket is the one that hit this.
    const app = hosts.find(({ rel }) => rel === "core/frontend/src/App.tsx");
    expect(tagsAboveBoundary({ text: app?.text ?? "" })).toContain(
      "SignalProvider",
    );
    expect(componentBody({ name: "SignalProvider" })).toMatch(opensConnection);
  });

  it("reads no placeholder API in a component above the boundary", () => {
    const readsPlaceholder = new RegExp(
      String.raw`useApi\(\s*(?:${allPlaceholderRefs.join("|")})\s*\)`,
    );
    const offenders = hosts.flatMap(({ rel, text }) =>
      (tagsAboveBoundary({ text }) ?? []).flatMap((tag) => {
        const body = componentBody({ name: tag });
        return body !== undefined && readsPlaceholder.test(body)
          ? [`${rel}: <${tag}> renders above <PlaceholderApiBoundary> but reads a placeholder API`]
          : [];
      }),
    );
    expect(offenders).toEqual([]);
  });

  // Regression (vite 8.4 flake): the swap landed right after page load and
  // remounted the already-visible navbar, closing a just-opened palette.
  it("mounts the admin shell's router only behind AccessApiReady", () => {
    const app = sources.find(({ rel }) => rel === "core/frontend/src/App.tsx");
    const body = app?.text ?? "";
    const gate = body.indexOf("<AccessApiReady");
    const router = body.indexOf("<BrowserRouter>");
    expect(gate).toBeGreaterThan(-1);
    expect(router).toBeGreaterThan(gate);
  });
});
