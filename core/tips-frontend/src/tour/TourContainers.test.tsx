import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { widgetsTourContribution } from "../testing/fixture-plugin.test-utils";
import type { NewForYouItem, UsableChapter } from "@checkstack/tips-common";
import { Dialog, DialogContent, DialogTitle } from "@checkstack/ui";
import { markBaselineTakenThisSession } from "./tour-session";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();
mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

const chapter = widgetsTourContribution.chapters[0];
const usable: UsableChapter[] = [{ chapter, level: "edit" }];
const baseModel = {
  authenticated: true,
  ready: true,
  chapters: [chapter],
  usable,
  completed: new Set<string>(),
  progress: new Map(),
  baselineTaken: false,
  welcomeDismissed: false,
  muted: new Set<string>(),
  newItems: [] as NewForYouItem[],
  fingerprint: "f1",
  accessChanged: false,
};
let model = { ...baseModel };

const actions = {
  open: mock(),
  done: mock(),
  later: mock(),
  mute: mock(),
  takeBaseline: mock(),
  dismissWelcome: mock(),
  reset: mock(),
};

mock.module("./useTourModel", () => ({ useTourModel: () => model }));
// The Home checklist is not under test: it never claims the onboarding slot here.
mock.module("../home/HomeGetStartedSection", () => ({
  useGetStartedState: () => ({ ready: true, view: { visible: false }, dismiss: mock() }),
}));
mock.module("./useTourActions", () => ({ useTourActions: () => actions }));
// The welcome card steps aside while the Get started checklist is up; these
// tests are about the card, so the checklist is out of the picture.
mock.module("../home/HomeGetStartedSection", () => ({
  useGetStartedState: () => ({
    ready: true,
    view: { visible: false },
    dismiss: () => {},
  }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { TourWelcomeCard } = await import("./TourWelcomeCard");
const { TourPrompt } = await import("./TourPrompt");

const wrap = (node: React.ReactElement, entry = "/") =>
  render(<MemoryRouter initialEntries={[entry]}>{node}</MemoryRouter>);

beforeEach(() => {
  harness.reset();
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "u1" } }, isPending: false }),
  });
  globalThis.sessionStorage.clear();
  model = { ...baseModel };
  for (const fn of Object.values(actions)) fn.mockClear();
});

describe("TourWelcomeCard (Home, first sign-in)", () => {
  it("shows chapters picked for the person and answers on Not now", () => {
    const { getByText, getByLabelText } = wrap(<TourWelcomeCard />);
    expect(getByText("Get to know Checkstack")).not.toBeNull();
    fireEvent.click(getByLabelText("Show me: Widgets"));
    // One look does not put the card away for good: only "Not now" does.
    expect(actions.open).toHaveBeenCalledWith({
      chapterId: "widgets.widgets",
      keepWelcome: true,
    });
    expect(actions.dismissWelcome).not.toHaveBeenCalled();
    fireEvent.click(getByText("Not now"));
    expect(actions.dismissWelcome).toHaveBeenCalled();
  });

  it("stays away once answered, while loading, and with nothing to show", () => {
    for (const patch of [
      { baselineTaken: true },
      { welcomeDismissed: true },
      { ready: false },
      { usable: [] },
    ]) {
      model = { ...baseModel, ...patch };
      const { container, unmount } = wrap(<TourWelcomeCard />);
      expect(container.textContent).toBe("");
      unmount();
    }
  });
});

describe("first-run prompts come one at a time", () => {
  it("the welcome card waits while a modal (the usage consent) is open", () => {
    const { queryByText, rerender } = wrap(
      <>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Consent</DialogTitle>
          </DialogContent>
        </Dialog>
        <TourWelcomeCard />
      </>,
    );
    expect(queryByText("Get to know Checkstack")).toBeNull();
    rerender(
      <MemoryRouter>
        <TourWelcomeCard />
      </MemoryRouter>,
    );
    expect(queryByText("Get to know Checkstack")).not.toBeNull();
  });
});

describe("TourWelcomeCard on an established instance", () => {
  it("does not offer a chapter whose usable steps are all done", () => {
    model = { ...baseModel, completed: new Set([chapter.id]) };
    const { container } = wrap(<TourWelcomeCard />);
    expect(container.textContent).toBe("");
  });
});

describe("TourPrompt (new for you)", () => {
  const newItem: NewForYouItem = {
    chapterId: "widgets.widgets",
    level: "edit",
    reason: "gained-access",
  };

  it("prompts once per session, batching what is new", () => {
    model = { ...baseModel, baselineTaken: true, newItems: [newItem] };
    const first = wrap(<TourPrompt />);
    expect(first.getByText("New for you")).not.toBeNull();
    expect(first.getByText("You can do more here now")).not.toBeNull();
    first.unmount();
    // A second mount in the same session (navigation, remount) stays quiet.
    const second = wrap(<TourPrompt />);
    expect(second.container.textContent).toBe("");
  });

  it("offers Show me, Later and Don't ask again for the chapter", () => {
    model = { ...baseModel, baselineTaken: true, newItems: [newItem] };
    const { getByLabelText } = wrap(<TourPrompt />);
    fireEvent.click(getByLabelText("Later: Widgets"));
    expect(actions.later).toHaveBeenCalledWith({ chapterId: "widgets.widgets" });
    fireEvent.click(getByLabelText("Don't ask again: Widgets"));
    expect(actions.mute).toHaveBeenCalledWith({ chapterId: "widgets.widgets" });
    fireEvent.click(getByLabelText("Show me: Widgets"));
    expect(actions.open).toHaveBeenCalledWith({ chapterId: "widgets.widgets" });
  });

  it("is hidden while the tour panel is open and when nothing is new", () => {
    model = { ...baseModel, baselineTaken: true, newItems: [newItem] };
    expect(wrap(<TourPrompt />, "/?panel=tour").container.textContent).toBe("");
    globalThis.sessionStorage.clear();
    model = { ...baseModel, baselineTaken: true, newItems: [] };
    expect(wrap(<TourPrompt />).container.textContent).toBe("");
  });

  it("stays quiet in the session the welcome card was answered (everything is new then)", () => {
    model = { ...baseModel, baselineTaken: true, newItems: [newItem] };
    markBaselineTakenThisSession();
    expect(wrap(<TourPrompt />).container.textContent).toBe("");
  });

  it("never floats above a modal's backdrop", () => {
    model = { ...baseModel, baselineTaken: true, newItems: [newItem] };
    const { queryByText } = wrap(
      <>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Create system</DialogTitle>
          </DialogContent>
        </Dialog>
        <TourPrompt />
      </>,
    );
    expect(queryByText("New for you")).toBeNull();
  });

  it("refreshes the stored fingerprint after a team or role change with nothing new", () => {
    model = { ...baseModel, baselineTaken: true, accessChanged: true, fingerprint: "f2" };
    wrap(<TourPrompt />);
    expect(actions.takeBaseline).toHaveBeenCalledTimes(1);
  });
});
