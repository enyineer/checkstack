import "@checkstack/test-dom-setup";
import { beforeAll, describe, expect, mock, test } from "bun:test";
import { join } from "node:path";
import React, { type ReactElement } from "react";
import { act, render } from "@testing-library/react";
import type { z } from "zod";
import { toJsonSchema } from "@checkstack/common";
import { DynamicForm } from "./DynamicForm";
import type { JsonSchema, JsonSchemaProperty } from "./types";

/**
 * Every form a plugin registers behaves like an editor should:
 *
 * - Opening a saved record that lacks its optional keys changes nothing. The
 *   form never calls `onChange` by itself, and a draft that starts equal to
 *   the saved copy stays equal, so nobody is asked to save what they only read.
 * - After a save attempt every empty required field says what it needs, once,
 *   and the form reports that problem with the id of a control that exists.
 */
// Monaco needs a real browser; what the form shows around it does not.
void mock.module("../CodeEditor/TypefoxEditor", () => ({ TypefoxEditor: () => null, default: () => null }));

const CONFIG_KEYS = ["config", "configSchema", "userConfig", "layoutConfig"] as const;

type Config = Record<string, unknown>;

function configSchemaOf(value: unknown): z.ZodType | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if ("_zod" in value) return value as z.ZodType;
  return "schema" in value ? configSchemaOf(value.schema) : undefined;
}

/** The smallest value a node accepts: only what is required. */
function smallest(node: JsonSchemaProperty): unknown {
  if (node.const !== undefined) return node.const;
  if (node.default !== undefined) return node.default;
  if (node.enum?.length) return node.enum[0];
  const variant = node.oneOf?.[0] ?? node.anyOf?.[0];
  if (variant) return smallest(variant);
  switch (node.type) {
    case "object": {
      return Object.fromEntries(
        (node.required ?? []).map((key) => [key, smallest(node.properties?.[key] ?? {})]),
      );
    }
    case "array": {
      return Array.from({ length: node.minItems ?? 0 }, () => smallest(node.items ?? {}));
    }
    case "number":
    case "integer": {
      return Math.max(node.minimum ?? 1, 1);
    }
    case "boolean": {
      return false;
    }
    default: {
      return "x".repeat(Math.max(node.minLength ?? 1, 1));
    }
  }
}

interface RegisteredForm {
  owner: string;
  schema: JsonSchema;
}

const forms: RegisteredForm[] = [];
let mount: (props: { form: RegisteredForm; saved: Config; reveal: boolean }) => {
  changes: number;
  draft: Config;
  baseline: Config;
  problems: { path: string; message: string; fieldId?: string }[];
  container: HTMLElement;
  unmount: () => void;
};

/** The recorder lives above this package, so it is loaded by path, not as a dependency. */
interface Recorder {
  captureRegistrations: (input: { root: string; afterPluginsReady: boolean }) => Promise<{
    definitions: { pluginId: string; id: string; definition: unknown }[];
  }>;
}
const ROOT = join(import.meta.dir, "../../../../..");

beforeAll(async () => {
  const { captureRegistrations } = (await import(
    join(ROOT, "core/scripts/src/doctor/capture-registrations.ts")
  )) as Recorder;
  const captured = await captureRegistrations({ root: ROOT, afterPluginsReady: true });
  for (const { pluginId, id, definition } of captured.definitions) {
    if (typeof definition !== "object" || definition === null) continue;
    for (const key of CONFIG_KEYS) {
      const schema = configSchemaOf((definition as Config)[key]);
      if (!schema) continue;
      const json = toJsonSchema(schema, { io: "input" }) as unknown as JsonSchema;
      if (!json.properties || Object.keys(json.properties).length === 0) continue;
      forms.push({ owner: `${pluginId}.${id}:${key}`, schema: json });
    }
  }

  mount = ({ form, saved, reveal }) => {
    const state = { changes: 0, draft: saved, baseline: saved, problems: [] as { path: string; message: string; fieldId?: string }[] };
    function Editor(): ReactElement {
      const [draft, setDraft] = React.useState(saved);
      const [baseline, setBaseline] = React.useState(saved);
      state.draft = draft;
      state.baseline = baseline;
      return React.createElement(DynamicForm, {
        schema: form.schema,
        value: draft,
        revealAllErrors: reveal,
        idPrefix: "f",
        onValueChange: (next: Config) => {
          state.changes++;
          setDraft(next);
        },
        onDefaultsFilled: (fill: (value: Config) => Config) => {
          setDraft(fill);
          setBaseline(fill);
        },
        onProblemsChange: (problems) => {
          state.problems = [...problems];
        },
      });
    }
    let view: ReturnType<typeof render> | undefined;
    act(() => {
      view = render(React.createElement(Editor));
    });
    if (!view) throw new Error("not rendered");
    return Object.assign(state, { container: view.container as HTMLElement, unmount: view.unmount });
  };
}, 180_000);

describe("every registered form", () => {
  test("is found", () => {
    expect(forms.length).toBeGreaterThan(40);
  });

  test("opens a saved record without changing it", () => {
    const wrong: string[] = [];
    for (const form of forms) {
      const saved = smallest(form.schema as JsonSchemaProperty) as Config;
      const before = structuredClone(saved);
      const view = mount({ form, saved, reveal: false });
      if (view.changes > 0) wrong.push(`${form.owner}: onChange ran ${view.changes} times on open`);
      if (!Bun.deepEquals(view.draft, view.baseline)) wrong.push(`${form.owner}: shows as changed`);
      if (!Bun.deepEquals(saved, before)) wrong.push(`${form.owner}: wrote into the saved record`);
      view.unmount();
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  test("says once what each empty required field needs", () => {
    const wrong: string[] = [];
    let required = 0;
    for (const form of forms) {
      const quiet = mount({ form, saved: {}, reveal: false });
      const loud = quiet.container.querySelectorAll('[aria-invalid="true"]').length;
      if (loud > 0) wrong.push(`${form.owner}: ${loud} fields are red before a save attempt`);
      quiet.unmount();

      const view = mount({ form, saved: {}, reveal: true });
      const shown = [...view.container.querySelectorAll('[role="alert"]')].map((node) => node.textContent ?? "");
      const byMessage = Map.groupBy(view.problems, ({ message }) => message);
      for (const [message, problems] of byMessage) {
        required += problems.length;
        const count = shown.filter((text) => text.includes(message)).length;
        if (count !== problems.length) {
          wrong.push(`${form.owner}: "${message}" (${problems.map(({ path }) => path).join(", ")}) shows ${count} times, not ${problems.length}`);
        }
      }
      for (const { path, fieldId } of view.problems) {
        const target = fieldId === undefined ? null : view.container.ownerDocument.getElementById(fieldId);
        if (!target) wrong.push(`${form.owner}: nothing to jump to for ${path}`);
      }
      for (const key of form.schema.required ?? []) {
        const node = form.schema.properties?.[key];
        const starts = node?.default !== undefined || node?.const !== undefined;
        if (!node || starts || node["x-hidden"] || node["x-hidden-when"]) continue;
        if (!["string", "number", "integer"].includes(String(node.type))) continue;
        if (!view.problems.some(({ path }) => path === key)) wrong.push(`${form.owner}: ${key} is empty and reports nothing`);
      }
      view.unmount();
    }
    expect(required).toBeGreaterThan(40);
    expect(wrong).toEqual([]);
  }, 120_000);
});
