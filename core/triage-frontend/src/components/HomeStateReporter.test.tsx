import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { useHomeLastVisit, useHomeLayout } from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import { HomeStateReporter } from "./HomeStateReporter";

afterEach(() => cleanup());

const signedIn = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({
    isPending: false,
    data: {
      session: {
        id: "s1",
        userId: "u1",
        token: "t",
        expiresAt: new Date("2030-01-01T00:00:00Z"),
      },
      user: { id: "u1", email: "u1@example.com", name: "U1" },
    },
  }),
});

const Probe = () => {
  const layout = useHomeLayout();
  const visit = useHomeLastVisit();
  return (
    <>
      <p data-testid="layout">
        {`${layout.loaded}|${layout.hiddenSections.join(",")}|${layout.setHiddenSections ? "can-save" : "read-only"}`}
      </p>
      <p data-testid="visit">{`${visit.loaded}|${visit.previousVisitAt}`}</p>
    </>
  );
};

const preferences = {
  scope: null,
  hiddenSections: ["reliability"],
  lastVisitAt: "2026-12-08T11:00:00.000Z",
  saved: false,
};

describe("HomeStateReporter", () => {
  it("reports the saved layout and the PREVIOUS visit, and records the visit once", async () => {
    let recorded = 0;
    const view = await renderPlugin({
      ui: (
        <>
          <HomeStateReporter />
          <Probe />
        </>
      ),
      as: userPersona({ rules: [] }),
      overrides: [signedIn],
      apis: [
        mockApi(TriageApi, {
          getHomePreferences: async () => preferences,
          recordHomeVisit: async () => {
            recorded += 1;
            return { previousVisitAt: "2026-12-08T09:00:00.000Z" };
          },
        }),
      ],
    });
    expect(await view.findByText("true|reliability|can-save")).toBeTruthy();
    expect(await view.findByText("true|2026-12-08T09:00:00.000Z")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(recorded).toBe(1);
  });

  it("says no previous visit when recording fails, never stays loading", async () => {
    const view = await renderPlugin({
      ui: (
        <>
          <HomeStateReporter />
          <Probe />
        </>
      ),
      as: userPersona({ rules: [] }),
      overrides: [signedIn],
      apis: [
        mockApi(TriageApi, {
          getHomePreferences: async () => preferences,
          recordHomeVisit: async () => {
            throw new Error("down");
          },
        }),
      ],
    });
    expect(await view.findByText("true|null")).toBeTruthy();
  });
});
