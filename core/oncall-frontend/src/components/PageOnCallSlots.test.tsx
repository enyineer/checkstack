import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { waitFor } from "@testing-library/react";
import { CatalogApi } from "@checkstack/catalog-common";
import type { IncidentWithSystems } from "@checkstack/incident-common";
import type { OnCallResult } from "@checkstack/oncall-common";
import { OncallApi } from "../api";
import oncallPlugin from "../index";
import { IncidentPageOnCallAction } from "./PageOnCallSlots";

afterEach(() => cleanup());

const incident = {
  id: "inc-1",
  title: "Checkout is failing",
  status: "investigating",
  systemIds: ["website", "payments"],
} as IncidentWithSystems;

const onCall = (attached: boolean): OnCallResult => ({
  attached,
  source: null,
  schedule: null,
  policy: null,
  at: new Date(),
  current: [],
  next: [],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
});

const render = (attached: Record<string, boolean>) =>
  renderPlugin({
    plugin: oncallPlugin,
    ui: <IncidentPageOnCallAction incident={incident} />,
    apis: [
      mockApi(OncallApi, {
        whoIsOnCallForSystem: async ({ systemId }) =>
          onCall(attached[systemId] ?? false),
      }),
      mockApi(CatalogApi, {
        getSystem: async ({ systemId }) =>
          ({ id: systemId, name: `The ${systemId}` }) as never,
      }),
    ],
  });

describe("alert the people on call from an incident", () => {
  it("offers a later affected system when the first has no on-call", async () => {
    const view = await render({ website: false, payments: true });
    expect(
      await view.findByRole("button", { name: /Alert the people on call/ }),
    ).toBeTruthy();
    expect(view.queryByRole("combobox")).toBeNull();
  });

  it("asks which system when more than one has on-call", async () => {
    const view = await render({ website: true, payments: true });
    expect(
      await view.findByRole("combobox", {
        name: "System to alert the people on call for",
      }),
    ).toBeTruthy();
  });

  it("offers nothing when no affected system has on-call", async () => {
    const view = await render({ website: false, payments: false });
    await waitFor(() =>
      expect(
        view.calls.filter((c) => c.procedure === "whoIsOnCallForSystem"),
      ).toHaveLength(2),
    );
    expect(view.queryByRole("button")).toBeNull();
  });
});
