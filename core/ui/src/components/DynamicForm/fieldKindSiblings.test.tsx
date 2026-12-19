import "@checkstack/test-dom-setup";
import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import React from "react";
import { z } from "zod";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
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
import { loadAjv } from "./ajv-loader";
import type { JsonSchema } from "./types";

afterEach(cleanup);
beforeAll(async () => {
  await loadAjv();
});

const bindKind = defineFieldKind({
  id: "test.bind-steps",
  valueSchema: z.array(z.string()),
  fallback: "json",
});

/** A renderer that edits its own value AND the sibling `env` in one update. */
const BindField: React.FC<FieldRendererProps<string[]>> = ({ value, formValues, onFormValuesChange }) => (
  <div>
    <output data-testid="env">{JSON.stringify(formValues.env ?? null)}</output>
    <button
      type="button"
      onClick={() => onFormValuesChange?.({ steps: [...(value ?? []), "added"], env: { NAME: "x" } })}
    >
      Bind
    </button>
  </div>
);

pluginRegistry.register(
  createFrontendPlugin({
    metadata: { pluginId: "test-bind" },
    extensions: [
      createSlotExtension(FieldRendererSlot, {
        id: "field-renderer.test-bind",
        ...defineFieldRenderer({ kind: bindKind, component: BindField }),
      }),
    ],
  }),
);

// `env` is a sibling the form value carries (the real one is an optional
// mapping field in the same config object); it needs no field of its own here.
const schema = defineForm(
  z.object({ steps: field.custom(bindKind, { label: "Steps" }) }),
).toJsonSchema() as JsonSchema;

describe("a contributed renderer writing a sibling field", () => {
  it("changes its own value and the sibling in ONE update", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const Harness: React.FC = () => {
      const [value, setValue] = React.useState<Record<string, unknown>>({ steps: ["a"] });
      return (
        <DynamicForm
          schema={schema}
          value={value}
          onChange={(next) => {
            seen.push(next);
            setValue(next);
          }}
        />
      );
    };
    const { getByText, getByTestId } = render(<Harness />);
    await act(async () => {
      fireEvent.click(getByText("Bind"));
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ steps: ["a", "added"], env: { NAME: "x" } });
    expect(getByTestId("env").textContent).toBe('{"NAME":"x"}');
  });
});
