import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render, within } from "@testing-library/react";
import { ResourceOwnerBadge } from "./ResourceOwnerBadge";
import { expectPresent } from "./access/test-dom";
import type { ResourceOwnership } from "../hooks/useResourcesManagedBy";

const screen = () => within(document.body);

const ownership = ({
  kind,
  teams,
}: {
  kind: "managed" | "private" | "open";
  teams: Array<{ teamName: string; relation: string }>;
}): ResourceOwnership => ({
  summary: { kind, managingTeams: teams.map((t) => t.teamName), teams: teams.map((t) => t.teamName) } as never,
  teamNames: teams.map((t) => t.teamName),
  teams,
});

describe("ResourceOwnerBadge", () => {
  it("names the real role of a team that is only Editor: looked after, not owned", () => {
    const { container } = render(
      <ResourceOwnerBadge
        ownership={ownership({ kind: "managed", teams: [{ teamName: "Test", relation: "editor" }] })}
      />,
    );
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.getAttribute("title")).toContain("Looked after by Test (Editor)");
    expect(badge.getAttribute("title")).not.toContain("Owned");
    expectPresent(screen().getByText("Test (Editor)"));
  });

  it("says Owned by only when a team holds the Owner role", () => {
    const { container } = render(
      <ResourceOwnerBadge
        ownership={ownership({ kind: "managed", teams: [{ teamName: "Payments", relation: "owner" }] })}
      />,
    );
    expect((container.firstElementChild as HTMLElement).getAttribute("title")).toContain(
      "Owned by Payments",
    );
  });

  it("renders nothing for an unscoped resource", () => {
    const { container } = render(
      <ResourceOwnerBadge ownership={ownership({ kind: "open", teams: [] })} />,
    );
    expect(container.firstElementChild).toBeNull();
  });

  it("renders the given text for an unscoped resource, so a fact is never blank", () => {
    const { container } = render(
      <ResourceOwnerBadge
        ownership={ownership({ kind: "open", teams: [] })}
        empty="No owning team"
      />,
    );
    expect(container.textContent).toBe("No owning team");
  });

  it("never says that no team owns it while that is not known", () => {
    const { container } = render(<ResourceOwnerBadge ownership={undefined} empty="No owning team" />);
    expect(container.textContent).toBe("");
  });
});
