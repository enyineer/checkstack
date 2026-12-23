import { describe, expect, it } from "bun:test";
import { Info } from "lucide-react";
import {
  confirmButtonVariant,
  confirmationVariantStyles,
  isConfirmPhraseSatisfied,
} from "./ConfirmationModal";

describe("ConfirmationModal - confirm button variant mapping", () => {
  it("maps the danger variant to the shared destructive Button variant", () => {
    // The whole point of the rebuild: the confirm button must go through the
    // shared Button variant system, not a re-implemented class string, so a
    // token change to destructive buttons reaches every confirmation.
    expect(confirmButtonVariant({ variant: "danger" })).toBe("destructiveSolid");
  });

  it("maps warning and info to the primary variant (no dedicated variants)", () => {
    expect(confirmButtonVariant({ variant: "warning" })).toBe("primary");
    expect(confirmButtonVariant({ variant: "info" })).toBe("primary");
  });

  it("outlines the confirm button when staying is the main answer", () => {
    for (const variant of ["danger", "warning", "info"] as const) {
      expect(confirmButtonVariant({ variant, mainAction: "cancel" })).toBe("destructive");
    }
  });
});

describe("ConfirmationModal - variant styles use semantic tokens", () => {
  it("uses token classes (never hardcoded colors) for every variant", () => {
    for (const styles of Object.values(confirmationVariantStyles)) {
      expect(styles.icon).toMatch(/text-(status-(down|degraded)-text|muted-foreground)/);
    }
  });

  it("never shows a check mark: nothing has happened yet", () => {
    expect(confirmationVariantStyles.info.Icon).toBe(Info);
  });
});

describe("ConfirmationModal - typed-phrase gate predicate", () => {
  it("is satisfied with no phrase regardless of typed value", () => {
    // Backward compatibility: without a phrase, the confirm button must enable
    // exactly as before (no input rendered, no gate).
    expect(
      isConfirmPhraseSatisfied({ confirmPhrase: undefined, typedValue: "" }),
    ).toBe(true);
    expect(
      isConfirmPhraseSatisfied({
        confirmPhrase: undefined,
        typedValue: "anything",
      }),
    ).toBe(true);
  });

  it("is unsatisfied while the typed value does not exactly match", () => {
    expect(
      isConfirmPhraseSatisfied({ confirmPhrase: "my-plugin", typedValue: "" }),
    ).toBe(false);
    expect(
      isConfirmPhraseSatisfied({
        confirmPhrase: "my-plugin",
        typedValue: "my-plugi",
      }),
    ).toBe(false);
    // Case- and whitespace-sensitive: must be an exact match.
    expect(
      isConfirmPhraseSatisfied({
        confirmPhrase: "my-plugin",
        typedValue: "My-Plugin",
      }),
    ).toBe(false);
    expect(
      isConfirmPhraseSatisfied({
        confirmPhrase: "my-plugin",
        typedValue: " my-plugin ",
      }),
    ).toBe(false);
  });

  it("is satisfied only on an exact match", () => {
    expect(
      isConfirmPhraseSatisfied({
        confirmPhrase: "my-plugin",
        typedValue: "my-plugin",
      }),
    ).toBe(true);
  });

  it("treats an empty-string phrase as already satisfied (no real gate)", () => {
    expect(
      isConfirmPhraseSatisfied({ confirmPhrase: "", typedValue: "" }),
    ).toBe(true);
  });
});
