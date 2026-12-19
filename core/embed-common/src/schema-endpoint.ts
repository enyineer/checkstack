import { WIDGET_LAYOUT_VERSION } from "./limits";

/**
 * Stable location of the published widget JSON Schemas, mirroring the GitOps
 * `schema-endpoint` pattern. The path is permanent: the host pins the schema by
 * its sha256 (`core/embed-common/generated/`), so a host copies the bytes once
 * and a change is an explicit, versioned bump.
 */
export const EMBED_SCHEMA_BASE_PATH = "/api/embed/v1/schemas";

/** Path of the versioned widget LAYOUT schema, for example `/api/embed/v1/schemas/widget-layout.v1.json`. */
export const WIDGET_LAYOUT_SCHEMA_PATH = `${EMBED_SCHEMA_BASE_PATH}/widget-layout.v${WIDGET_LAYOUT_VERSION}.json`;
