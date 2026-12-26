import {
  GITOPS_SCHEMA_BASE_PATH,
  GITOPS_SCHEMA_INDEX_PATH,
  gitopsKindSchemaPath,
  type KindDescription,
} from "@checkstack/gitops-common";
import { resolveOptionalText } from "@checkstack/common";
import type { InternalEntityKindRegistry } from "./kind-registry";
import { buildAnyKindSchema } from "./kind-schemas";

const HEADERS = {
  "content-type": "application/schema+json; charset=utf-8",
  // Editors fetch the schema cross-origin; it holds product reference data only.
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=60",
} as const;

function json({ body, status = 200 }: { body: unknown; status?: number }): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: HEADERS,
  });
}

/**
 * Plain HTTP route (not an RPC procedure, so never versioned) that publishes
 * the JSON Schema of every kind at a stable URL for editors:
 *
 * - `/api/gitops/v1/schemas/index.json`: every published schema.
 * - `/api/gitops/v1/schemas/checkstack.json`: a document of ANY kind.
 * - `/api/gitops/v1/schemas/<Kind>.json`: one kind.
 *
 * The schemas describe the product (kinds, fields, extension namespaces), not
 * an installation's data, so the route needs no sign-in: the YAML language
 * server cannot send credentials.
 */
export function createSchemasHandler({
  kindRegistry,
}: {
  kindRegistry: InternalEntityKindRegistry;
}): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, HEAD, OPTIONS",
        },
      });
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return json({ body: { error: "Method not allowed" }, status: 405 });
    }

    const { pathname } = new URL(req.url);
    const index = pathname.indexOf(GITOPS_SCHEMA_BASE_PATH);
    const rest =
      index === -1
        ? ""
        : pathname.slice(index + GITOPS_SCHEMA_BASE_PATH.length).replace(/^\//, "");
    const file = decodeURIComponent(rest);

    const kinds = kindRegistry.getKinds();

    if (file === "index.json") {
      return json({
        body: {
          schemas: [
            {
              kind: "*",
              title: "Any Checkstack manifest",
              path: `${GITOPS_SCHEMA_BASE_PATH}/checkstack.json`,
            },
            ...kinds
              .toSorted((a, b) => a.kind.localeCompare(b.kind))
              .map((definition) => ({
                kind: definition.kind,
                apiVersion: definition.apiVersion,
                title: resolveOptionalText(definition.docs?.summary) ?? definition.kind,
                path: gitopsKindSchemaPath({ kind: definition.kind }),
              })),
          ],
        },
      });
    }

    if (file === "checkstack.json") {
      return json({
        body: buildAnyKindSchema({
          kinds,
          // Relative to the fetched URL, so any host or proxy prefix works.
          schemaUrlOf: ({ kind }) => `${encodeURIComponent(kind)}.json`,
        }),
      });
    }

    const kindName = file.endsWith(".json") ? file.slice(0, -".json".length) : "";
    if (kindName !== "") {
      const described: KindDescription | undefined = kindRegistry.describeKind({
        kind: kindName,
      });
      if (described) return json({ body: described.documentSchema });
    }
    return json({
      body: {
        error: `No schema "${file}". See ${GITOPS_SCHEMA_INDEX_PATH}.`,
      },
      status: 404,
    });
  };
}
