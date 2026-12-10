import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { z } from "zod";
import { defineSettings } from "@checkstack/common";
import { SettingsForm } from "./SettingsForm";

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

describe("SettingsForm", () => {
  it("shows no save button until the value is loaded", () => {
    const { queryByRole } = render(
      <SettingsForm
        settings={retention}
        value={undefined}
        onSave={() => {}}
        saveLabel="Save retention"
      />,
    );
    expect(queryByRole("button", { name: "Save retention" })).toBeNull();
  });

  it("renders the schema's fields seeded from the loaded value and saves the edited value", () => {
    const onSave = mock((_value: Record<string, unknown>) => {});
    const { getByRole, container } = render(
      <SettingsForm
        settings={retention}
        value={{ enabled: true, retentionDays: 14 }}
        onSave={onSave}
        saveLabel="Save retention"
      />,
    );
    const days = container.querySelector(
      'input[type="number"]',
    ) as HTMLInputElement;
    expect(days.value).toBe("14");
    fireEvent.click(getByRole("switch"));
    expect(days.value).toBe("14");
    fireEvent.click(getByRole("button", { name: "Save retention" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      enabled: false,
      retentionDays: 14,
    });
  });
});
