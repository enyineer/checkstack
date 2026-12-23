import type { AutomationDefinition } from "@checkstack/automation-common";
import { isDeepEqual } from "@checkstack/ui";

/** An object with a type-specific config: a trigger, an action, an outcome. */
export interface ConfigHolder {
  /** The key that names its type (`action`, `event`, an outcome's `id`). */
  typeKey: "action" | "event" | "id";
  type: string;
  config: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Put the defaults a step's settings form fills in into a definition: into
 * every step of the same type with the same settings, wherever it is nested.
 * Applied to the draft and to the saved copy, opening a step is no change.
 * The same object comes back when nothing is missing. Pure.
 */
export function fillStepDefaults({
  definition,
  step,
  fill,
}: {
  definition: AutomationDefinition;
  step: ConfigHolder;
  fill: (config: Record<string, unknown>) => Record<string, unknown>;
}): AutomationDefinition {
  const visit = <T>(node: T): T => {
    if (Array.isArray(node)) {
      const next = node.map((entry) => visit(entry));
      return next.some((entry, index) => entry !== node[index]) ? (next as T) : node;
    }
    if (!isRecord(node)) return node;
    if (node[step.typeKey] === step.type) {
      const config = isRecord(node.config) ? node.config : {};
      if (isDeepEqual(config, step.config)) {
        const filled = fill(config);
        return filled === config ? node : { ...node, config: filled };
      }
    }
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(node)) {
      // A step's own settings are data, not steps.
      next[key] = key === "config" ? entry : visit(entry);
      changed ||= next[key] !== entry;
    }
    return changed ? (next as T) : node;
  };
  return visit(definition);
}
