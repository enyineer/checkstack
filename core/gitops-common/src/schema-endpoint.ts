import { CHECKSTACK_NAMESPACE, CHECKSTACK_API_VERSION, namespaceOf } from "./namespace";

/**
 * Stable location of the published JSON Schemas of the GitOps kinds. They let
 * an editor validate manifests as you type (VS Code with the YAML extension:
 * `# yaml-language-server: $schema=<url>`). The path is permanent; it is a
 * plain HTTP route, not an RPC procedure.
 */
export const GITOPS_SCHEMA_BASE_PATH = "/api/gitops/v1/schemas";

/**
 * Path of the schema of one kind, for example
 * `/api/gitops/v1/schemas/System.json`. A kind outside Checkstack's namespace
 * names it: `/api/gitops/v1/schemas/acme.com/System.json`.
 */
export function gitopsKindSchemaPath({
  kind,
  apiVersion = CHECKSTACK_API_VERSION,
}: {
  kind: string;
  apiVersion?: string;
}): string {
  const namespace = namespaceOf(apiVersion);
  const prefix =
    namespace === CHECKSTACK_NAMESPACE ? "" : `${encodeURIComponent(namespace)}/`;
  return `${GITOPS_SCHEMA_BASE_PATH}/${prefix}${encodeURIComponent(kind)}.json`;
}

/** Path of the schema that accepts a manifest of ANY registered kind. */
export const GITOPS_ANY_KIND_SCHEMA_PATH = `${GITOPS_SCHEMA_BASE_PATH}/checkstack.json`;

/** Path of the machine-readable index of every published schema. */
export const GITOPS_SCHEMA_INDEX_PATH = `${GITOPS_SCHEMA_BASE_PATH}/index.json`;

/** The modeline that points an editor at the schema of a kind. */
export function gitopsSchemaModeline({
  origin,
  kind,
  apiVersion,
}: {
  origin: string;
  kind: string | undefined;
  apiVersion?: string;
}): string {
  const path =
    kind === undefined
      ? GITOPS_ANY_KIND_SCHEMA_PATH
      : gitopsKindSchemaPath({ kind, apiVersion });
  return `# yaml-language-server: $schema=${origin}${path}`;
}
