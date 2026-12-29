import { afterEach, describe, expect, it } from "bun:test";
import {
  legacyBareId,
  legacyGone,
  legacyInputFields,
  legacyRename,
  legacyWholeList,
  type LegacyApi,
} from "@checkstack/backend-api";
import {
  clearPluginLegacyApi,
  serveLegacyProcedure,
  setPluginLegacyApi,
} from "./legacy-api-dispatch";

/** A current API of three items: `/listThings` is paginated, `/getThing` echoes. */
const items = Array.from({ length: 230 }, (_, i) => ({ id: `t${i}`, at: new Date(0) }));
const seen: { method: string; path: string; body: unknown; auth: string | null }[] = [];

async function current(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const body: unknown =
    request.method === "GET" ? Object.fromEntries(url.searchParams) : await request.json();
  seen.push({ method: request.method, path: url.pathname, body, auth: request.headers.get("authorization") });
  if (url.pathname.endsWith("/forbidden")) {
    return Response.json({ json: { code: "FORBIDDEN", status: 403, message: "no" } }, { status: 403 });
  }
  if (url.pathname.endsWith("/listThings")) {
    const { limit = 20, offset = 0 } = (body as { json: { limit?: number; offset?: number } }).json;
    const page = items.slice(offset, offset + limit);
    return Response.json({
      json: { items: page, total: items.length, limit, offset },
      meta: page.map((_, i) => [1, "items", i, "at"]),
    });
  }
  return Response.json(url.pathname.startsWith("/rest") ? { got: body } : { json: { got: body } });
}

const legacyApi: LegacyApi = {
  getThing: legacyRename({ to: "readThing" }),
  getSecret: legacyRename({ to: "secrets.readSecret" }),
  assign: legacyInputFields({ to: "assign", fields: { configId: "configurationId" } }),
  deleteThing: legacyBareId({ to: "deleteThing" }),
  things: legacyWholeList({ to: "listThings", key: "things" }),
  blocked: legacyRename({ to: "forbidden" }),
  createView: legacyGone({ message: "Saved views were removed." }),
};

async function call({
  procedure,
  body,
  prefix = "/api",
  method = "POST",
  query = "",
}: {
  procedure: string;
  body?: unknown;
  prefix?: "/api" | "/rest";
  method?: string;
  query?: string;
}): Promise<{ status: number; json: unknown } | undefined> {
  setPluginLegacyApi({ pluginId: "demo", legacyApi });
  const response = await serveLegacyProcedure({
    request: new Request(`http://x${prefix}/demo/${procedure}${query}`, {
      method,
      headers: { authorization: "Bearer ck_1", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    prefix,
    pluginId: "demo",
    procedure,
    dispatch: current,
  });
  return response && { status: response.status, json: await response.json() };
}

afterEach(() => {
  seen.length = 0;
  clearPluginLegacyApi({ pluginId: "demo" });
});

describe("an unversioned call written for 0.x", () => {
  it("reaches the renamed procedure at its versioned path with the caller's credentials", async () => {
    await call({ procedure: "getThing", body: { json: { id: "a" } } });
    await call({ procedure: "getSecret", body: {} });
    expect(seen).toEqual([
      { method: "POST", path: "/api/demo/v1/readThing", body: { json: { id: "a" } }, auth: "Bearer ck_1" },
      { method: "POST", path: "/api/secrets/v1/readSecret", body: {}, auth: "Bearer ck_1" },
    ]);
  });

  it("translates a renamed field and a bare id, and takes the current form as it is", async () => {
    await call({ procedure: "assign", body: { json: { configId: "c", systemId: "s" } } });
    await call({ procedure: "assign", body: { json: { configurationId: "c2" } } });
    await call({ procedure: "deleteThing", body: { json: "x" } });
    await call({ procedure: "deleteThing", body: { json: { id: "y" } } });
    expect(seen.map((s) => s.body)).toEqual([
      { json: { configurationId: "c", systemId: "s" } },
      { json: { configurationId: "c2" } },
      { json: { id: "x" } },
      { json: { id: "y" } },
    ]);
  });

  it("returns a whole list of a procedure that became paginated, dates included", async () => {
    const all = await call({ procedure: "things", body: { json: {} } });
    const { json, meta } = all?.json as { json: { things: unknown[]; items: unknown[] }; meta: unknown[] };
    expect(json.things).toHaveLength(230);
    expect(json.items).toHaveLength(230);
    // The date type travels for the old key too.
    expect(meta).toContainEqual([1, "things", 229, "at"]);
    expect(seen).toHaveLength(3);
  });

  it("speaks REST: query parameters in, plain JSON out", async () => {
    const data = encodeURIComponent(JSON.stringify({ json: { id: "a" } }));
    await call({ procedure: "getThing", method: "GET", query: `?data=${data}` });
    expect(seen.pop()).toMatchObject({
      method: "GET",
      path: "/api/demo/v1/readThing",
      body: { data: JSON.stringify({ json: { id: "a" } }) },
    });
    const response = await call({ procedure: "getThing", prefix: "/rest", method: "GET", query: "?id=a" });
    expect(seen[0]).toMatchObject({ method: "GET", path: "/rest/demo/v1/readThing" });
    expect(response).toEqual({ status: 200, json: { got: { id: "a" } } });
  });

  it("passes a refusal through and explains a removed procedure", async () => {
    expect((await call({ procedure: "blocked", body: {} }))?.status).toBe(403);
    expect(await call({ procedure: "createView", body: {} })).toEqual({
      status: 410,
      json: { json: { defined: false, code: "GONE", status: 410, message: "Saved views were removed." } },
    });
  });

  it("leaves everything else to the current API", async () => {
    expect(await call({ procedure: "readThing", body: {} })).toBeUndefined();
    expect(await call({ procedure: "toString", body: {} })).toBeUndefined();
  });
});
