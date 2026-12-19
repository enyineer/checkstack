/**
 * Pure helpers of the automation config-enum guard
 * (`automation-config-enums.test.ts`).
 */

interface JsonNode {
  type?: string | string[];
  enum?: unknown[];
  properties?: Record<string, JsonNode>;
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
}

function hasFunction(value: object, key: string): boolean {
  return typeof (value as Record<string, unknown>)[key] === "function";
}

function hasVersionedConfig(value: object): boolean {
  const config = (value as { config?: unknown }).config;
  return typeof config === "object" && config !== null && "schema" in config;
}

/** A captured registration that is an automation action (`defineAction`). */
export function isActionDefinition(value: unknown): value is object {
  return (
    typeof value === "object" &&
    value !== null &&
    hasFunction(value, "execute") &&
    hasVersionedConfig(value) &&
    typeof (value as { label?: unknown }).label === "string"
  );
}

/** A captured registration that is an automation trigger (`defineTrigger`). */
export function isTriggerDefinition(value: unknown): value is object {
  return (
    typeof value === "object" &&
    value !== null &&
    "payloadSchema" in value &&
    (hasFunction(value, "setup") || "hook" in value) &&
    typeof (value as { label?: unknown }).label === "string"
  );
}

/** The top-level keys of a config JSON Schema whose value is a string enum. */
export function enumFieldsOf({ jsonSchema }: { jsonSchema: unknown }): string[] {
  const root = jsonSchema as JsonNode | undefined;
  const keys: string[] = [];
  for (const [key, raw] of Object.entries(root?.properties ?? {})) {
    const variants = raw.anyOf ?? raw.oneOf ?? [raw];
    const values = variants.flatMap((variant) => variant.enum ?? []);
    if (values.length >= 2 && values.every((value) => typeof value === "string")) {
      keys.push(key);
    }
  }
  return keys;
}
