import { describe, expect, it } from "bun:test";
import { apiDocsContract } from "@checkstack/api-docs-common";
import { generateOpenApiSpec } from "./openapi-router";

/**
 * Guards that `/api/openapi.json` can actually be generated. One procedure the
 * OpenAPI generator rejects fails the WHOLE document (HTTP 500), which breaks
 * every integration that reads the spec. The regression this pins:
 * `api-docs.getOverview` declared `.input(z.void())`; with its `ai.effect:
 * "read"` it is served as GET, and oRPC refuses a GET whose input schema is not
 * an object.
 */
describe("generateOpenApiSpec", () => {
  it("generates a document for every api-docs procedure", async () => {
    const spec = (await generateOpenApiSpec({
      baseUrl: "http://localhost",
      pluginManager: {
        getAllVersionedContracts: () => [
          { pluginId: "api-docs", version: 1, contract: apiDocsContract },
        ],
      },
    })) as { paths: Record<string, unknown> };

    expect(Object.keys(spec.paths)).toContain("/rest/api-docs/v1/getOverview");
  });
});
