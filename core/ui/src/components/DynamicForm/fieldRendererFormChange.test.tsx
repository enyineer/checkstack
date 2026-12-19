import "@checkstack/test-dom-setup";
import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { z } from "zod";
import { defineFieldKind, defineForm, field } from "@checkstack/common";
import {
  FieldRendererSlot,
  createFrontendPlugin,
  createSlotExtension,
  defineFieldRenderer,
  pluginRegistry,
  type FieldRendererProps,
} from "@checkstack/frontend-api";
import { DynamicForm } from "./DynamicForm";
import { FormHostProvider } from "./FormHost";
import { loadAjv } from "./ajv-loader";
import type { JsonSchema } from "./types";

afterEach(cleanup);
beforeAll(async () => {
  await loadAjv();
});

const patchKind = defineFieldKind({ id: "test.patch", valueSchema: z.array(z.string()), fallback: "json" });

/** A renderer that changes its own field and a sibling at once, and shows what it was handed. */
const PatchField: React.FC<FieldRendererProps<string[]>> = ({
  value,
  onFormChange,
  onChange,
  secretNames,
  formValues,
}) => (
  <div>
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

pluginRegistry.register(
  createFrontendPlugin({
    metadata: { pluginId: "test-patch" },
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

const Harness: React.FC<{ onValue: (value: Record<string, unknown>) => void }> = ({ onValue }) => {
  const [value, setValue] = React.useState<Record<string, unknown>>({ list: ["a"] });
  return (
    <FormHostProvider value={{ secretNames: ["one", "two"] }}>
      <DynamicForm
        schema={schema}
        value={value}
        onChange={(next) => {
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
});
