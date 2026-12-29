import { z } from "zod";
import {
  redactConfigSecrets,
  visitConfigSecrets,
} from "@checkstack/backend-api";
import { schemaHasSecret } from "@checkstack/common/host";
import {
  collectRegistryConfigFields,
  locateRegistryConfigs,
  type RegistryConfigValidators,
} from "./registry-config-validation";
import { REDACTED } from "./chat/scrub-content";

/**
 * The secrets in a tool call's arguments. A call that sets one ("replace this
 * secret's value", a connection's API token) has to carry it, but nothing that
 * is kept or shown afterwards may: not the chat history, not the confirm card,
 * not the audit row.
 *
 * A field is a secret when the tool's input schema says so (`secret()`), when
 * the schema of the plugin part a `registryConfig` names says so, or - for the
 * free-form bags no schema describes (a health check's `config`, a script's
 * `env`) - when its name does.
 */
const SECRET_FIELD_NAME =
  /(?:pass(?:word|phrase|wd)?|secret|token|credentials?|community|bearer|(?:api|private|access|auth|signing|encryption)[-_]?key)$/i;

/** Shorter values are masked where they stand, but not searched for in texts. */
const MIN_SEARCHABLE_SECRET = 6;

export interface RedactedInput {
  /** The arguments with every secret replaced by a marker. */
  value: unknown;
  /** The values that were replaced, for {@link maskSecretValues}. */
  secrets: string[];
}

export type ToolInputRedactor = (args: {
  schema: z.ZodType<unknown>;
  input: unknown;
}) => Promise<RedactedInput>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether a value only POINTS to a secret (`${{ secrets.NAME }}`, also behind an
 * auth scheme). Any other text next to the reference may be a secret itself.
 */
function isReference(value: string): boolean {
  const rest = value.replaceAll(/\$\{\{\s*secrets\.[\w-]+\s*\}\}/g, "");
  return rest !== value && /^(?:bearer|basic|token)?$/i.test(rest.trim());
}

function withValueAt({
  root,
  path,
  value,
}: {
  root: unknown;
  path: readonly string[];
  value: unknown;
}): unknown {
  const [head, ...rest] = path;
  if (head === undefined) return value;
  if (Array.isArray(root)) {
    return root.map((item: unknown, index) =>
      String(index) === head
        ? withValueAt({ root: item, path: rest, value })
        : item,
    );
  }
  if (!isRecord(root)) return root;
  return { ...root, [head]: withValueAt({ root: root[head], path: rest, value }) };
}

export function createToolInputRedactor({
  validators,
}: {
  /** Looks up the schema of an opaque plugin config by its registry. */
  validators?: RegistryConfigValidators;
} = {}): ToolInputRedactor {
  return async ({ schema, input }) => {
    const secrets = new Set<string>();
    const mask = (value: string): string => {
      if (value === "" || value === REDACTED || isReference(value)) return value;
      secrets.add(value);
      return REDACTED;
    };

    const bySchema = async (
      partSchema: z.ZodTypeAny,
      data: unknown,
    ): Promise<unknown> => {
      if (!schemaHasSecret(partSchema) || !isRecord(data)) return data;
      const masked = await visitConfigSecrets({
        schema: partSchema,
        data,
        visit: async ({ value }) => mask(value),
      });
      // What is left where a secret belongs is not a string, so it cannot be
      // masked in place: it is dropped.
      return redactConfigSecrets({
        schema: partSchema,
        data: isRecord(masked) ? masked : {},
        keep: () => true,
      });
    };

    const byName = (value: unknown, seen: WeakSet<object>): unknown => {
      if (typeof value !== "object" || value === null || value instanceof Date) {
        return value;
      }
      if (seen.has(value)) return REDACTED;
      seen.add(value);
      if (Array.isArray(value)) return value.map((item) => byName(item, seen));
      return Object.fromEntries(
        Object.entries(value).map(([key, child]: [string, unknown]) => [
          key,
          typeof child === "string" && SECRET_FIELD_NAME.test(key)
            ? mask(child)
            : byName(child, seen),
        ]),
      );
    };

    let value = await bySchema(schema, input);
    const configs = await locateRegistryConfigs({
      fields: collectRegistryConfigFields({ schema }),
      input,
      validators,
    });
    for (const config of configs) {
      if (config.schema === undefined) continue;
      value = withValueAt({
        root: value,
        path: config.path,
        value: await bySchema(config.schema, config.value),
      });
    }
    return { value: byName(value, new WeakSet()), secrets: [...secrets] };
  };
}

/**
 * A turn's model messages with the arguments of every tool call masked, and the
 * masked values removed from whatever else the turn says. `messages` are the AI
 * SDK's response messages; anything of another shape passes through.
 */
export async function redactToolCallInputs({
  messages,
  schemaOf,
  redactInput,
}: {
  messages: ReadonlyArray<Record<string, unknown>>;
  schemaOf: (toolName: string) => z.ZodType<unknown> | undefined;
  redactInput: ToolInputRedactor;
}): Promise<{ messages: Array<Record<string, unknown>>; secrets: string[] }> {
  const secrets = new Set<string>();
  const redactPart = async (part: unknown): Promise<unknown> => {
    if (!isRecord(part) || part.type !== "tool-call") return part;
    const redacted = await redactInput({
      // A call to an unknown tool still gets its fields checked by name.
      schema: schemaOf(String(part.toolName)) ?? z.unknown(),
      input: part.input,
    });
    for (const secret of redacted.secrets) secrets.add(secret);
    return { ...part, input: redacted.value };
  };
  const redacted: Array<Record<string, unknown>> = [];
  for (const message of messages) {
    redacted.push(
      Array.isArray(message.content)
        ? {
            ...message,
            content: await Promise.all(
              message.content.map((part) => redactPart(part)),
            ),
          }
        : message,
    );
  }
  const found = [...secrets];
  return {
    messages: maskSecretValues({ value: redacted, secrets: found }),
    secrets: found,
  };
}

/**
 * Replace the given secret values wherever a text repeats them: a rendered
 * preview, a YAML copy of the draft, the model quoting what it sent.
 */
export function maskSecretValues<T>({
  value,
  secrets,
}: {
  value: T;
  secrets: readonly string[];
}): T {
  const searchable = secrets
    .filter((secret) => secret.length >= MIN_SEARCHABLE_SECRET)
    // A secret that contains another one is replaced first, whole.
    .toSorted((a, b) => b.length - a.length);
  if (searchable.length === 0) return value;
  const visit = (current: unknown): unknown => {
    if (typeof current === "string") {
      let text = current;
      for (const secret of searchable) text = text.replaceAll(secret, REDACTED);
      return text;
    }
    if (Array.isArray(current)) return current.map((item) => visit(item));
    if (!isRecord(current) || current instanceof Date) return current;
    return Object.fromEntries(
      Object.entries(current).map(([key, child]) => [key, visit(child)]),
    );
  };
  return visit(value) as T;
}
