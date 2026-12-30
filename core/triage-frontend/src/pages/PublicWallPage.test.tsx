import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { TriageApi, type WallSnapshot } from "@checkstack/triage-common";
import { PublicWallPage } from "./PublicWallPage";

afterEach(() => cleanup());

const at = new Date().toISOString();
const snapshot: WallSnapshot = {
  title: "Operations room",
  generatedAt: at,
  window: { from: at, to: at, buckets: 1 },
  kpis: { down: 1, degraded: 0, maintenance: 0, up: 2, nodata: 0 },
  tiles: [],
  truncated: false,
  incomplete: false,
};

describe("a shared wall whose refresh fails", () => {
  it("keeps the last data on screen", async () => {
    globalThis.location.hash = "#token";
    let fail = false;
    let reads = 0;
    const view = await renderPlugin({
      ui: <PublicWallPage />,
      apis: [
        mockApi(TriageApi, {
          getWallLinkSnapshot: async () => {
            reads += 1;
            if (fail) throw new Error("the server is restarting");
            return { state: "ok" as const, snapshot };
          },
        }),
      ],
    });
    await view.findByText("Operations room");
    fail = true;
    await act(() => view.refetchAll());
    await waitFor(() => expect(reads).toBeGreaterThan(1));
    expect(view.getByText("Operations room")).toBeTruthy();
    expect(view.queryByText("Wall unavailable")).toBeNull();
  });
});
