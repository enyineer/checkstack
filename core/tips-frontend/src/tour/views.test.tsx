import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { TourChapterListView } from "./TourChapterListView";
import { TourChapterShell } from "./TourChapterShell";
import { TourHelpMenuSectionView } from "./TourHelpMenuSectionView";
import { TourPromptView } from "./TourPromptView";
import { TourStepView } from "./TourStepView";
import { TourWelcomeCardView } from "./TourWelcomeCardView";
import type { ChapterCardData } from "./view-types";

const chapters: ChapterCardData[] = [
  { id: "incident.respond", title: "Incidents", promise: "Report incidents.", level: "operate", state: "new" },
  { id: "slo.objectives", title: "SLOs", promise: "See targets.", level: "view", state: "done" },
];

describe("level badge", () => {
  it("shows nothing about levels, except when the person can only view", () => {
    const { queryByText, rerender } = render(
      <TourChapterListView chapters={chapters} onOpen={() => {}} heading="What you can do" />,
    );
    for (const jargon of ["Editing", "Administering", "Responding", "Viewing"]) {
      expect(queryByText(jargon)).toBeNull();
    }
    expect(queryByText("You can view")).toBeNull();
    rerender(
      <TourChapterListView
        chapters={[{ ...chapters[1], state: "new", viewOnly: true }]}
        onOpen={() => {}}
        heading="What you can do"
      />,
    );
    expect(queryByText("You can view")).not.toBeNull();
  });
});

describe("progress counter", () => {
  it("counts every step of the chapter, not only the detected ones", () => {
    const { getByText } = render(
      <TourChapterShell chapter={chapters[0]} doneCount={1} total={3} onBack={() => {}} onMarkDone={() => {}}>
        <li>step</li>
      </TourChapterShell>,
    );
    expect(getByText("1 of 3 done")).not.toBeNull();
  });
});

describe("TourWelcomeCardView", () => {
  it("offers each chapter, the full tour and Not now", () => {
    const onShow = mock();
    const onFullTour = mock();
    const onNotNow = mock();
    const { getByLabelText, getByText } = render(
      <TourWelcomeCardView chapters={chapters} onShow={onShow} onFullTour={onFullTour} onNotNow={onNotNow} />,
    );
    fireEvent.click(getByLabelText("Show me: Incidents"));
    expect(onShow).toHaveBeenCalledWith({ chapterId: "incident.respond" });
    fireEvent.click(getByText("Take the tour"));
    expect(onFullTour).toHaveBeenCalled();
    fireEvent.click(getByText("Not now"));
    expect(onNotNow).toHaveBeenCalled();
  });

  it("is not a modal: it is a labeled region of the page", () => {
    const { container } = render(
      <TourWelcomeCardView chapters={chapters} onShow={() => {}} onFullTour={() => {}} onNotNow={() => {}} />,
    );
    expect(container.querySelector("[role=dialog]")).toBeNull();
    expect(container.querySelector("section[aria-labelledby]")).not.toBeNull();
  });
});

describe("TourPromptView", () => {
  const items = [
    { chapterId: "incident.respond", title: "Incidents", promise: "Report incidents.", reason: "gained-access" as const },
    { chapterId: "slo.objectives", title: "SLOs", promise: "See targets.", reason: "new-chapter" as const },
  ];

  it("batches everything new with Show me, Later and Don't ask again per chapter", () => {
    const onShow = mock();
    const onLater = mock();
    const onNeverAgain = mock();
    const { getByLabelText, getByText } = render(
      <TourPromptView items={items} onShow={onShow} onLater={onLater} onNeverAgain={onNeverAgain} onDismiss={() => {}} />,
    );
    expect(getByText("You can do more here now")).not.toBeNull();
    fireEvent.click(getByLabelText("Show me: Incidents"));
    fireEvent.click(getByLabelText("Later: SLOs"));
    fireEvent.click(getByLabelText("Don't ask again: SLOs"));
    expect(onShow).toHaveBeenCalledWith({ chapterId: "incident.respond" });
    expect(onLater).toHaveBeenCalledWith({ chapterId: "slo.objectives" });
    expect(onNeverAgain).toHaveBeenCalledWith({ chapterId: "slo.objectives" });
  });

  it("closes with the X (which snoozes everything)", () => {
    const onDismiss = mock();
    const { getByLabelText } = render(
      <TourPromptView items={items} onShow={() => {}} onLater={() => {}} onNeverAgain={() => {}} onDismiss={onDismiss} />,
    );
    fireEvent.click(getByLabelText("Ask me later"));
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe("TourChapterListView and the help menu section", () => {
  it("marks new chapters and opens one", () => {
    const onOpen = mock();
    const { getByText, queryAllByText } = render(
      <TourChapterListView chapters={chapters} onOpen={onOpen} heading="What you can do" />,
    );
    expect(queryAllByText("New")).toHaveLength(1);
    fireEvent.click(getByText("Incidents"));
    expect(onOpen).toHaveBeenCalledWith({ chapterId: "incident.respond" });
  });

  it("starts with the suggested chapters and folds the rest under All chapters (AI-18)", () => {
    const { getByRole, queryByText } = render(
      <TourChapterListView chapters={[chapters[0]]} more={[chapters[1]]} onOpen={() => {}} />,
    );
    expect(queryByText("SLOs")).toBeNull();
    expect(getByRole("button", { name: "All chapters (2)" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("explains an empty list instead of showing nothing", () => {
    const { getByText } = render(<TourChapterListView chapters={[]} onOpen={() => {}} />);
    expect(getByText(/nothing here you can open yet/i)).not.toBeNull();
  });

  it("offers one tour entry in the account menu with the new chapters counted", () => {
    const onOpenAll = mock();
    const { getByText, queryByText } = render(
      <TourHelpMenuSectionView newCount={1} onOpenAll={onOpenAll} />,
    );
    expect(getByText("1 new for you")).not.toBeNull();
    // The chapters are listed in the tour panel, not in the menu.
    expect(queryByText("Incidents (new)")).toBeNull();
    fireEvent.click(getByText("Take the tour"));
    expect(onOpenAll).toHaveBeenCalled();
  });
});

describe("tour entry for a brand-new user (UX re-check N7)", () => {
  it("shows no count when nothing is new (computeNewForYou before the baseline)", () => {
    // The entry counts what computeNewForYou returns, never the chapters a
    // person has not done yet: before the baseline that is nothing.
    const { queryByText } = render(
      <TourHelpMenuSectionView newCount={0} onOpenAll={() => {}} />,
    );
    expect(queryByText(/new for you/)).toBeNull();
    expect(queryByText("Take the tour")).not.toBeNull();
  });
});

describe("TourStepView", () => {
  const step = { id: "a", title: "Report one", text: "Open an incident.", open: { label: "Open it" }, hasAnchor: true };

  it("offers Show me where and one button that leads there", () => {
    const onOpen = mock();
    const { getByText, getAllByRole } = render(
      <ol>
        <TourStepView step={step} index={0} active onSelect={() => {}} onShow={() => {}} onOpen={onOpen} />
      </ol>,
    );
    expect(getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Report one",
      "Show me where",
      "Open it",
    ]);
    fireEvent.click(getByText("Open it"));
    expect(onOpen).toHaveBeenCalled();
  });

  it("fills the button of the current step only; a finished step has a check mark (J-54)", () => {
    const { getAllByRole, getByText } = render(
      <ol>
        <TourStepView step={{ ...step, done: true }} index={0} active={false} onSelect={() => {}} onShow={() => {}} onOpen={() => {}} />
        <TourStepView step={{ ...step, title: "Next" }} index={1} active onSelect={() => {}} onShow={() => {}} onOpen={() => {}} />
      </ol>,
    );
    const [finished, current] = getAllByRole("button", { name: "Open it" });
    expect(finished.className).not.toContain("bg-primary");
    expect(current.className).toContain("bg-primary");
    expect(getByText("(done)")).toBeTruthy();
  });

  it("Show me where is its own action, not a plain selection", () => {
    const onSelect = mock();
    const onShow = mock();
    const { getByText } = render(
      <ol>
        <TourStepView step={step} index={0} active onSelect={onSelect} onShow={onShow} onOpen={() => {}} />
      </ol>,
    );
    fireEvent.click(getByText("Show me where"));
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("says so when the element is nowhere, and still offers Open it", () => {
    const { getByTestId, getByText, queryByTestId } = render(
      <ol>
        <TourStepView step={{ ...step, anchorMissing: "page" }} index={0} active onSelect={() => {}} onShow={() => {}} onOpen={() => {}} />
      </ol>,
    );
    expect(getByTestId("tour-anchor-missing").textContent).toContain("This is on another page.");
    expect(getByText("Open it")).not.toBeNull();
    cleanup();
    // LATE-2: an entry the menu does not have is not "on another page".
    const menu = render(
      <ol>
        <TourStepView step={{ ...step, anchorMissing: "menu" }} index={0} active onSelect={() => {}} onShow={() => {}} onOpen={() => {}} />
      </ol>,
    );
    expect(menu.getByTestId("tour-anchor-missing").textContent).toContain("Your menu does not have this entry.");
    cleanup();
    render(
      <ol>
        <TourStepView step={step} index={0} active onSelect={() => {}} onShow={() => {}} onOpen={() => {}} />
      </ol>,
    );
    expect(queryByTestId("tour-anchor-missing")).toBeNull();
  });
});
