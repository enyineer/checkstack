import { describe, expect, it } from "bun:test";
import { NotificationPolicySchema } from "./schemas-assignment";
import { healthCheckSettingsPage } from "./settings";

// Regression (final UX critique L13): the one notification default was
// labelled with jargon ("Suppress de-escalation notifications").
describe("notification default wording", () => {
  it("names the switch in plain words, the same in the schema and the settings index", () => {
    const meta = NotificationPolicySchema.shape.suppressDeEscalations.unwrap().meta();
    expect(meta?.title).toBe("Do not notify when a system gets better but is not yet healthy");
    expect(String(meta?.description)).not.toMatch(/de-?escalation/i);
    const indexed = healthCheckSettingsPage.sections
      .flatMap((section) => section.fields ?? [])
      .find((entry) => entry.id === "suppressDeEscalations");
    expect<string | undefined>(indexed?.label).toBe(String(meta?.title));
  });
});
