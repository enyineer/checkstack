/**
 * Guard: a Checkstack credential never leaves this instance.
 *
 * `coreServices.fetch` used to have a bare `fetch(url)` that added the plugin's
 * service token (full access) to a request to ANY host, and followed redirects
 * with it. The member is gone, and every client that carries a credential is
 * built on `createInstanceFetch`, which refuses another origin
 * (`core/backend-api/src/instance-fetch.test.ts` proves it on real servers).
 * This guard keeps a second way from appearing: tokens are minted, and RPC links
 * are built, only where that fetch is used.
 *
 * Run: `bun run test scripts/instance-credentials.test.ts`
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import type { Fetch } from "../core/backend-api/src/types.ts";

const ROOT = path.join(import.meta.dir, "..");

/** Compile-time: the service offers no call that takes a URL. */
const members: Record<keyof Fetch, true> = { forPlugin: true };

function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

const backendSources = [...new Glob("{core,plugins}/*/src/**/*.ts").scanSync(ROOT)]
  .filter(
    // The browser never holds a service token, and the repo's own tools
    // (screenshots, e2e) are not part of a running instance.
    (file) =>
      !/\.(test|it\.test|stories)\.ts$|\/generated\/|-frontend\/|core\/(ui|frontend|frontend-api|sdk|screenshots|e2e|scripts)\//.test(file),
  )
  .map((file) => ({
    file,
    source: stripComments(readFileSync(path.join(ROOT, file), "utf8")),
  }));

describe("Checkstack credentials stay on this instance", () => {
  it("coreServices.fetch has no member that takes a URL", () => {
    expect(Object.keys(members)).toEqual(["forPlugin"]);
  });

  it("a token is signed only for a client built on createInstanceFetch", () => {
    const offenders = backendSources
      .filter(({ source }) => /\bjwtService\s*\.sign\s*\(/.test(source))
      .filter(
        ({ source }) =>
          // The dev persona switch signs a token it hands to `authenticate`
          // in the same process; no request is sent.
          !/createInstanceFetch|createVersionedRpcClient/.test(source) &&
          /\bfetch\s*\(/.test(source),
      )
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("a backend RPC link is built only by createVersionedRpcClient", () => {
    const offenders = backendSources
      .filter(({ source }) => /new RPCLink\s*\(/.test(source))
      .map(({ file }) => file);
    expect(offenders).toEqual(["core/backend-api/src/user-rpc-client.ts"]);
  });

  it("no code that signs tokens or knows the internal URL calls the global fetch", () => {
    const offenders = backendSources
      .filter(({ source }) => /\bjwtService\b|\binternalUrl\b|INTERNAL_URL/.test(source))
      .filter(({ source }) => /(^|[^.\w])fetch\s*\(/m.test(source))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });
});
