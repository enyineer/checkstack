import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { TriggerFilterEditor } from "./TriggerFilterField";
import {
  createTemplateCompletionProvider,
  type CompletionField,
} from "./template-completion";

const fields: CompletionField[] = [
  {
    path: "trigger.payload.severity",
    templateRef: "trigger.payload.severity",
    type: "string",
    enumValues: ["low", "high"],
  },
  {
    path: "trigger.payload.title",
    templateRef: "trigger.payload.title",
    type: "string",
  },
];

/**
 * Type into a controlled input. Under Bun, `react-dom` (CJS) is evaluated
 * before the test setup registers happy-dom, so React falls back to its
 * legacy input-event polyfill: it tracks the focused element and detects a
 * value change on keyup. `fireEvent.change` alone sets the value but does not
 * reach `onChange`, so focus first and finish with a keyup.
 */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const expressionCompletion = createTemplateCompletionProvider({
  fields,
  filters: [],
  mode: "expression",
});

/** Controlled harness so emitted values flow back in like the real editor. */
const Harness: React.FC<{
  initial?: string;
  onEmit: (next: string | undefined) => void;
  externalRef?: { set?: (v: string | undefined) => void };
}> = ({ initial, onEmit, externalRef }) => {
  const [value, setValue] = React.useState<string | undefined>(initial);
  if (externalRef) externalRef.set = setValue;
  return (
    <TriggerFilterEditor
      id="f"
      value={value}
      onChange={(next) => {
        onEmit(next);
        setValue(next);
      }}
      fields={fields}
      expressionCompletion={expressionCompletion}
    />
  );
};

describe("TriggerFilterEditor", () => {
  it("opens a builder-representable filter in condition mode", () => {
    const { getByRole, getByDisplayValue } = render(
      <Harness initial='trigger.payload.title == "db"' onEmit={() => {}} />,
    );
    expect(
      getByRole("button", { name: "Conditions" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(getByDisplayValue("trigger.payload.title")).toBeTruthy();
    expect(getByDisplayValue("db")).toBeTruthy();
  });

  it("keeps an unrepresentable filter verbatim in expression mode", () => {
    const onEmit = mock();
    const legacy = "trigger.payload.a == trigger.payload.b";
    const { getByRole, getByDisplayValue } = render(
      <Harness initial={legacy} onEmit={onEmit} />,
    );
    expect(
      getByRole("button", { name: "Expression" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      (getByRole("button", { name: "Conditions" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(getByDisplayValue(legacy)).toBeTruthy();
    expect(onEmit).not.toHaveBeenCalled();
  });

  it("opens the field list immediately on focus, without {{", () => {
    const { getByRole, getByPlaceholderText, getByText } = render(
      <Harness onEmit={() => {}} />,
    );
    fireEvent.click(getByRole("button", { name: "Add condition" }));
    const fieldInput = getByPlaceholderText("Pick a field");
    fireEvent.focus(fieldInput);
    expect(getByText("trigger.payload.severity")).toBeTruthy();
    expect(getByText("trigger.payload.title")).toBeTruthy();
  });

  it("writes a bare expression when a row is completed", () => {
    const onEmit = mock();
    const { getByRole, getByPlaceholderText, getByLabelText } = render(
      <Harness onEmit={onEmit} />,
    );
    fireEvent.click(getByRole("button", { name: "Add condition" }));
    // An incomplete row emits nothing (no invalid partial filter).
    expect(onEmit).toHaveBeenLastCalledWith(undefined);
    typeInto(getByPlaceholderText("Pick a field"), "trigger.payload.title");
    typeInto(getByLabelText("Value"), "db");
    expect(onEmit).toHaveBeenLastCalledWith('trigger.payload.title == "db"');
  });

  it("re-parses an external value change (e.g. YAML edit)", () => {
    const external: { set?: (v: string | undefined) => void } = {};
    const { getByDisplayValue } = render(
      <Harness
        initial='trigger.payload.title == "a"'
        onEmit={() => {}}
        externalRef={external}
      />,
    );
    act(() => external.set?.('trigger.payload.title == "b"'));
    expect(getByDisplayValue("b")).toBeTruthy();
  });

  it("round-trips through expression mode back to conditions", () => {
    const onEmit = mock();
    const { getByRole, getByDisplayValue } = render(
      <Harness
        initial='trigger.payload.severity == "high"'
        onEmit={onEmit}
      />,
    );
    fireEvent.click(getByRole("button", { name: "Expression" }));
    const raw = getByDisplayValue('trigger.payload.severity == "high"');
    typeInto(raw, 'trigger.payload.severity != "low"');
    fireEvent.click(getByRole("button", { name: "Conditions" }));
    expect(
      getByRole("button", { name: "Conditions" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(onEmit).toHaveBeenLastCalledWith('trigger.payload.severity != "low"');
  });
});

describe("TriggerFilterEditor sample event preview", () => {
  const sample = {
    event: "incident.created",
    payload: { severity: "high", title: "API down" },
  };
  const renderWith = (value: string | undefined) =>
    render(
      <TriggerFilterEditor
        id="f"
        value={value}
        onChange={() => {}}
        fields={fields}
        expressionCompletion={expressionCompletion}
        sample={sample}
      />,
    );

  it("hides the panel without a sample", () => {
    const { queryByText } = render(
      <TriggerFilterEditor
        id="f"
        value={undefined}
        onChange={() => {}}
        fields={fields}
        expressionCompletion={expressionCompletion}
      />,
    );
    expect(queryByText("Test with a sample event")).toBeNull();
  });

  it("says the example event matches", () => {
    const { getByText, getByTestId } = renderWith(
      'trigger.payload.severity == "high"',
    );
    fireEvent.click(getByText("Test with a sample event"));
    expect(getByTestId("filter-sample-result").getAttribute("data-result")).toBe(
      "match",
    );
  });

  it("updates to no-match when the example payload is edited", () => {
    const { getByText, getByTestId, getByLabelText } = renderWith(
      'trigger.payload.severity == "high"',
    );
    fireEvent.click(getByText("Test with a sample event"));
    typeInto(
      getByLabelText("Example event payload (JSON)"),
      JSON.stringify({ severity: "low" }),
    );
    expect(getByTestId("filter-sample-result").getAttribute("data-result")).toBe(
      "no-match",
    );
  });

  it("explains an empty filter and invalid JSON", () => {
    const { getByText, getByTestId, getByLabelText } = renderWith(undefined);
    fireEvent.click(getByText("Test with a sample event"));
    expect(getByTestId("filter-sample-result").getAttribute("data-result")).toBe(
      "empty",
    );
    // An empty filter is "empty" even before the payload is checked.
    typeInto(getByLabelText("Example event payload (JSON)"), "{oops");
    expect(getByTestId("filter-sample-result").getAttribute("data-result")).toBe(
      "empty",
    );
  });

  it("flags invalid JSON when there is a filter", () => {
    const { getByText, getByTestId, getByLabelText } = renderWith(
      'trigger.payload.severity == "high"',
    );
    fireEvent.click(getByText("Test with a sample event"));
    typeInto(getByLabelText("Example event payload (JSON)"), "{oops");
    expect(getByTestId("filter-sample-result").getAttribute("data-result")).toBe(
      "bad-payload",
    );
  });
});

describe("TriggerFilterEditor field help", () => {
  it("offers an 'i' button next to the Filter label", () => {
    const { getByRole } = render(
      <TriggerFilterEditor
        id="f"
        value={undefined}
        onChange={() => {}}
        fields={fields}
        expressionCompletion={expressionCompletion}
      />,
    );
    fireEvent.click(getByRole("button", { name: "Help: Filter" }));
    expect(getByRole("link", { name: /Learn more/ })).toBeTruthy();
  });
});
