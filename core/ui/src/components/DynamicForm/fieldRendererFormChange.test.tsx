import "@checkstack/test-dom-setup";
import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { z } from "zod";
import { defineFieldKind, defineForm, field, testPluginMetadata } from "@checkstack/common";
import {
  FieldRendererSlot,
  createFrontendPlugin,
  createSlotExtension,
  defineFieldRenderer,
  type FieldRendererProps,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { DynamicForm } from "./DynamicForm";
import { FormHostProvider } from "./FormHost";
import { loadAjv } from "./ajv-loader";
import type { JsonSchema } from "./types";

afterEach(cleanup);
beforeAll(async () => {
  await loadAjv();
});

const patchKind = defineFieldKind({ plugin: { pluginId: "test" }, id: "patch", valueSchema: z.array(z.string()), fallback: "json" });

/** A renderer that changes its own field and a sibling at once, and shows what it was handed. */
const PatchField: React.FC<FieldRendererProps<string[]>> = ({
  value,
  onFormChange,
  onChange,
  secretNames,
  formValues,
  reportIssues,
  completionProvider,
}) => {
  // A renderer that finds a problem the schema cannot: a list longer than one entry is refused.
  const issues = React.useMemo(
    () => ((value?.length ?? 0) > 1 ? [{ path: [1], message: "Only one entry" }] : []),
    [value],
  );
  React.useEffect(() => reportIssues?.(issues), [reportIssues, issues]);
  React.useEffect(() => () => reportIssues?.([]), [reportIssues]);
  return (
  <div>
    <span data-testid="completion">
      {completionProvider?.({ value: "{{ e", cursor: 4 })?.items.map((item) => item.label).join(",") ?? "none"}
    </span>
    <button
      type="button"
      onClick={() => {
        const next = [...(value ?? []), "b"];
        if (onFormChange) onFormChange({ patch: { list: next, mirror: `${next.length}` } });
        else onChange(next);
      }}
    >
      add
    </button>
    <span data-testid="secrets">{secretNames.join(",")}</span>
    <span data-testid="mirror">{String(formValues.mirror)}</span>
  </div>
  );
};

hostPluginRegistry.register(
  createFrontendPlugin({
    metadata: testPluginMetadata({ pluginId: "test-patch" }),
    extensions: [
      createSlotExtension(FieldRendererSlot, {
        id: "field-renderer.test-patch",
        ...defineFieldRenderer({ kind: patchKind, component: PatchField }),
      }),
    ],
  }),
);

const schema = defineForm(
  z.object({
    list: field.custom(patchKind, { label: "List" }),
    mirror: z.string().optional().describe("Mirror"),
  }),
).toJsonSchema() as JsonSchema;

const Harness: React.FC<{
  onValue: (value: Record<string, unknown>) => void;
  onValid?: (valid: boolean) => void;
}> = ({ onValue, onValid }) => {
  const [value, setValue] = React.useState<Record<string, unknown>>({ list: ["a"] });
  return (
    <FormHostProvider value={{ secretNames: ["one", "two"] }}>
      <DynamicForm
        onDefaultsFilled={() => {}}
        schema={schema}
        value={value}
        onValidChange={onValid}
        templateCompletionProvider={({ value: text }) => ({
          replaceStart: 0,
          replaceEnd: text.length,
          items: [{ label: "environment.baseUrl", insertText: "environment.baseUrl }}" }],
        })}
        onValueChange={(next) => {
          setValue(next);
          onValue(next);
        }}
      />
    </FormHostProvider>
  );
};

describe("a contributed field renderer and its siblings", () => {
  it("onFormChange replaces the field and a sibling in ONE update", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { getByText } = render(<Harness onValue={(value) => seen.push(value)} />);
    await act(async () => fireEvent.click(getByText("add")));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ list: ["a", "b"], mirror: "2" });
  });

  it("hands the renderer the stored secret names the host knows", () => {
    const { getByTestId } = render(<Harness onValue={() => {}} />);
    expect(getByTestId("secrets").textContent).toBe("one,two");
  });

  it("passes the host's template completion to the renderer", () => {
    const { getByTestId } = render(<Harness onValue={() => {}} />);
    expect(getByTestId("completion").textContent).toBe("environment.baseUrl");
  });

  it("a problem the renderer reports makes the form invalid until it is gone", async () => {
    const valid: boolean[] = [];
    const { getByText } = render(<Harness onValue={() => {}} onValid={(v) => valid.push(v)} />);
    expect(valid.at(-1)).toBe(true);
    await act(async () => fireEvent.click(getByText("add")));
    expect(valid.at(-1)).toBe(false);
  });
});
