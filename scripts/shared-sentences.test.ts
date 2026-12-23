import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { SENTENCE_ADVICE, sentenceHitsIn, type SentenceRule } from "./shared-sentences.logic";

/**
 * Guard: the sentences the app says again and again come from one helper each
 * (`core/common/src/glossary.ts`, `useConfirm`, `NoValue`), so a failed load, a
 * question, an empty required field, a saved change and a missing value read
 * the same on every page. No list of old places: a new hit is a failure.
 *
 * It reads what a person sees in the browser. Emails, notifications, API
 * errors and log lines are not read here.
 */

const ROOT = path.resolve(import.meta.dir, "..");
const GLOBS = ["core/*-frontend/src/**/*.{ts,tsx}", "plugins/*-frontend/src/**/*.{ts,tsx}", "core/ui/src/**/*.{ts,tsx}"];

/** The helpers themselves, and texts that only look like the sentence. */
const ALLOWED: ReadonlyArray<{ file: string; rule: SentenceRule; text: string; why: string }> = [
  { file: "core/ui/src/components/ConfirmProvider.tsx", rule: "confirm-question", text: "Discard changes", why: "confirmDiscard itself" },
  { file: "core/ui/src/components/EditorPage/EditorPage.tsx", rule: "confirm-question", text: "Discard changes", why: "the button of the save bar, which confirmDiscard answers" },
  { file: "core/outbound-proxy-frontend/src/components/MirrorsSection.tsx", rule: "confirm-question", text: "Discard changes", why: "the button of the section's own save bar" },
  { file: "core/ui/src/components/DynamicForm/SchemaForm.tsx", rule: "confirm-question", text: "Discard changes", why: "the button of the save bar, which confirmDiscard answers" },
  { file: "core/ui/src/components/NoValue.tsx", rule: "missing-value", text: "-", why: "NoValue itself" },
  { file: "core/secrets-frontend/src/components/SecretDialogs.tsx", rule: "confirm-question", text: "Delete …?", why: "a dialog that changes while it is open: when the server finds a use, it lists it and offers Delete anyway" },
  { file: "core/satellite-frontend/src/components/CreateSatelliteDialog.tsx", rule: "required-field", text: "flags are required", why: "flags of a docker command, not a field" },
  { file: "core/status-page-frontend/src/pages/StatusPageBuilderPage.tsx", rule: "full-stop", text: "Draft ·", why: "the state of the page, no sentence" },
  { file: "core/healthcheck-frontend/src/components/RunHistoryList.tsx", rule: "missing-value", text: "-", why: "between the two ends of a time range" },
  { file: "core/healthcheck-frontend/src/pages/HealthCheckEditorPage.tsx", rule: "missing-value", text: "-", why: "between a name and its description" },
  { file: "core/ai-frontend/src/components/AssistantConversation.tsx", rule: "missing-value", text: "-", why: "between a tool and its error" },
  { file: "core/notification-frontend/src/pages/DeliveryAttemptsPage.tsx", rule: "missing-value", text: "-", why: "between a time and a duration" },
  { file: "core/pluginmanager-frontend/src/pages/PluginEventsPage.tsx", rule: "missing-value", text: "-", why: "between an action and its phase" },
  { file: "plugins/backstage-frontend/src/pages/BackstageSetupSection.tsx", rule: "missing-value", text: "-", why: "a minus sign before a number" },
];

/** A dash that is a sign: a minus next to a plus, or before a number. */
const SIGN_FILES = new Set([
  "core/ai-frontend/src/components/SideBySideDiff.tsx",
  "core/healthcheck-frontend/src/auto-charts/tile-model.logic.ts",
  "core/ui/src/components/ResultViewer/Panels.tsx",
  "core/ui/src/formatting/metric-unit.ts",
  "core/ui/src/formatting/number.ts",
]);

/** The only page that draws its own confirm dialog: it asks for options too, in the words of actionWording. */
const OWN_DIALOG = new Set(["core/pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx"]);

const files = GLOBS.flatMap((pattern) => [...new Glob(pattern).scanSync(ROOT)])
  .filter((file) => !/\.(?:test|stories)\.tsx?$|\/generated\//.test(file))
  .map((file) => ({ file, source: readFileSync(path.join(ROOT, file), "utf8") }));

describe("shared sentences", () => {
  test("no page writes a sentence a helper writes", () => {
    const offenders = files.flatMap(({ file, source }) =>
      sentenceHitsIn({ file, source })
        .filter(
          ({ rule, text }) =>
            !(rule === "missing-value" && SIGN_FILES.has(file)) &&
            !ALLOWED.some((entry) => entry.file === file && entry.rule === rule && text.includes(entry.text)),
        )
        .map(({ rule, line, text }) => `${file}:${line} "${text}" -> ${SENTENCE_ADVICE[rule]}`),
    );
    expect(offenders).toEqual([]);
  });

  test("only the kit draws a confirm dialog", () => {
    const drawn = files.filter(
      ({ file, source }) => !file.startsWith("core/ui/") && /<ConfirmationModal\b/.test(source) && !OWN_DIALOG.has(file),
    );
    expect(drawn.map(({ file }) => file)).toEqual([]);
    for (const file of OWN_DIALOG)
      expect(files.find((entry) => entry.file === file)?.source).toContain("actionWording(");
  });

  test("every exception still has its text", () => {
    const stale = ALLOWED.filter(({ file, rule, text }) => {
      const source = files.find((entry) => entry.file === file)?.source;
      return !source || !sentenceHitsIn({ file, source }).some((hit) => hit.rule === rule && hit.text.includes(text));
    });
    expect(stale).toEqual([]);
  });
});

describe("sentenceHitsIn", () => {
  const rulesIn = (source: string) => sentenceHitsIn({ file: "a.tsx", source }).map(({ rule }) => rule);

  test("finds a hand-written sentence", () => {
    expect(rulesIn('const a = "Failed to load the teams";')).toEqual(["load-error"]);
    expect(rulesIn("<p>The teams could not be loaded.</p>")).toEqual(["load-error"]);
    expect(rulesIn('const t = "Delete this team?";')).toEqual(["confirm-question"]);
    expect(rulesIn('const m = "Name is required";')).toEqual(["required-field"]);
    expect(rulesIn('m({ toast: { ok: "Team created successfully" } });')).toEqual(["success-toast"]);
    expect(rulesIn("m({ toast: { ok: () => `${name} deleted.` } });")).toEqual(["success-toast"]);
    expect(rulesIn('m({ toast: { ok: "Sent.", fail: "Failed to send" } });')).toEqual(["failure-toast"]);
    expect(rulesIn('const a = value ?? "-";')).toEqual(["missing-value"]);
    expect(rulesIn("<span>n/a</span>")).toEqual(["missing-value"]);
    expect(rulesIn('<PageLayout title="A" subtitle="All your teams" />')).toEqual(["full-stop"]);
    expect(rulesIn("<CardDescription>All your teams</CardDescription>")).toEqual(["full-stop"]);
    expect(rulesIn('const i = { anchor: "a", message: "Choose a team" };')).toEqual(["full-stop"]);
  });

  test("leaves everything else alone", () => {
    expect(rulesIn('m({ toast: { ok: doneText({ thing: "Team", done: "created" }), fail: "Could not create the team" } });')).toEqual([]);
    expect(rulesIn('const parts = id.split("-"); const same = a === "-";')).toEqual([]);
    expect(rulesIn('<PageLayout subtitle="All your teams." /> ')).toEqual([]);
    expect(rulesIn('<DropdownMenuItem description="3 new" />')).toEqual([]);
  });
});
