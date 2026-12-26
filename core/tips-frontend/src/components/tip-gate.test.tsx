import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import {
  widgetsAccess,
  widgetsContract,
  widgetsPluginMetadata,
  widgetsResourceTypes,
} from "../testing/fixture-plugin.test-utils";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));
// The dismissal store is not under test here.
mock.module("../hooks/useTipState", () => ({
  useTipState: () => ({
    tipId: "t",
    isDismissed: false,
    isLoading: false,
    dismiss: () => {},
    reset: () => {},
  }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { Tip } = await import("./Tip");
const { TipBanner } = await import("./TipBanner");

const MANAGE = `${widgetsAccess.widget.manage.pluginId}.${widgetsAccess.widget.manage.id}`;
const plugin = { pluginId: widgetsPluginMetadata.pluginId };

function banner() {
  return render(
    <TipBanner
      plugin={plugin}
      id="gate-test"
      gate={{ procedure: widgetsContract.createWidget }}
      title="Start here"
      description="Add a widget to begin."
      action={{ label: "Add a widget", onClick: () => {} }}
      readOnly={{ description: "Widgets are what you look after." }}
    />,
  );
}

describe("TipBanner gate: same verdict as the action it suggests", () => {
  beforeEach(() => harness.reset());

  it("shows the action to a global-rule holder", () => {
    harness.hold([MANAGE]);
    const { queryByText } = banner();
    expect(queryByText("Add a widget")).not.toBeNull();
    expect(queryByText("Add a widget to begin.")).not.toBeNull();
  });

  it("shows the action to a team creator grant with no global rule", () => {
    harness.holdTeam({ canCreate: true });
    const { queryByText } = banner();
    expect(queryByText("Add a widget")).not.toBeNull();
  });

  it("shows the action to a team-grant holder only when they can create", () => {
    // A team grant on existing widgets (editor) does not allow creating one.
    harness.holdTeam({ types: [widgetsResourceTypes.widget], canCreate: false });
    const { queryByText } = banner();
    expect(queryByText("Add a widget")).toBeNull();
    expect(queryByText("Widgets are what you look after.")).not.toBeNull();
  });

  it("falls back to the read-only text, without the action, for nobody", () => {
    const { queryByText } = banner();
    expect(queryByText("Add a widget")).toBeNull();
    expect(queryByText("Add a widget to begin.")).toBeNull();
    expect(queryByText("Widgets are what you look after.")).not.toBeNull();
  });

  it("hides the banner when there is no read-only text", () => {
    const { container } = render(
      <TipBanner
        plugin={plugin}
        id="gate-test"
        gate={{ procedure: widgetsContract.createWidget }}
        title="Start here"
        action={{ label: "Add a widget", onClick: () => {} }}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("an open gate shows to everyone", () => {
    const { queryByText } = render(
      <TipBanner
        plugin={plugin}
        id="gate-test"
        gate={{ open: "Explains a concept." }}
        title="What it is"
      />,
    );
    expect(queryByText("What it is")).not.toBeNull();
  });
});

describe("Tip gate", () => {
  beforeEach(() => harness.reset());

  const tip = () =>
    render(
      <Tip
        plugin={plugin}
        id="gate-test"
        gate={{ procedure: widgetsContract.createWidget }}
        title="Add widgets"
      >
        <button type="button">Add widget</button>
      </Tip>,
    );

  it("shows the lightbulb to a global-rule holder", () => {
    harness.hold([MANAGE]);
    expect(tip().queryByLabelText("Show tip: Add widgets")).not.toBeNull();
  });

  it("shows the lightbulb to a team creator with no global rule", () => {
    harness.holdTeam({ canCreate: true });
    expect(tip().queryByLabelText("Show tip: Add widgets")).not.toBeNull();
  });

  it("renders only the wrapped control for someone who cannot do it", () => {
    const { queryByLabelText, queryByText } = tip();
    expect(queryByLabelText("Show tip: Add widgets")).toBeNull();
    expect(queryByText("Add widget")).not.toBeNull();
  });
});
