import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  addressFromSubject,
  listCatalogUsers,
  lookupCatalogUser,
  parseEntityRefInput,
  readEntityField,
} from "./catalog";

const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;

function stubFetch(handler: (url: URL) => Response) {
  const urls: URL[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(url);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tok");
    return handler(url);
  }) as unknown as typeof fetch;
  return { fetchFn, urls };
}

const jane = {
  kind: "User",
  metadata: { name: "Jane.Doe", namespace: "default", annotations: { "ldap.example.com/uid": "jdoe" } },
  spec: { profile: { email: "jane@corp.example", displayName: "Jane Doe" } },
};

describe("catalog users", () => {
  it("lists users with the requested match fields and follows the cursor", async () => {
    const { fetchFn, urls } = stubFetch((url) =>
      url.searchParams.get("cursor")
        ? Response.json({ items: [], pageInfo: {} })
        : Response.json({ items: [jane, { kind: "User", metadata: {} }], pageInfo: { nextCursor: "c2" } }),
    );
    const fields = ["spec.profile.email", "metadata.annotations.ldap.example.com/uid"];
    const page = await listCatalogUsers({ baseUrl: "https://bs.example/", token: "tok", fetchFn, logger, fields });
    expect(page).toEqual({
      entries: [
        {
          address: { entityRef: "user:default/jane.doe" },
          displayName: "Jane Doe",
          values: {
            "spec.profile.email": "jane@corp.example",
            "metadata.annotations.ldap.example.com/uid": "jdoe",
          },
        },
      ],
      nextCursor: "c2",
    });
    expect(urls[0].pathname).toBe("/api/catalog/entities/by-query");
    expect(urls[0].searchParams.get("filter")).toBe("kind=user");
    expect(urls[0].searchParams.get("fields")).toContain("metadata.annotations");

    await listCatalogUsers({ baseUrl: "https://bs.example", token: "tok", fetchFn, logger, fields, cursor: "c2" });
    // A cursor carries the filter; it is not sent again.
    expect(urls[1].searchParams.get("cursor")).toBe("c2");
    expect(urls[1].searchParams.has("filter")).toBe(false);
  });

  it("reads every page of a multi-page catalog and stops when the cursor is gone", async () => {
    const user = (name: string) => ({
      kind: "User",
      metadata: { name, namespace: "default" },
      spec: { profile: { email: `${name}@corp.example` } },
    });
    const pages = [
      { items: [user("a"), user("b")], pageInfo: { nextCursor: "c2" } },
      { items: [user("c")], pageInfo: { nextCursor: "c3" } },
      { items: [user("d")], pageInfo: {} },
    ];
    let call = 0;
    const { fetchFn, urls } = stubFetch(() => Response.json(pages[call++]));
    // The platform walks the directory until the reader stops handing back a
    // cursor; this mirrors that loop so the page contract is exercised.
    const entries: string[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = await listCatalogUsers({
        baseUrl: "https://bs.example",
        token: "tok",
        fetchFn,
        logger,
        fields: [],
        ...(cursor ? { cursor } : {}),
      });
      entries.push(...page.entries.map((entry) => entry.address.entityRef));
      if (!page.nextCursor) {
        cursor = undefined;
        break;
      }
      cursor = page.nextCursor;
    }
    expect(entries).toEqual([
      "user:default/a",
      "user:default/b",
      "user:default/c",
      "user:default/d",
    ]);
    // Every page was fetched, the cursor advanced, and the loop ended.
    expect(urls).toHaveLength(3);
    expect(urls[1].searchParams.get("cursor")).toBe("c2");
    expect(urls[2].searchParams.get("cursor")).toBe("c3");
    expect(cursor).toBeUndefined();
  });

  it("throws when the catalog cannot be read (nothing is changed on a failed sync)", async () => {
    const { fetchFn } = stubFetch(() => new Response("denied", { status: 401 }));
    await expect(
      listCatalogUsers({ baseUrl: "https://bs.example", token: "tok", fetchFn, logger, fields: [] }),
    ).rejects.toThrow("HTTP 401");
  });

  it("looks one user up by ref; 404 means not found", async () => {
    const { fetchFn, urls } = stubFetch((url) =>
      url.pathname.endsWith("/jane.doe") ? Response.json(jane) : new Response("", { status: 404 }),
    );
    const found = await lookupCatalogUser({
      baseUrl: "https://bs.example",
      token: "tok",
      fetchFn,
      logger,
      address: { entityRef: "user:default/jane.doe" },
      fields: ["spec.profile.email"],
    });
    expect(found?.values).toEqual({ "spec.profile.email": "jane@corp.example" });
    expect(urls[0].pathname).toBe("/api/catalog/entities/by-name/user/default/jane.doe");
    expect(
      await lookupCatalogUser({
        baseUrl: "https://bs.example",
        token: "tok",
        fetchFn,
        logger,
        address: { entityRef: "user:default/ghost" },
        fields: [],
      }),
    ).toBeUndefined();
  });
});

describe("entity refs", () => {
  it("reads nested and annotation fields", () => {
    expect(readEntityField({ entity: jane, path: "metadata.name" })).toBe("Jane.Doe");
    expect(readEntityField({ entity: jane, path: "metadata.annotations.ldap.example.com/uid" })).toBe("jdoe");
    expect(readEntityField({ entity: jane, path: "spec.nope" })).toBeUndefined();
  });

  it("only takes a user from a sign-in subject", () => {
    expect(addressFromSubject({ sub: "user:default/Jane" })).toEqual({ entityRef: "user:default/jane" });
    expect(addressFromSubject({ sub: "group:default/x" })).toBeUndefined();
    expect(addressFromSubject({ sub: 42 })).toBeUndefined();
    expect(parseEntityRefInput({ input: "  jane  " })).toEqual({ entityRef: "user:default/jane" });
  });
});
