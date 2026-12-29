import { z } from "zod";
import { whenInput } from "@checkstack/common";
import { collectSecretReferenceNames } from "@checkstack/secrets-common";

/**
 * Whether a test run of a draft needs a person's yes in every chat mode. A test
 * goes to whatever address the draft names, so one that carries a stored secret
 * can hand it out, and one with a script runs code. A plain probe does neither.
 *
 * A script is recognized by its shape (a `script` field, or a browser step of
 * type `script`), so no list of collectors has to be kept here.
 */
export const testNowNeedsConfirmation = whenInput({
  schema: z.object({
    config: z.record(z.string(), z.unknown()),
    collectors: z
      .array(z.object({ config: z.record(z.string(), z.unknown()) }))
      .optional(),
  }),
  is: ({ config, collectors = [] }) => {
    const configs = [config, ...collectors.map((collector) => collector.config)];
    return (
      collectSecretReferenceNames({ value: configs }).length > 0 ||
      configs.some((entry) => hasScript(entry))
    );
  },
});

function hasScript(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => hasScript(item));
  if (typeof value !== "object" || value === null) return false;
  return (
    ("script" in value && typeof value.script === "string" && value.script.trim() !== "") ||
    ("type" in value && value.type === "script") ||
    Object.values(value).some((child) => hasScript(child))
  );
}
