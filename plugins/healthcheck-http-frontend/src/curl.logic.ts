/**
 * Pasting a `curl` command: detect it, turn it into a step and keep the
 * warnings to show. A thin layer over `parseCurl` (healthcheck-http-common)
 * that gives the step an id unique in the flow. See `curl.logic.test.ts`.
 */
import { parseCurl, type RequestStep } from "@checkstack/healthcheck-http-common";
import { renameStepId, withUniqueId } from "./step-model.logic";

/** A pasted text that starts like a shell `curl` command (a leading `$ ` prompt is fine). */
export function looksLikeCurl({ text }: { text: string }): boolean {
  return /^\s*(?:\$\s+)?curl(?:\s|$)/i.test(text);
}

export type CurlImport =
  | { ok: true; step: RequestStep; warnings: string[] }
  | { ok: false; error: string };

/** Parse a command into a step whose id is unique among `steps`. */
export function importCurl({
  command,
  steps,
}: {
  command: string;
  steps: readonly RequestStep[];
}): CurlImport {
  const result = parseCurl({ command });
  if (!result.ok) return result;
  return {
    ok: true,
    step: withUniqueId({ step: result.step, steps }),
    warnings: result.warnings,
  };
}

/** The default name of a step nobody named yet. */
const DEFAULT_STEP_NAME = "New request";

/**
 * Put an imported request into the step at `index`: method, URL, headers and
 * body are replaced; the extracts, rules, delay and timeout stay. A step still
 * called "New request" takes the imported name and id (`POST /login`,
 * `post_login`), so the card reads well right away.
 */
export function applyCurlToStep({
  steps,
  index,
  imported,
}: {
  steps: readonly RequestStep[];
  index: number;
  imported: RequestStep;
}): RequestStep[] {
  const current = steps[index];
  if (!current) return [...steps];
  const { headers: _headers, body: _body, ...kept } = current;
  const adoptsName = current.name === DEFAULT_STEP_NAME;
  const merged: RequestStep = {
    ...kept,
    method: imported.method,
    url: imported.url,
    ...(imported.headers ? { headers: imported.headers } : {}),
    ...(imported.body === undefined ? {} : { body: imported.body }),
    ...(adoptsName ? { name: imported.name } : {}),
  };
  const next = steps.map((step, position) => (position === index ? merged : step));
  if (!adoptsName) return next;
  const { id } = withUniqueId({
    step: imported,
    steps: steps.filter((_, position) => position !== index),
  });
  return renameStepId({ steps: next, index, id });
}
