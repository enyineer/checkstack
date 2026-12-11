import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { allowChapterRoutes } from "./test-route-gates";
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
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

function renderPanel({ onClose = () => {}, entry = "/?panel=tour&chapter=widgets.widgets" } = {}) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <TourPanel onClose={onClose} />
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
