import { MASK } from "./constants";

/**
 * `${{ env.NAME }}` and `${{ steps.<id>.<variable> }}` substitution.
 *
 * Both syntaxes are resolved here, at run time, inside the sandbox. A secret
 * reference to a secret the run was not given is a config error (never an
 * empty string), so a typo cannot silently type nothing into a password field.
 * A step reference to a variable that is not set resolves to an empty string,
 * the same as an extract that found no text.
 */

const SECRET_REF = /\$\{\{\s*env\.([A-Za-z_]\w{0,63})\s*\}\}/g;
const STEP_REF = /\$\{\{\s*steps\.([a-z][a-z0-9_]*)\.([A-Za-z0-9_]+)\s*\}\}/g;

/** A secret the run needs but was not given. */
export class MissingSecretError extends Error {
  constructor(readonly secretName: string) {
    super(
      `The step uses \${{ env.${secretName} }}, but it is not in the check's secret environment (secretEnv).`,
    );
    this.name = "MissingSecretError";
  }
}

export interface InterpolationScope {
  /** Secret NAME to value. */
  secrets: Readonly<Record<string, string>>;
  /** Step id to variable name to value. */
  variables: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** The secret names a text references. */
export function secretNamesIn({ text }: { text: string }): string[] {
  return [...text.matchAll(SECRET_REF)].map((match) => match[1]!);
}

/** Whether a text contains a secret reference. */
export function referencesSecret({ text }: { text: string }): boolean {
  return secretNamesIn({ text }).length > 0;
}

/** Resolve every reference in `text`. */
export function interpolate({
  text,
  scope,
}: {
  text: string;
  scope: InterpolationScope;
}): string {
  const withSecrets = text.replaceAll(SECRET_REF, (_whole, name: string) => {
    const value = scope.secrets[name];
    if (value === undefined) throw new MissingSecretError(name);
    return value;
  });
  return withSecrets.replaceAll(
    STEP_REF,
    (_whole, id: string, variable: string) => scope.variables[id]?.[variable] ?? "",
  );
}

/** Keys of a step that are never interpolated (identity and display text). */
const SKIPPED_STEP_KEYS = new Set(["id", "type", "name", "code"]);

/**
 * A copy of a step with every string value interpolated, except its identity
 * (`id`, `type`, display `name`) and a script's `code` (a script reads
 * variables and secrets through its own arguments instead, so a value can
 * never be spliced into code).
 */
export function interpolateStep<T extends object>({
  step,
  scope,
}: {
  step: T;
  scope: InterpolationScope;
}): T {
  const walk = ({ value, top }: { value: unknown; top: boolean }): unknown => {
    if (typeof value === "string") return interpolate({ text: value, scope });
    if (Array.isArray(value)) return value.map((item) => walk({ value: item, top: false }));
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          top && SKIPPED_STEP_KEYS.has(key) ? item : walk({ value: item, top: false }),
        ]),
      );
    }
    return value;
  };
  // A step is a plain data object; the walk preserves its shape key for key.
  return walk({ value: step, top: true }) as T;
}

/** Replace every occurrence of every secret value in `text`. */
export function maskSecretValues({
  text,
  values,
}: {
  text: string;
  values: readonly string[];
}): string {
  let masked = text;
  // Longest first, so a secret that contains another is fully replaced.
  for (const value of values.toSorted((a, b) => b.length - a.length)) {
    if (value.length === 0) continue;
    masked = masked.split(value).join(MASK);
  }
  return masked;
}
