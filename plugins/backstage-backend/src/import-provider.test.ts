import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/backend-api";

import { createBackstageImportProviderType } from "./import-provider";

const logger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

function catalogResponse(entities: unknown[]): Response {
  return new Response(JSON.stringify(entities), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const IMPORTED = {
  apiVersion: "backstage.io/v1alpha1",
  kind: "Component",
  metadata: {
    name: "payments-api",
    namespace: "default",
    title: "Payments API",
    annotations: { "checkstack.dev/import": "true" },
  },
};

const NOT_IMPORTED = {
  apiVersion: "backstage.io/v1alpha1",
  kind: "Component",
  metadata: { name: "search", namespace: "default" },
};

describe("backstage import provider type", () => {
  it("is a GitOps provider type with the frozen secret field", () => {
    const type = createBackstageImportProviderType();
    expect(type.id).toBe("backstage");
    expect(type.label).toBe("Backstage");
    expect(type.secretFields).toEqual(["authToken"]);
  });

  it("reads the catalog and emits a System manifest per allow-listed entity", async () => {
    const type = createBackstageImportProviderType();
    let requested = "";
    let authHeader: string | undefined;
    const files = await type.scraper.discoverFiles({
      target: "https://backstage.example.com/",
      pathPattern: "catalog",
      authToken: "svc-token",
      config: { namespaces: ["default"], kinds: ["component"] },
      logger,
      fetch: async (input, init) => {
        requested = String(input);
        authHeader = new Headers(init?.headers).get("Authorization") ?? undefined;
        return catalogResponse([IMPORTED, NOT_IMPORTED]);
      },
    });
    expect(requested).toBe("https://backstage.example.com/api/catalog/entities");
    expect(authHeader).toBe("Bearer svc-token");
    expect(files).toHaveLength(1);
    expect(files[0]?.repository).toBe("backstage.example.com");
    expect(files[0]?.filePath).toBe("component:default/payments-api");
    const manifest = JSON.parse(files[0]?.content ?? "{}") as { kind: string };
    expect(manifest.kind).toBe("System");
  });

  it("fails loudly when the catalog read fails", async () => {
    const type = createBackstageImportProviderType();
    await expect(
      type.scraper.discoverFiles({
        target: "https://backstage.example.com",
        pathPattern: "catalog",
        config: { namespaces: ["default"], kinds: ["component"] },
        logger,
        fetch: async () => new Response("nope", { status: 500 }),
      }),
    ).rejects.toThrow(/HTTP 500/);
  });
});
