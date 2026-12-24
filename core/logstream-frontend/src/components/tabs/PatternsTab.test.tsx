import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { LogstreamApi, logstreamAccess, type LogPattern } from "@checkstack/logstream-common";
import { PatternsTab } from "./PatternsTab";

afterEach(() => cleanup());

const pattern = {
  id: "pattern-1",
  streamId: "stream-1",
  template: "payment failed for <*>",
  tokenCount: 4,
  firstSeenAt: new Date("2026-12-01T00:00:00Z"),
  lastSeenAt: new Date("2026-12-16T00:00:00Z"),
  sampleBody: "payment failed for 42",
  totalCount: 1200,
  severityMax: 17,
  band: "error",
  origin: "mined",
  hidden: false,
  mute: null,
} satisfies LogPattern;

const render = ({ hidden }: { hidden: boolean }) =>
  renderPlugin({
    ui: <PatternsTab streamId="stream-1" streamName="Prod logs" onExplorePattern={() => {}} />,
    as: userPersona({
      rules: [logstreamAccess.read.qualifiedId, logstreamAccess.manage.qualifiedId],
    }),
    apis: [
      mockApi(LogstreamApi, {
        listPatterns: async () => [{ ...pattern, hidden }],
        setPatternHidden: async (input) => ({ ...pattern, hidden: input.hidden }),
      }),
    ],
  });

describe("PatternsTab: stop storing (DEF-11)", () => {
  it("asks first, and sends nothing before the answer", async () => {
    const view = await render({ hidden: false });
    const sent = () => view.calls.filter((call) => call.procedure === "setPatternHidden");
    fireEvent.click(await view.findByRole("button", { name: /^More actions/ }));
    fireEvent.click(await view.findByRole("menuitem", { name: "Stop storing" }));
    expect(await view.findByText("Stop storing lines like this?")).toBeTruthy();
    expect(sent()).toEqual([]);
    fireEvent.click(view.getByRole("button", { name: "Stop storing" }));
    await waitFor(() =>
      expect(sent().map((call) => call.input)).toEqual([
        { streamId: "stream-1", patternId: "pattern-1", hidden: true },
      ]),
    );
  });
});
