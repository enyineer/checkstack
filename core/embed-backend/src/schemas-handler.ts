import {
  EMBED_SCHEMA_BASE_PATH,
  WIDGET_LAYOUT_SCHEMA_PATH,
  WIDGET_LAYOUT_VERSION,
  renderWidgetLayoutJsonSchema,
} from "@checkstack/embed-common";

const HEADERS = {
  "content-type": "application/schema+json; charset=utf-8",
  // A host (Backstage) fetches the schema cross-origin to copy + pin it; it
  // holds the product's vocabulary only, no installation data.
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=60",
} as const;

function json({ body, status = 200 }: { body: string; status?: number }): Response {
  return new Response(body, { status, headers: HEADERS });
}

async function handleEmbedSchemasRequest(req: Request): Promise<Response> {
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
    return json({ body: JSON.stringify({ error: "Method not allowed" }), status: 405 });
  }

  const { pathname } = new URL(req.url);
  const index = pathname.indexOf(EMBED_SCHEMA_BASE_PATH);
  const rest =
    index === -1
      ? ""
      : pathname.slice(index + EMBED_SCHEMA_BASE_PATH.length).replace(/^\//, "");
  const file = decodeURIComponent(rest);

  if (file === "index.json") {
    return json({
      body: JSON.stringify(
        {
          schemas: [
            {
              name: "widget-layout",
              version: WIDGET_LAYOUT_VERSION,
              title: "Embed widget layout",
              path: WIDGET_LAYOUT_SCHEMA_PATH,
            },
          ],
        },
        null,
        2,
      ),
    });
  }

  if (file === `widget-layout.v${WIDGET_LAYOUT_VERSION}.json`) {
    return json({ body: renderWidgetLayoutJsonSchema() });
  }

  return json({
    body: JSON.stringify({
      error: `No schema "${file}". See ${EMBED_SCHEMA_BASE_PATH}/index.json.`,
    }),
    status: 404,
  });
}

/**
 * Plain HTTP route (not an RPC procedure, so never versioned) that publishes the
 * versioned widget LAYOUT JSON Schema at a stable URL, mirroring the GitOps
 * `schema-endpoint` pattern:
 *
 * - `/api/embed/v1/schemas/widget-layout.v1.json`: the layout vocabulary.
 * - `/api/embed/v1/schemas/index.json`: a machine-readable index of it.
 *
 * The bytes are the SAME render the generator writes to
 * `core/embed-common/generated/`, so a host that copies the file and one that
 * fetches the URL agree on one contract (critique m8). The route needs no
 * sign-in: the vocabulary describes the product, not an installation's data.
 */
export function createEmbedSchemasHandler(): (req: Request) => Promise<Response> {
  return handleEmbedSchemasRequest;
}
