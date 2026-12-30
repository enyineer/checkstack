import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { buildTypeAcquisitionPath } from "@checkstack/script-packages-common";
import type { AuthService } from "@checkstack/backend-api";
import { createTypeClosureHttpHandler } from "./type-acquisition-route";
import { storePaths } from "./data-dir";

/** Only `authenticate` is used by the handler. */
const stub: Pick<AuthService, "authenticate"> = {
  authenticate: async () => ({ type: "service", pluginId: "test" }),
};
const auth = stub as unknown as AuthService;

describe("createTypeClosureHttpHandler", () => {
  let storeRoot: string;
  beforeAll(async () => {
    storeRoot = await mkdtemp(path.join(tmpdir(), "cs-types-route-"));
    await mkdir(path.join(storePaths(storeRoot).trees, "built", "node_modules"), {
      recursive: true,
    });
  });
  afterAll(async () => {
    await rm(storeRoot, { recursive: true, force: true });
  });

  const get = ({ current, asked }: { current: string | null; asked: string }) =>
    createTypeClosureHttpHandler({
      auth,
      getLockfileHash: async () => current,
      storeRoot,
      logger: createMockLogger(),
    })(
      new Request(
        `https://host/api/script-packages${buildTypeAcquisitionPath({ lockfileHash: asked, specifier: "zod" })}`,
      ),
    );

  test("caches an answer read from the built tree", async () => {
    const res = await get({ current: "built", asked: "built" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("immutable");
  });

  test("does not cache an answer while the tree is not built here", async () => {
    const res = await get({ current: "pending", asked: "pending" });
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  test("does not cache an answer for a hash that is not installed", async () => {
    const res = await get({ current: null, asked: "built" });
    expect(res.status).toBe(409);
    expect(res.headers.get("Cache-Control")).toBeNull();
  });
});
