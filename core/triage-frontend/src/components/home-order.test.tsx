import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { cleanup, fireEvent } from "@testing-library/react";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import type { TriageTone } from "@checkstack/triage-common";
import { useExpandedRows } from "../hooks/useExpandedRows";
import { buildAttentionRows } from "../logic/attention-rows.logic";
import {
  FIXTURE_NOW,
  makeAcknowledgement,
  makeGroup,
  makeIssue,
  makeIssuesOutput,
  makeSpanning,
} from "../testing/fixtures";
import { HomeVerdictBar } from "./HomeVerdictBar";
import { TriageQueue } from "./TriageQueue";

/**
 * Guard (AI-1): what Home puts first when several things are wrong at once. The
 * day this was found, the only critical incident was one grey line outside the
 * list, a system somebody already had stood on top, and a missed SLO read
 * "Down".
 */
afterEach(() => cleanup());

const data = makeIssuesOutput({
  scope: "catalog.teams",
  scopeInfo: { id: "catalog.teams", label: "My teams", summary: "Showing your teams" },
  spanningIssues: [
    makeSpanning({
      inScope: false,
      title: "Payments are failing",
      systems: [{ id: "x", name: "payments" }],
    }),
  ],
  groups: [
    makeGroup({
      systemId: "handled",
      systemName: "checkout-api",
      acknowledgement: makeAcknowledgement(),
    }),
    makeGroup({
      systemId: "slo",
      systemName: "search",
      status: "degraded",
      worstSeverity: "warn",
      issues: [
        makeIssue({
          kind: "slo",
          kindLabel: "SLO",
          title: "Missed its target",
          severity: "warn",
          tone: "warn",
          status: "degraded",
        }),
      ],
    }),
  ],
  healthy: { count: 3, noData: 0 },
});

const Home = () => {
  const [tone, setTone] = useState<TriageTone | null>(null);
  const rows = buildAttentionRows({ data });
  const expansion = useExpandedRows({ rowCount: 3 });
  return (
    <>
      <HomeVerdictBar
        state="ready"
        data={data}
        rows={rows}
        activeTone={tone}
        onToneChange={setTone}
        systemsHref="/systems"
        slotContext={undefined}
        onRetry={() => {}}
        onShowAll={() => {}}
      />
      <TriageQueue
        data={data}
        rows={rows}
        toneFilter={tone}
        onClearFilter={() => setTone(null)}
        grantedRules={[]}
        now={FIXTURE_NOW}
        expansion={expansion}
      />
    </>
  );
};

describe("Home's order", () => {
  it("puts the critical incident first, then the SLO, and what is handled last", async () => {
    const view = await renderPlugin({ ui: <Home /> });
    const rows = () => [...view.container.querySelectorAll<HTMLElement>("[data-row-id]")];
    expect(rows().map((row) => row.dataset.rowId)).toEqual(["issue:incident:inc-2", "slo"]);

    const [incident, slo] = rows();
    expect(incident.textContent).toContain("Critical");
    expect(incident.textContent).toContain("Payments are failing");
    expect(incident.textContent).toContain("Outside My teams");
    // A missed target is not an outage.
    expect(slo.textContent).toContain("Degraded");
    expect(slo.textContent).not.toContain("Down");

    fireEvent.click(view.getByRole("button", { name: "Being handled (1)" }));
    const handled = rows().at(-1);
    expect(handled?.dataset.rowId).toBe("handled");
    expect(handled?.textContent).toContain("Alex Rivera is handling it, 44 min");
    expect(view.container.textContent).not.toMatch(/Acked|acknowledged by/i);
  });

  it("says it in one sentence, with what lies outside the scope", async () => {
    const view = await renderPlugin({ ui: <Home /> });
    const bar = view.getByRole("group", { name: "Health verdict" });
    expect(bar.textContent).toContain("1 system degraded");
    expect(bar.textContent).toContain("1 more outside My teams");
    expect(bar.textContent).not.toMatch(/\b0\b/);
  });
});
