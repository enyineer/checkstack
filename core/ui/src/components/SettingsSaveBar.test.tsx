import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { SettingsSaveBar } from "./SettingsSaveBar";

afterEach(cleanup);

const isOff = (button: HTMLElement) => (button as HTMLButtonElement).disabled;

describe("SettingsSaveBar", () => {
  it("is off and says so until something changed", () => {
    const { getByRole, queryByRole } = render(
      <SettingsSaveBar dirty={false} onSave={() => {}} onDiscard={() => {}} />,
    );
    expect(isOff(getByRole("button", { name: "No changes" }))).toBe(true);
    expect(queryByRole("button", { name: "Discard changes" })).toBeNull();
  });

  it("saves and discards a change", () => {
    const onSave = mock(() => {});
    const onDiscard = mock(() => {});
    const { getByRole } = render(<SettingsSaveBar dirty onSave={onSave} onDiscard={onDiscard} />);
    fireEvent.click(getByRole("button", { name: "Save changes" }));
    fireEvent.click(getByRole("button", { name: "Discard changes" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("says why it cannot be saved", () => {
    const { getByRole, getByText } = render(
      <SettingsSaveBar dirty onSave={() => {}} blockedReason="Enter the server address" />,
    );
    expect(isOff(getByRole("button", { name: "Save changes" }))).toBe(true);
    expect(getByText("Enter the server address")).toBeTruthy();
  });

  it("without onSave the button submits the form around it", () => {
    const onSubmit = mock((event: React.FormEvent) => event.preventDefault());
    const { getByRole } = render(
      <form onSubmit={onSubmit}>
        <SettingsSaveBar dirty />
      </form>,
    );
    expect(getByRole("button", { name: "Save changes" }).getAttribute("type")).toBe("submit");
  });

  it("can save the shown defaults when nothing is stored yet", () => {
    const { getByRole } = render(<SettingsSaveBar dirty={false} allowUnchanged onSave={() => {}} />);
    expect(isOff(getByRole("button", { name: "Save changes" }))).toBe(false);
  });
});
