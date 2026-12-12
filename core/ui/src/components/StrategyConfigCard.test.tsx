import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { StrategyConfigCard } from "./StrategyConfigCard";

/**
 * UX re-check N3: on a narrow card (390, or beside the tour panel) the header
 * squeezed the name into "Microsoft / Teams" and each badge into one word per
 * line. The card lays out for its own width (a size container), the badges
 * never break inside, and the controls sit on their own row until the card
 * is wide.
 */
describe("StrategyConfigCard narrow layout", () => {
  const view = () =>
    render(
      <StrategyConfigCard
        strategy={{ id: "teams", displayName: "Microsoft Teams", enabled: false, icon: "MessageSquare" }}
        badges={[{ label: "Each person connects their own account" }]}
        configMissing
        useToggleSwitch
        onToggle={async () => {}}
        configSections={[
          { id: "main", title: "Configuration", schema: { type: "object", properties: {} } },
        ]}
      />,
    );

  it("is a size container whose header stacks until the card is wide", () => {
    const { container, getByText } = view();
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain("@container");
    const row = getByText("Microsoft Teams").closest("div.flex-col") as HTMLElement | null;
    expect(row?.className).toContain("@xl:flex-row");
  });

  it("keeps every badge on one line", () => {
    const { getByText } = view();
    expect(getByText("Each person connects their own account").className).toContain("whitespace-nowrap");
    expect(getByText("Needs configuration").className).toContain("whitespace-nowrap");
  });

  it("offers Set up next to the switch", () => {
    const { getByRole } = view();
    expect(getByRole("button", { name: "Set up Microsoft Teams" })).toBeTruthy();
    expect(getByRole("switch", { name: "Enable Microsoft Teams" })).toBeTruthy();
  });
});
