import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { DateTimePicker } from "./DateTimePicker";

afterEach(() => cleanup());

describe("DateTimePicker dateOnly", () => {
  it("shows the date fields and no time-of-day fields", () => {
    const view = render(
      <DateTimePicker dateOnly value={new Date(2026, 6, 4, 13, 45)} onValueChange={() => {}} />,
    );
    expect(view.getByLabelText("Open calendar")).toBeDefined();
    expect(view.queryByLabelText("Hour")).toBeNull();
    expect(view.queryByLabelText("Minute")).toBeNull();
  });

  it("keeps the time fields by default", () => {
    const view = render(
      <DateTimePicker value={new Date(2026, 6, 4, 13, 45)} onValueChange={() => {}} />,
    );
    expect(view.getByLabelText("Hour")).toBeDefined();
    expect(view.getByLabelText("Minute")).toBeDefined();
  });
});
