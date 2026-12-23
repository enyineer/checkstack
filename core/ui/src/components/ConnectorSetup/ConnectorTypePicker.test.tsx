import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ConnectorTypePicker, type ConnectorTypeOption } from "./ConnectorTypePicker";

afterEach(cleanup);

const options: ConnectorTypeOption[] = [
  { id: "slack", label: "Slack", description: "Post to a channel", badge: "Configured" },
  { id: "email", label: "Email", description: "Send mail" },
  { id: "teams", label: "Teams", disabled: true },
];

describe("ConnectorTypePicker", () => {
  it("is a named radiogroup with the chosen card checked", () => {
    const { getByRole } = render(
      <ConnectorTypePicker options={options} value="email" onValueChange={() => {}} ariaLabel="Channel type" />,
    );
    expect(getByRole("radiogroup", { name: "Channel type" })).toBeTruthy();
    expect(getByRole("radio", { name: /Email/ }).getAttribute("aria-checked")).toBe("true");
    expect(getByRole("radio", { name: /Slack/ }).getAttribute("aria-checked")).toBe("false");
  });

  it("shows the description and the badge", () => {
    const { getByText } = render(<ConnectorTypePicker options={options} value={null} onValueChange={() => {}} />);
    expect(getByText("Post to a channel")).toBeTruthy();
    expect(getByText("Configured")).toBeTruthy();
  });

  it("reports a click", () => {
    const onSelect = mock(() => {});
    const { getByRole } = render(<ConnectorTypePicker options={options} value="slack" onValueChange={onSelect} />);
    fireEvent.click(getByRole("radio", { name: /Email/ }));
    expect(onSelect).toHaveBeenCalledWith("email");
  });

  it("makes only the chosen card a tab stop, or the first when none is chosen", () => {
    const first = render(<ConnectorTypePicker options={options} value="email" onValueChange={() => {}} />);
    expect(first.getByRole("radio", { name: /Email/ }).tabIndex).toBe(0);
    expect(first.getByRole("radio", { name: /Slack/ }).tabIndex).toBe(-1);
    cleanup();
    const second = render(<ConnectorTypePicker options={options} value={null} onValueChange={() => {}} />);
    expect(second.getByRole("radio", { name: /Slack/ }).tabIndex).toBe(0);
  });

  it("moves and selects with the arrow keys, skipping a disabled card", () => {
    const onSelect = mock(() => {});
    const { getByRole } = render(<ConnectorTypePicker options={options} value="slack" onValueChange={onSelect} />);
    getByRole("radio", { name: /Slack/ }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("email");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    // Teams is disabled: wraps to Slack.
    expect(onSelect).toHaveBeenLastCalledWith("slack");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(onSelect).toHaveBeenLastCalledWith("email");
  });

  it("does not pick a disabled card", () => {
    const onSelect = mock(() => {});
    const { getByRole } = render(<ConnectorTypePicker options={options} value="slack" onValueChange={onSelect} />);
    fireEvent.click(getByRole("radio", { name: /Teams/ }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders a fixed type as a read-only row without Change by default", () => {
    const { queryByRole, getByText } = render(<ConnectorTypePicker options={options} value="slack" fixed />);
    expect(queryByRole("radiogroup")).toBeNull();
    expect(getByText("Slack")).toBeTruthy();
    expect(queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("offers Change on a fixed type only when asked", () => {
    const onChange = mock(() => {});
    const { getByRole } = render(<ConnectorTypePicker options={options} value="slack" fixed onChangeClick={onChange} />);
    fireEvent.click(getByRole("button", { name: "Change" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("is opaque", () => {
    const { getByRole } = render(<ConnectorTypePicker options={options} value="slack" onValueChange={() => {}} />);
    expect(getByRole("radio", { name: /Slack/ }).className).toContain("bg-selection");
    expect(getByRole("radio", { name: /Email/ }).className).toContain("bg-card");
  });
});
