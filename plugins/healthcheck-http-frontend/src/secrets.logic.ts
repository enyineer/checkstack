/**
 * The secrets of a flow. The user picks a stored secret; the editor writes the
 * `${{ env.NAME }}` reference and keeps the flow's `secretEnv` mapping
 * (`{ NAME: "${{ secrets.stored_name }}" }`) in step, so nobody edits the
 * mapping by hand. Pure; see `secrets.logic.test.ts`.
 */
import {
  findReferences,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";

/** The flow's secret mapping as stored. */
export type SecretEnv = Readonly<Record<string, string>>;

/** Longest env name a `${{ env.NAME }}` reference accepts. */
const MAX_ENV_NAME = 64;

const SECRET_TEMPLATE = /^\s*\$\{\{\s*secrets\.([A-Za-z][A-Za-z0-9_-]*)\s*\}\}\s*$/;

/** The stored secret a mapping value points at (a template or a bare name). */
export function secretNameOf({ value }: { value: string }): string | undefined {
  const template = SECRET_TEMPLATE.exec(value);
  if (template) return template[1];
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(value.trim()) ? value.trim() : undefined;
}

/** `${{ secrets.NAME }}`, the stored form of a mapping value. */
export function secretTemplate({ secretName }: { secretName: string }): string {
  return `\${{ secrets.${secretName} }}`;
}

/** The env name a secret gets by default: `api_password` becomes `API_PASSWORD`. */
export function envNameForSecret({ secretName }: { secretName: string }): string {
  const upper = secretName.toUpperCase().replaceAll(/[^A-Z0-9_]/g, "_");
  const named = /^[A-Z_]/.test(upper) ? upper : `S_${upper}`;
  return named.slice(0, MAX_ENV_NAME);
}

/** `${{ env.NAME }}`, what a step field holds. */
export function envReference({ envName }: { envName: string }): string {
  return `\${{ env.${envName} }}`;
}

/**
 * The env name for a stored secret: the one it is already mapped to, or a new
 * one (`API_PASSWORD`, then `API_PASSWORD_2` when another secret has it).
 * Returns the mapping with the secret in it.
 */
export function mapSecret({
  secretEnv,
  secretName,
}: {
  secretEnv: SecretEnv | undefined;
  secretName: string;
}): { secretEnv: Record<string, string>; envName: string } {
  const current = { ...secretEnv };
  for (const [envName, value] of Object.entries(current)) {
    if (secretNameOf({ value }) === secretName) return { secretEnv: current, envName };
  }
  const base = envNameForSecret({ secretName });
  let envName = base;
  for (let n = 2; envName in current; n += 1) {
    const suffix = `_${n}`;
    envName = `${base.slice(0, MAX_ENV_NAME - suffix.length)}${suffix}`;
  }
  return {
    secretEnv: { ...current, [envName]: secretTemplate({ secretName }) },
    envName,
  };
}

/** Every text field of a step a `${{ env.NAME }}` reference may sit in. */
function stepTexts({ step }: { step: RequestStep }): string[] {
  return [
    step.url,
    ...(step.headers ?? []).map((header) => header.value),
    ...(step.body === undefined ? [] : [step.body]),
  ];
}

/** The env names the steps reference. */
export function referencedEnvNames({
  steps,
}: {
  steps: readonly RequestStep[];
}): Set<string> {
  const names = new Set<string>();
  for (const step of steps) {
    for (const text of stepTexts({ step })) {
      for (const reference of findReferences({ text })) {
        if (reference.kind === "env") names.add(reference.name);
      }
    }
  }
  return names;
}

/**
 * The mapping after an edit: a name the steps referenced before and no longer
 * reference is removed, so the flow never keeps access to a secret it does not
 * use. A name that was never referenced (set through the API) stays.
 */
export function pruneSecretEnv({
  before,
  after,
  secretEnv,
}: {
  before: readonly RequestStep[];
  after: readonly RequestStep[];
  secretEnv: SecretEnv | undefined;
}): Record<string, string> | undefined {
  if (!secretEnv) return undefined;
  const used = referencedEnvNames({ steps: after });
  const wasUsed = referencedEnvNames({ steps: before });
  const kept = Object.fromEntries(
    Object.entries(secretEnv).filter(
      ([envName]) => used.has(envName) || !wasUsed.has(envName),
    ),
  );
  return Object.keys(kept).length === 0 ? undefined : kept;
}

/** The mapping rows the Advanced disclosure shows (read only). */
export function describeSecretEnv({
  secretEnv,
  steps,
}: {
  secretEnv: SecretEnv | undefined;
  steps: readonly RequestStep[];
}): Array<{ envName: string; secretName: string | undefined; used: boolean }> {
  const used = referencedEnvNames({ steps });
  return Object.entries(secretEnv ?? {}).map(([envName, value]) => ({
    envName,
    secretName: secretNameOf({ value }),
    used: used.has(envName),
  }));
}

/**
 * Text with `insert` spliced in at the caret (or replacing the selection).
 * Without a caret (a single-line input that hides it), the text is appended.
 */
export function insertAtCaret({
  text,
  insert,
  selectionStart,
  selectionEnd,
}: {
  text: string;
  insert: string;
  selectionStart?: number;
  selectionEnd?: number;
}): { text: string; caret: number } {
  if (selectionStart === undefined) {
    return { text: `${text}${insert}`, caret: text.length + insert.length };
  }
  const end = selectionEnd ?? selectionStart;
  return {
    text: `${text.slice(0, selectionStart)}${insert}${text.slice(end)}`,
    caret: selectionStart + insert.length,
  };
}
