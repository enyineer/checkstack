import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderPlugin } from "@checkstack/test-utils-frontend";
import type { JobSummaryDto } from "@checkstack/queue-common";
import { JobsTableBody } from "./JobsTable";

afterEach(() => cleanup());

const job = (over: Partial<JobSummaryDto> = {}): JobSummaryDto => ({
  id: "j1",
  label: "Check that satellites are online",
  state: "pending",
  enqueuedAt: new Date("2026-01-01T10:00:00Z"),
  attempts: 1,
  ...over,
});

const render = ({
  state,
  items,
}: {
  state: "pending" | "failed" | "scheduled";
  items: JobSummaryDto[];
}) =>
  renderPlugin({
    ui: (
      <JobsTableBody
        data={{ items, total: items.length, hasMore: false }}
        state={state}
        page={1}
        onPageChange={() => {}}
      />
    ),
  });

describe("JobsTableBody", () => {
  it("names a job by what it does, in the Name column", async () => {
    const view = await render({ state: "pending", items: [job()] });
    expect(view.getAllByText("Check that satellites are online").length).toBeGreaterThan(0);
    expect(view.queryByRole("columnheader", { name: "Name" })).not.toBeNull();
    expect(view.queryByRole("columnheader", { name: "Job" })).toBeNull();
  });

  it("shows the state of a pending job in the Status column", async () => {
    const view = await render({ state: "pending", items: [job()] });
    expect(view.queryByRole("columnheader", { name: "Status" })).not.toBeNull();
    expect(view.getAllByText("Waiting").length).toBeGreaterThan(0);
  });

  it("shows why a failed job failed under its name", async () => {
    const view = await render({
      state: "failed",
      items: [job({ state: "failed", failedReason: "connection refused" })],
    });
    const [reason] = view.getAllByText("connection refused");
    // The line under a name does not wrap by itself: a long error (one long URL)
    // would be cut in the middle of a word.
    expect(reason?.className).toContain("whitespace-normal");
    expect(reason?.className).toContain("[overflow-wrap:anywhere]");
    expect(view.queryByRole("columnheader", { name: "Finished" })).not.toBeNull();
  });

  it("has no Tries column for the recurring schedule", async () => {
    const view = await render({
      state: "scheduled",
      items: [job({ state: "scheduled", nextRunAt: new Date("2026-01-01T11:00:00Z") })],
    });
    expect(view.queryByRole("columnheader", { name: "Tries" })).toBeNull();
    expect(view.queryByRole("columnheader", { name: "Next run" })).not.toBeNull();
  });

  it("never says that a coming run was just now", async () => {
    const view = await render({
      state: "scheduled",
      items: [job({ state: "scheduled", nextRunAt: new Date(Date.now() + 5000) })],
    });
    expect(view.queryByText("just now")).toBeNull();
    expect(view.getAllByText("now").length).toBeGreaterThan(0);
  });
});
