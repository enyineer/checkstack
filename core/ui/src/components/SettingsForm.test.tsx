import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { z } from "zod";
import { defineSettings } from "@checkstack/common";
import { followLoaded, SettingsForm, storedSettingsSecrets } from "./SettingsForm";
import { secret } from "@checkstack/common";

const retention = defineSettings({
  id: "demo.retention",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false).describe("Enable auto-purging"),
    retentionDays: z
      .number()
      .min(1)
      .max(365)
      .default(30)
      .describe("Days to keep"),
  }),
  default: { enabled: false, retentionDays: 30 },
});

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

describe("SettingsForm", () => {
  afterEach(() => cleanup());

  it("shows no save button until the value is loaded", () => {
    const { queryByRole } = render(
      <SettingsForm
        settings={retention}
        value={undefined}
        onSave={() => {}}
      />,
    );
    expect(queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("renders the schema's fields seeded from the loaded value and saves the edited value", () => {
    const onSave = mock((_value: Record<string, unknown>) => {});
    const { getByRole, container } = render(
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={onSave}
      />,
    );
    const days = container.querySelector(
      'input[type="number"]',
    ) as HTMLInputElement;
    expect(days.value).toBe("14");
    fireEvent.click(getByRole("switch"));
    expect(days.value).toBe("14");
    fireEvent.click(getByRole("button", { name: "Save changes" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      enabled: false,
      retentionDays: 14,
    });
  });

  it("stays unedited when another section saves the same settings", () => {
    const form = (retentionDays: number) => (
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays }}
        onSave={() => {}}
      />
    );
    const { getByRole, queryByRole, rerender } = render(form(14));
    rerender(form(21));
    expect(getByRole("button", { name: "No changes" })).toBeDefined();
    expect(queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("keeps an edit when the stored value changes underneath it", () => {
    expect(
      followLoaded({
        draft: { enabled: false, retentionDays: 14 },
        before: { enabled: true, retentionDays: 14 },
        next: { enabled: true, retentionDays: 21 },
      }),
    ).toEqual({ enabled: false, retentionDays: 21 });
  });

  it("edits a time-keyed number (retentionDays) as a duration, stored in days", () => {
    const { getByLabelText } = render(
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={() => {}}
      />,
    );
    expect(getByLabelText("Duration unit")).toBeDefined();
  });

  it("never saves an invalid value: it lists the problem instead", () => {
    const onSave = mock((_value: Record<string, unknown>) => {});
    const { getByRole, getByText, container } = render(
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={onSave}
      />,
    );
    const days = container.querySelector('input[type="number"]') as HTMLInputElement;
    typeInto(days, "999");
    fireEvent.click(getByRole("button", { name: "Save changes" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(getByText("Fix 1 problem to save")).toBeDefined();
  });

  it("offers Discard once the value changed and restores the loaded value", () => {
    const { getByRole, queryByRole, container } = render(
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={() => {}}
      />,
    );
    expect(queryByRole("button", { name: "Discard changes" })).toBeNull();
    // DEF-52: nothing changed, so there is nothing to save.
    expect((getByRole("button", { name: "No changes" }) as HTMLButtonElement).disabled).toBe(true);
    const days = container.querySelector('input[type="number"]') as HTMLInputElement;
    typeInto(days, "20");
    expect((getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(getByRole("button", { name: "Discard changes" }));
    expect(days.value).toBe("14");
  });

  it("autoSave: saves a valid change at once and shows no save bar (UX critique L13)", () => {
    const onSave = mock((_value: Record<string, unknown>) => {});
    const { getByRole, queryByRole, container } = render(
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={onSave}
        autoSave
      />,
    );
    expect(queryByRole("button", { name: "Save changes" })).toBeNull();
    fireEvent.click(getByRole("switch"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ enabled: false, retentionDays: 14 });
    // An invalid change is kept in the form and never saved.
    const days = container.querySelector('input[type="number"]') as HTMLInputElement;
    typeInto(days, "999");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(queryByRole("button", { name: "Discard changes" })).toBeNull();
  });
});

describe("storedSettingsSecrets", () => {
  const withSecret = z.object({ url: secret().optional(), name: z.string().optional() });

  it("claims nothing is stored unless the caller reports it", () => {
    expect(storedSettingsSecrets({ schema: withSecret, stored: undefined })).toEqual([]);
    expect(storedSettingsSecrets({ schema: withSecret, stored: [] })).toEqual([]);
  });

  it("passes only reported keys that are secrets of the schema", () => {
    expect(storedSettingsSecrets({ schema: withSecret, stored: ["url", "name", "other"] })).toEqual(["url"]);
  });
});
