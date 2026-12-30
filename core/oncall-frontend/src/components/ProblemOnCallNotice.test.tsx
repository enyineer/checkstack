import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import type { OnCallResult } from "@checkstack/oncall-common";
import type { ProblemDetail } from "@checkstack/problems-common";
import { OncallApi } from "../api";
import oncallPlugin from "../index";
import { ProblemOnCallNotice } from "./ProblemOnCallNotice";

afterEach(() => cleanup());

const problem = (extra: Partial<ProblemDetail> = {}) =>
  ({
    id: "p1",
    kindId: "healthcheck.check-failing",
    systemId: "sys-1",
    severity: "warning",
    state: "open",
    ...extra,
  }) as ProblemDetail;

const onCall: OnCallResult = {
  attached: true,
  source: null,
  schedule: null,
  policy: {
    id: "pol",
    name: "Standard",
    minSeverity: "error",
    problemKindIds: null,
  },
  at: new Date(),
  current: [],
  next: [],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
};

const render = ({
  shown = problem(),
  alertedFor = [] as string[],
}: { shown?: ProblemDetail; alertedFor?: string[] } = {}) =>
  renderPlugin({
    plugin: oncallPlugin,
    ui: <ProblemOnCallNotice problem={shown} />,
    apis: [
      mockApi(OncallApi, {
        whoIsOnCallForSystem: async () => onCall,
        listPages: async () =>
          alertedFor.map((problemId) => ({ problemId }) as never),
      }),
    ],
  });

const settled = (view: Awaited<ReturnType<typeof render>>) =>
  waitFor(() => expect(view.calls.length).toBeGreaterThanOrEqual(2));

describe("why nobody was alerted, on the problem page", () => {
  it("says the policy only alerts for critical problems", async () => {
    const view = await render();
    expect(
      await view.findByText(
        "On-call is not alerted: this policy only alerts for critical problems.",
      ),
    ).toBeTruthy();
  });

  it("says nothing for a problem that alerts", async () => {
    const view = await render({ shown: problem({ severity: "critical" }) });
    await settled(view);
    expect(view.queryByTestId("oncall-skip-notice")).toBeNull();
  });

  it("says nothing when an alert was raised for the problem after all", async () => {
    const view = await render({ alertedFor: ["p1"] });
    await settled(view);
    expect(view.queryByTestId("oncall-skip-notice")).toBeNull();
  });

  it("asks nothing about a problem that is over", async () => {
    const view = await render({ shown: problem({ state: "closed" }) });
    expect(view.queryByTestId("oncall-skip-notice")).toBeNull();
    expect(view.calls).toEqual([]);
  });
});
