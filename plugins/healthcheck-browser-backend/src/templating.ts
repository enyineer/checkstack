import { renderTemplatePreview } from "@checkstack/template-engine";
import type { CollectorRunContext } from "@checkstack/healthcheck-backend-api";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";

/**
 * Environment templating of step strings: `{{ environment.baseUrl }}/login`
 * renders per environment, exactly as the platform renders `x-templatable`
 * fields. A step list is a union the generic config renderer does not walk,
 * so the collector renders it here.
 *
 * `${{ env.NAME }}` and `${{ steps.id.var }}` are a DIFFERENT syntax with
 * a different lifecycle (they resolve at run time, inside the sandbox), and the
 * template engine would mangle them, so they are cut out before rendering and
 * put back untouched.
 */

const REFERENCE = /\$\{\{[^}]*\}\}/g;

/** Step keys that are never rendered: identity, display name and script code. */
const SKIPPED_KEYS = new Set(["id", "type", "name", "code"]);

/** The context the platform renders `x-templatable` fields against. */
export function templateContextOf({
  runContext,
}: {
  runContext: CollectorRunContext | undefined;
}) {
  return {
    environment: runContext?.environment?.fields ?? {},
    check: runContext?.check ?? { id: "", name: "", intervalSeconds: 60 },
    system: runContext?.system ?? { id: "", name: "", metadata: {} },
  };
}

type TemplateContext = ReturnType<typeof templateContextOf>;

/** Render the `{{ ... }}` templates of one string, leaving `${{ ... }}` alone. */
export function renderEnvironmentTemplates({
  text,
  context,
}: {
  text: string;
  context: TemplateContext;
}): string {
  if (!text.includes("{{")) return text;
  const references: string[] = [];
  const guarded = text.replaceAll(REFERENCE, (reference) => {
    references.push(reference);
    return `\uE000${references.length - 1}\uE000`;
  });
  const rendered = renderTemplatePreview({ value: guarded, context });
  return rendered.replaceAll(
    /\uE000(\d+)\uE000/g,
    (_whole, index: string) => references[Number(index)] ?? "",
  );
}

/** Render every string of every step (except identity and script code). */
export function renderStepTemplates({
  steps,
  runContext,
}: {
  steps: readonly BrowserStep[];
  runContext: CollectorRunContext | undefined;
}): BrowserStep[] {
  const context = templateContextOf({ runContext });
  const walk = ({ value, top }: { value: unknown; top: boolean }): unknown => {
    if (typeof value === "string") return renderEnvironmentTemplates({ text: value, context });
    if (Array.isArray(value)) return value.map((item) => walk({ value: item, top: false }));
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          top && SKIPPED_KEYS.has(key) ? item : walk({ value: item, top: false }),
        ]),
      );
    }
    return value;
  };
  return steps.map((step) => walk({ value: step, top: true }) as BrowserStep);
}
