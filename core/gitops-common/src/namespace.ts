/**
 * The ONLY place that takes a GitOps `apiVersion` apart or builds the identity
 * of an object. Everything else asks here (`scripts/gitops-api-version.test.ts`
 * fails on code that does it itself).
 *
 * The part of `apiVersion` before the `/` is the NAMESPACE of a kind. An
 * object's identity is namespace + kind + `metadata.name`; the version is not
 * part of it, so two plugins may use the same kind name in their own
 * namespaces.
 */

/** The namespace of Checkstack's own kinds. */
export const CHECKSTACK_NAMESPACE = "checkstack.dev";

/**
 * The current Checkstack API version. New manifests, generated schemas, docs
 * and AI guidance all write it, on documents and in references.
 */
export const CHECKSTACK_API_VERSION = `${CHECKSTACK_NAMESPACE}/v1`;

/** The namespace older manifests used. */
const DEPRECATED_CHECKSTACK_NAMESPACE = "checkstack.io";

/**
 * DEPRECATED spellings of {@link CHECKSTACK_API_VERSION}. Objects that existed
 * before the rename keep syncing with a warning; a new object written this way
 * is rejected (see `deprecated-spelling.ts`).
 */
export const DEPRECATED_CHECKSTACK_API_VERSIONS: readonly string[] = [
  `${DEPRECATED_CHECKSTACK_NAMESPACE}/v1`,
  `${DEPRECATED_CHECKSTACK_NAMESPACE}/v1alpha1`,
];

/** Whether an authored `apiVersion` is a deprecated spelling. */
export function isDeprecatedApiVersion(apiVersion: string): boolean {
  return DEPRECATED_CHECKSTACK_API_VERSIONS.includes(apiVersion);
}

/**
 * Resolve an authored `apiVersion` to the current one. A deprecated spelling
 * becomes {@link CHECKSTACK_API_VERSION}; anything else is returned unchanged
 * (so an unknown version stays unknown and is reported as such).
 */
export function normalizeApiVersion(apiVersion: string): string {
  return isDeprecatedApiVersion(apiVersion)
    ? CHECKSTACK_API_VERSION
    : apiVersion;
}

/**
 * A JSON Schema `pattern` that matches every `apiVersion` of a namespace, so a
 * mistyped version still gets the checks of the kind it names.
 */
export function apiVersionPatternOf(namespace: string): string {
  const spellings =
    namespace === CHECKSTACK_NAMESPACE
      ? [namespace, DEPRECATED_CHECKSTACK_NAMESPACE]
      : [namespace];
  return `^(${spellings.map((name) => name.replaceAll(".", String.raw`\.`)).join("|")})/`;
}

/** The namespace of an `apiVersion` (`acme.com/v2` is `acme.com`). */
export function namespaceOf(apiVersion: string): string {
  const normalized = normalizeApiVersion(apiVersion);
  const slash = normalized.indexOf("/");
  return slash === -1 ? normalized : normalized.slice(0, slash);
}

/**
 * Whether a namespace belongs to Checkstack: its domains, current and former,
 * and their subdomains, whatever the letter case. A third-party plugin may not
 * register a kind in one.
 */
export function isReservedNamespace(namespace: string): boolean {
  // A trailing dot names the same domain.
  let wanted = namespace.toLowerCase();
  while (wanted.endsWith(".")) wanted = wanted.slice(0, -1);
  return [CHECKSTACK_NAMESPACE, DEPRECATED_CHECKSTACK_NAMESPACE].some(
    (reserved) => wanted === reserved || wanted.endsWith(`.${reserved}`),
  );
}

/**
 * A kind name as it must be written to be unambiguous: `System` for
 * Checkstack's own, `acme.com/System` for any other namespace.
 */
export function qualifiedKindName({
  namespace,
  kind,
}: {
  namespace: string;
  kind: string;
}): string {
  return namespace === CHECKSTACK_NAMESPACE ? kind : `${namespace}/${kind}`;
}

/**
 * The key one object is known by. For Checkstack's kinds it is `<Kind>::<name>`,
 * the form `provenance.resolved_refs` already stores.
 */
export function entityKeyOf({
  namespace,
  kind,
  name,
}: {
  namespace: string;
  kind: string;
  name: string;
}): string {
  return `${qualifiedKindName({ namespace, kind })}::${name}`;
}

/** The namespace and kind of a {@link qualifiedKindName}. */
export function parseQualifiedKindName(qualified: string): {
  namespace: string;
  kind: string;
} {
  const slash = qualified.lastIndexOf("/");
  return slash === -1
    ? { namespace: CHECKSTACK_NAMESPACE, kind: qualified }
    : {
        namespace: qualified.slice(0, slash),
        kind: qualified.slice(slash + 1),
      };
}
