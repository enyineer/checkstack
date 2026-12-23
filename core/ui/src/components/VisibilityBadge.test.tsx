import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { StatusUpdateTimeline } from "./StatusUpdateTimeline";
import { VisibilityBadge, visibilityLabel } from "./VisibilityBadge";

afterEach(cleanup);

describe("visibilityLabel", () => {
  it("names every audience, and an unknown one in words", () => {
    expect(visibilityLabel({ visibility: "public" })).toBe("Public");
    expect(visibilityLabel({ visibility: "logged_in" })).toBe("Signed-in users");
    expect(visibilityLabel({ visibility: "internal" })).toBe("Internal");
    expect(visibilityLabel({ visibility: "team_leads_only" })).toBe("team leads only");
  });
});

describe("VisibilityBadge", () => {
  it("is quiet for public items and says the audience otherwise", () => {
    const { container, rerender, getByText } = render(<VisibilityBadge visibility="public" />);
    expect(container.textContent).toBe("");
    rerender(<VisibilityBadge visibility="logged_in" />);
    expect(getByText("Signed-in users")).toBeDefined();
    // No text under 12px anywhere (it was a hand-made 10px chip).
    expect(container.innerHTML).not.toMatch(/text-\[1[01]px\]/);
  });
});

describe("StatusUpdateTimeline history", () => {
  it("shows words, never the stored status or audience", () => {
    const { getByText, container } = render(
      <StatusUpdateTimeline
        updates={[
          {
            id: "u1",
            message: "Now fixed",
            createdAt: "2026-07-01T02:00:00Z",
            editedAt: "2026-07-01T03:00:00Z",
            editHistory: [
              {
                message: "Fixing",
                statusChange: "in_progress",
                visibility: "logged_in",
                createdAt: "2026-07-01T02:00:00Z",
                editedAt: "2026-07-01T03:00:00Z",
              },
            ],
          },
        ]}
        renderStatusBadge={(status) => (status === "in_progress" ? "In progress" : status)}
      />,
    );
    fireEvent.click(getByText("edited (1)"));
    expect(container.textContent).toContain("In progress");
    expect(container.textContent).toContain("Signed-in users");
    expect(container.textContent).not.toMatch(/in_progress|logged.in/i);
  });
});
