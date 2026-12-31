import {
  collectSecretNames,
  normalizeSecretEnvValue,
  SECRET_NAME_REGEX,
} from "@checkstack/secrets-common";
import type { SecretReferenceCandidate } from "./secret-reference";

/** Key under which consumers declare a least-privilege secret->env mapping. */
const SECRET_ENV_KEY = "secretEnv";

function joinPath(base: string, key: string | number): string {
  if (typeof key === "number") return `${base}[${key}]`;
  return base ? `${base}.${key}` : key;
}

/**
 * Every `${{ secrets.NAME }}` reference in a config value, with the field path
 * it sits at (never the value). Mirrors `collectSecretReferenceNames`: it also
 * counts the tolerated bare names inside a `secretEnv` mapping. Platform
 * internal markers (`__connref__`, `__tlsecret__`, ...) are not templates, so
 * they are never reported.
 */
export function findSecretReferencePaths({
  value,
  basePath = "",
}: {
  value: unknown;
  basePath?: string;
}): Array<{ secretName: string; fieldPath: string }> {
  const found: Array<{ secretName: string; fieldPath: string }> = [];
  const seen = new Set<string>();
  const add = (secretName: string, fieldPath: string): void => {
    const key = `${secretName}\u0000${fieldPath}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ secretName, fieldPath });
  };
  const walk = (node: unknown, path: string, inSecretEnv: boolean): void => {
    if (typeof node === "string") {
      for (const name of collectSecretNames({ value: node })) add(name, path);
      if (inSecretEnv && SECRET_NAME_REGEX.test(node)) {
        for (const name of collectSecretNames({
          value: normalizeSecretEnvValue(node),
        })) {
          add(name, path);
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const [index, item] of node.entries()) {
        walk(item, joinPath(path, index), false);
      }
      return;
    }
    if (node === null || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      // A `secretEnv` record's VALUES may be bare secret names.
      walk(child, joinPath(path, key), inSecretEnv || key === SECRET_ENV_KEY);
    }
  };
  walk(value, basePath, false);
  return found;
}

/**
 * Build reference candidates for a list of objects whose config may carry
 * secret references. One candidate per (secret, object, field). Optionally
 * narrowed to `secretNames`.
 */
export function collectSecretReferenceCandidates({
  objects,
  objectType,
  secretNames,
}: {
  objects: ReadonlyArray<{
    id: string;
    name: string;
    href?: string;
    /** The config value(s) to scan; field paths are relative to this. */
    value: unknown;
  }>;
  objectType: string;
  secretNames?: readonly string[];
}): SecretReferenceCandidate[] {
  const wanted =
    secretNames && secretNames.length > 0 ? new Set(secretNames) : undefined;
  const candidates: SecretReferenceCandidate[] = [];
  for (const object of objects) {
    for (const { secretName, fieldPath } of findSecretReferencePaths({
      value: object.value,
    })) {
      if (wanted && !wanted.has(secretName)) continue;
      candidates.push({
        secretName,
        objectType,
        objectId: object.id,
        objectName: object.name,
        href: object.href,
        fieldPath: fieldPath || undefined,
      });
    }
  }
  return candidates;
}
