import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { createApiRef } from "@checkstack/frontend-api";
import { SatelliteApi, type SatelliteWithStatus } from "@checkstack/satellite-common";
import { SatelliteListPage } from "./SatelliteListPage";

/**
 * No false all-clear: a failed satellite list is an error, never "No
 * satellites yet", and a caller who may not read satellites gets no list and
 * no call.
 */

afterEach(() => cleanup());

// The page's tip reads the session through the auth API (by ref id, so this
// package needs no dependency on auth-frontend). No session: no tip read.
const signedOutSession = provideApi(
  createApiRef<{ useSession: () => { data: null; isPending: boolean } }>({ plugin: { pluginId: "auth" }, id: "api" }),
  { useSession: () => ({ data: null, isPending: false }) },
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const listCalls = (calls: { pluginId: string; procedure: string }[]) =>
  calls.filter(
    (call) =>
      call.pluginId === SatelliteApi.pluginId &&
      call.procedure === "listSatellites",
  ).length;

describe("SatelliteListPage reads", () => {
  it("shows a failed list as an error, never 'No satellites yet'", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      apis: [mockApi(SatelliteApi, { listSatellites: backendDown })],
    });
    expect(await view.findByText("Could not load the satellites.")).toBeTruthy();
    expect(view.queryByText("Run checks from another network")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) })],
    });
    expect(await view.findByText("Run checks from another network")).toBeTruthy();
  });

  it("offers New satellite once while empty, in the empty state and not the header", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      as: adminPersona(),
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) })],
    });
    await view.findByText("Run checks from another network");
    expect(view.getAllByRole("button", { name: /New satellite/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });

  it("never lists or calls for a caller without the read rule", async () => {
    const view = await renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      as: userPersona({ rules: [] }),
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [] }) })],
    });
    await settle();
    expect(view.queryByText("Run checks from another network")).toBeNull();
    expect(listCalls(view.calls)).toBe(0);
  });
});

describe("SatelliteListPage rows", () => {
  const satellite: SatelliteWithStatus = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "EU West",
    region: "eu-west-1",
    tags: {},
    capabilities: [],
    strategyReadiness: {
      "healthcheck-browser.browser": {
        ready: false,
        label: "Browser",
        code: "missing",
        needs: "browser",
        reason: "This server has no browser installed.",
      },
    },
    createdAt: new Date(),
    status: "offline",
  };
  const render = (handlers: { rotateSatelliteToken?: () => Promise<{ token: string; imageTag: string; satellite: SatelliteWithStatus }> }) =>
    renderPlugin({
      ui: <SatelliteListPage />,
      overrides: [signedOutSession],
      as: adminPersona(),
      apis: [mockApi(SatelliteApi, { listSatellites: async () => ({ satellites: [satellite] }), ...handlers })],
    });
  type View = Awaited<ReturnType<typeof render>>;
  const askToReplace = async (view: View) => {
    const [more] = await view.findAllByLabelText("More actions for EU West");
    act(() => more?.click());
    act(() => view.getByRole("menuitem", { name: "Replace token" }).click());
    expect(await view.findByText("Replace the token of EU West?")).toBeTruthy();
    act(() => view.getByRole("button", { name: "Replace token" }).click());
  };

  it("replaces a token and shows a command that starts the satellite with the new one", async () => {
    const view = await render({
      rotateSatelliteToken: async () => ({ token: "new-token", imageTag: "1.0.0-rc.18", satellite }),
    });
    await askToReplace(view);
    expect(await view.findByText("Copy your satellite token now")).toBeTruthy();
    const address = document.querySelector<HTMLInputElement>("#satellite-core-url");
    if (!address) throw new Error("missing address field");
    act(() => {
      address.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        address,
        "https://checkstack.example.com",
      );
      address.dispatchEvent(new Event("input", { bubbles: true }));
      address.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    });
    const command = document.querySelector("pre")?.textContent ?? "";
    expect(command).toContain("CHECKSTACK_SATELLITE_TOKEN='new-token'");
    expect(command).toContain(`CHECKSTACK_SATELLITE_CLIENT_ID='${satellite.id}'`);
    // The old container still holds the name.
    expect(command.indexOf("docker rm -fv checkstack-satellite")).toBeGreaterThan(-1);
    expect(command.indexOf("docker rm -fv")).toBeLessThan(command.indexOf("docker run -d"));
    // The browser image is offered here too.
    act(() => view.getByRole("radio", { name: "With browser" }).click());
    expect(document.querySelector("pre")?.textContent).toContain("checkstack-satellite-browser:1.0.0-rc.18");
  });

  it("keeps the question open with the reason when the token could not be replaced", async () => {
    const view = await render({ rotateSatelliteToken: backendDown });
    await askToReplace(view);
    expect(await view.findByText(/backend down/)).toBeTruthy();
    expect(view.getByText("Replace the token of EU West?")).toBeTruthy();
    expect(view.queryByText("Copy your satellite token now")).toBeNull();
  });

  it("names the satellite, not 'this server', when it cannot run a check type", async () => {
    const view = await render({});
    const [trigger] = await view.findAllByText(/Browser/);
    act(() => trigger?.click());
    expect(view.container.ownerDocument.body.textContent).toContain("EU West has no browser installed.");
    expect(view.container.ownerDocument.body.textContent).not.toMatch(/this server has/i);
  });
});
