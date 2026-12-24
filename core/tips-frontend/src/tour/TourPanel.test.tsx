import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { allowChapterRoutes } from "./test-route-gates";
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import {
  widgetsAccess,
  widgetsResourceTypes,
  widgetsTourContribution,
} from "../testing/fixture-plugin.test-utils";
import type { UsableChapter } from "@checkstack/tips-common";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();
mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

const chapter = widgetsTourContribution.chapters[0];
const usable: UsableChapter[] = [{ chapter, level: "edit" }];
const open = mock();
const done = mock();

mock.module("./useTourContributions", () => ({
  useTourContributions: () => ({ chapters: [chapter], stepDone: {} }),
}));
mock.module("./useTourModel", () => ({
  useTourModel: () => ({
    authenticated: true,
    ready: true,
    chapters: [chapter],
    usable,
    completed: new Set(),
    progress: new Map(),
    baselineTaken: true,
    welcomeDismissed: true,
    muted: new Set(),
    newItems: [],
    fingerprint: "f",
    accessChanged: false,
  }),
}));
mock.module("./useTourActions", () => ({
  useTourActions: () => ({
    open,
    done,
    later: () => {},
    mute: () => {},
    takeBaseline: () => {},
    dismissWelcome: () => {},
    reset: () => {},
  }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { TourPanel } = await import("./TourPanel");

const MANAGE = `${widgetsAccess.widget.manage.pluginId}.${widgetsAccess.widget.manage.id}`;

function renderPanel({
  onClose = () => {},
  entry = "/?panel=tour&chapter=widgets.widgets",
  presentation = "docked" as "docked" | "sheet" | "bottom-dock",
  collapsed = false,
  setCollapsed = (_collapsed: boolean) => {},
} = {}) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <TourPanel
        onClose={onClose}
        presentation={presentation}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
      />
    </MemoryRouter>,
  );
}

describe("TourPanel", () => {
  beforeEach(() => {
    harness.reset();
    allowChapterRoutes({ chapters: [chapter] });
    open.mockClear();
    done.mockClear();
  });

  it("lists the chapters the person can use when no chapter is open", () => {
    const { getByText } = renderPanel({ entry: "/?panel=tour" });
    fireEvent.click(getByText("Widgets"));
    expect(open).toHaveBeenCalledWith({ chapterId: "widgets.widgets" });
  });

  it("shows the steps of the chapter named in the address", () => {
    const { getByText } = renderPanel();
    expect(getByText("Add a widget")).not.toBeNull();
    // Cumulative: the core steps of the lower level stay for an editor.
    expect(getByText("Browse widgets")).not.toBeNull();
  });

  it("starts a chapter at its heading, and goes back to the place in the list (LATE-11)", () => {
    const Address = () => {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => void navigate("/?panel=tour&chapter=widgets.widgets")}>
          open from the address
        </button>
      );
    };
    const view = render(
      <MemoryRouter initialEntries={["/?panel=tour"]}>
        <Address />
        <div data-panel-scroll="" data-testid="scroll">
          <TourPanel onClose={() => {}} presentation="docked" collapsed={false} setCollapsed={() => {}} />
        </div>
      </MemoryRouter>,
    );
    const scroll = view.getByTestId("scroll");
    scroll.scrollTop = 240;
    // The mocked action does not navigate, so the address does.
    fireEvent.click(view.getByText("Widgets"));
    fireEvent.click(view.getByText("open from the address"));
    expect(scroll.scrollTop).toBe(0);
    expect(document.activeElement?.id).toBe("tour-chapter-title");

    scroll.scrollTop = 90;
    fireEvent.click(view.getByText("All chapters"));
    expect(scroll.scrollTop).toBe(240);
    expect(document.activeElement?.getAttribute("data-chapter-id")).toBe("widgets.widgets");
  });

  it("does not move the page behind it when it opens (LATE-11)", () => {
    const focus = spyOn(HTMLElement.prototype, "focus");
    renderPanel();
    expect(focus.mock.calls.length).toBeGreaterThan(0);
    for (const [options] of focus.mock.calls) expect(options).toEqual({ preventScroll: true });
    focus.mockRestore();
  });

  it("closes on Escape", () => {
    const onClose = mock();
    const { container } = renderPanel({ onClose });
    fireEvent.keyDown(container.firstElementChild as Element, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("returns focus to what opened it when it closes", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const view = renderPanel();
    expect(document.activeElement).not.toBe(opener);
    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  describe("on a narrow screen (bottom dock)", () => {
    it("folds the dock when 'Show me where' is pressed, so the page is visible", () => {
      const setCollapsed = mock();
      const { getAllByText } = renderPanel({ presentation: "bottom-dock", setCollapsed });
      fireEvent.click(getAllByText("Show me where")[0]);
      expect(setCollapsed).toHaveBeenCalledWith(true);
    });

    it("leaves a docked column alone", () => {
      const setCollapsed = mock();
      const { getAllByText } = renderPanel({ presentation: "docked", setCollapsed });
      fireEvent.click(getAllByText("Show me where")[0]);
      expect(setCollapsed).toHaveBeenCalledWith(false);
    });

    it("collapsed: one row with the current step, the steps kept mounted but hidden", () => {
      const setCollapsed = mock();
      const view = renderPanel({ presentation: "bottom-dock", collapsed: true, setCollapsed });
      const row = view.getByTestId("tour-collapsed-row");
      expect(row.textContent).toContain("1/");
      expect(row.textContent).toContain("Show steps");
      expect(view.container.querySelector("[hidden]")).not.toBeNull();
      fireEvent.click(row);
      expect(setCollapsed).toHaveBeenCalledWith(false);
    });

    it("collapsed on the chapter list: a one-row prompt", () => {
      const view = renderPanel({
        entry: "/?panel=tour",
        presentation: "bottom-dock",
        collapsed: true,
      });
      expect(view.getByTestId("tour-collapsed-row").textContent).toContain("Pick a chapter");
    });
  });

  it("marks the chapter done from the footer", () => {
    const { getByText } = renderPanel();
    fireEvent.click(getByText("Mark chapter done"));
    expect(done).toHaveBeenCalledWith({ chapterId: "widgets.widgets" });
  });

  describe("the 'Add a widget' action follows the contract verdict, team grants included", () => {
    const hasAction = (view: ReturnType<typeof renderPanel>) =>
      view.queryAllByText("Add a widget").length > 1;

    it("global-rule holder: shown", () => {
      harness.hold([MANAGE]);
      expect(hasAction(renderPanel())).toBe(true);
    });

    it("team creator grant only: shown", () => {
      harness.holdTeam({ canCreate: true });
      expect(hasAction(renderPanel())).toBe(true);
    });

    it("team viewer grant only (cannot create): hidden", () => {
      harness.holdTeam({ types: [widgetsResourceTypes.widget], canCreate: false });
      expect(hasAction(renderPanel())).toBe(false);
    });

    it("no grant at all: hidden", () => {
      expect(hasAction(renderPanel())).toBe(false);
    });
  });
});
