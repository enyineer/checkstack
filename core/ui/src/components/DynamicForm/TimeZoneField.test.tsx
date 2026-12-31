import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { useState } from "react";
import { DynamicForm } from "./DynamicForm";

const schema = {
  type: "object",
  properties: {
    phoneNumber: { type: "string" },
    timeZone: { type: "string", title: "Time zone", "x-time-zone": true },
  },
};

function Form({
  initial,
  seen,
}: {
  initial: Record<string, unknown>;
  seen: (value: Record<string, unknown>) => void;
}) {
  const [value, setValue] = useState(initial);
  seen(value);
  return (
    <DynamicForm
      schema={schema}
      value={value}
      onValueChange={setValue}
      onDefaultsFilled={setValue}
    />
  );
}

function open(initial: Record<string, unknown>) {
  let value = initial;
  const view = render(
    <Form
      initial={initial}
      seen={(next) => {
        value = next;
      }}
    />,
  );
  return { view, value: () => value };
}

describe("the time zone field", () => {
  it("shows the saved zone", () => {
    const { view } = open({ timeZone: "Asia/Tokyo" });
    expect(view.getByRole("combobox").textContent).toContain("Asia/Tokyo");
  });

  it("leaves a record without one as it was", () => {
    const { view, value } = open({ phoneNumber: "+491512345678" });
    expect(value()).toEqual({ phoneNumber: "+491512345678" });
    expect(view.getByRole("combobox").textContent).toContain("Not set");
  });
});
