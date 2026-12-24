import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect, mock } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { render } from "@checkstack/test-utils-frontend";
import { Sparkles } from "lucide-react";
import { StreamImportantEventsTimeline } from "./StreamImportantEventsTimeline";

const events = [
  { id: "e1", title: "New pattern seen", ts: new Date("2026-01-01T10:00:00Z"), type: "new_pattern" },
];
const visual = { icon: Sparkles, status: "neutral" as const, label: "New pattern" };

describe("StreamImportantEventsTimeline", () => {
  it("renders each event with its title and an accessible type label", () => {
    const { getByText } = render(
      <StreamImportantEventsTimeline
        events={events}
        getVisual={() => visual}
        getKind={() => "neutral"}
        emptyDescription="Nothing yet"
      />,
    );
    expect(getByText("New pattern seen")).toBeTruthy();
    expect(getByText("New pattern")).toBeTruthy();
  });

  it("says what happened under the title", () => {
    const { getByText } = render(
      <StreamImportantEventsTimeline
        events={events}
        getVisual={() => visual}
        getKind={() => "neutral"}
        getDetail={() => "Connection to <*> refused"}
        emptyDescription="Nothing yet"
      />,
    );
    expect(getByText("Connection to <*> refused")).toBeTruthy();
  });

  it("shows the per-kind empty copy", () => {
    const { getByText } = render(
      <StreamImportantEventsTimeline
        events={[]}
        getVisual={() => visual}
        getKind={() => "neutral"}
        emptyDescription="Series-cap overflows will appear here."
      />,
    );
    expect(getByText("No important events yet")).toBeTruthy();
    expect(getByText("Series-cap overflows will appear here.")).toBeTruthy();
  });

  it("makes rows keyboard-clickable only when onEventClick is given", () => {
    const onEventClick = mock(() => {});
    const { getByRole, rerender, queryByRole } = render(
      <StreamImportantEventsTimeline
        events={events}
        getVisual={() => visual}
        getKind={() => "neutral"}
        emptyDescription="x"
        onEventClick={onEventClick}
      />,
    );
    fireEvent.keyDown(getByRole("button"), { key: "Enter" });
    expect(onEventClick).toHaveBeenCalledTimes(1);
    rerender(
      <StreamImportantEventsTimeline
        events={events}
        getVisual={() => visual}
        getKind={() => "neutral"}
        emptyDescription="x"
      />,
    );
    expect(queryByRole("button")).toBeNull();
  });
});
