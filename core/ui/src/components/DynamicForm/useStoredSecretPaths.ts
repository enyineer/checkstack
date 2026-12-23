import React from "react";
import type { JsonSchema } from "./types";
import { pathsNeedBaseline, storedPathsNow } from "./storedSecrets.logic";

const NONE: readonly string[] = [];

/** Whether every list a stored path goes through is present in the value. */
function holdsPaths(
  value: Record<string, unknown>,
  stored: readonly string[],
): boolean {
  return stored.every((path) => {
    let current: unknown = value;
    for (const segment of path.split(".")) {
      if (/^\d+$/.test(segment)) {
        if (!Array.isArray(current) || Number(segment) >= current.length) {
          return false;
        }
        current = current[Number(segment)];
      } else {
        current =
          typeof current === "object" && current !== null
            ? (current as Record<string, unknown>)[segment]
            : undefined;
      }
    }
    return true;
  });
}

/**
 * The stored secrets of an edited form, by their CURRENT path (see
 * `storedPathsNow`). `stored` describes the value the form was loaded with, so
 * that value is remembered when the list arrives.
 */
export function useStoredSecretPaths({
  schema,
  value,
  stored,
}: {
  schema: JsonSchema | undefined;
  value: Record<string, unknown>;
  stored: readonly string[] | undefined;
}): readonly string[] {
  const list = stored ?? NONE;
  const listKey = list.join("\n");
  const loaded = React.useRef<
    { listKey: string; value: Record<string, unknown> } | undefined
  >(undefined);
  if (loaded.current?.listKey !== listKey && holdsPaths(value, list)) {
    loaded.current = { listKey, value };
  }
  return React.useMemo(() => {
    if (list.length === 0 || !schema) return NONE;
    if (loaded.current?.listKey !== listKey) {
      // The value is not loaded yet: list items cannot be told apart.
      return list.filter((path) => !pathsNeedBaseline([path]));
    }
    return storedPathsNow({
      schema,
      loaded: loaded.current.value,
      value,
      stored: list,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `listKey` is the content of `list`
  }, [schema, value, listKey]);
}
