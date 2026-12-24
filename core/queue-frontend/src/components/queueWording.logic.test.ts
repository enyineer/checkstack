import { describe, expect, it } from "bun:test";
import {
  queueNotice,
  queueState,
  queueSwitchNote,
  waitingJobsChipText,
} from "./queueWording.logic";

const base = {
  distributed: false,
  persistent: false,
  recurring: true,
  delay: true,
  priority: true,
};

describe("queueNotice", () => {
  it("warns for any queue that is not shared, whatever its id", () => {
    const notice = queueNotice({ capabilities: base, unavailableReason: undefined });
    expect(notice?.title).toBe("Each server has its own queue");
    expect(notice?.description).toContain("lost when the server restarts");
  });

  it("does not claim jobs are lost for a queue that survives a restart", () => {
    const notice = queueNotice({
      capabilities: { ...base, persistent: true },
      unavailableReason: undefined,
    });
    expect(notice?.description).not.toContain("lost");
  });

  it("says nothing for a shared queue, or while nothing is known", () => {
    expect(
      queueNotice({ capabilities: { ...base, distributed: true }, unavailableReason: undefined }),
    ).toBeUndefined();
    expect(queueNotice({ capabilities: undefined, unavailableReason: undefined })).toBeUndefined();
  });

  it("puts a missing queue first, so there is never a second box", () => {
    const notice = queueNotice({ capabilities: base, unavailableReason: "gone" });
    expect(notice?.tone).toBe("danger");
    expect(notice?.details).toBe("gone");
  });
});

describe("queueState", () => {
  it("is one line: the state and how many jobs wait", () => {
    expect(queueState({ pending: 12, severity: "none" })).toEqual({
      status: "up",
      text: "Working, 12 jobs waiting",
    });
    expect(queueState({ pending: 0, severity: "none" }).text).toBe("Working, no jobs waiting");
    expect(queueState({ pending: 1204, severity: "warning" })).toEqual({
      status: "degraded",
      text: "Running late, 1,204 jobs waiting",
    });
    expect(queueState({ pending: 600, severity: "critical" }).status).toBe("down");
  });
});

describe("waitingJobsChipText", () => {
  it("counts the waiting jobs", () => {
    expect(waitingJobsChipText({ pending: 1204 })).toBe("1,204 jobs waiting");
    expect(waitingJobsChipText({ pending: 1 })).toBe("1 job waiting");
  });
});

describe("queueSwitchNote", () => {
  const memory = { id: "memory", label: "In-memory queue", capabilities: { persistent: false } };
  const redis = { id: "bullmq", label: "BullMQ (Redis)", capabilities: { persistent: true } };

  it("says that waiting jobs move to another queue", () => {
    const note = queueSwitchNote({ from: memory, to: redis });
    expect(note.text).toContain("waiting and scheduled jobs move to the new queue");
    expect(note.loses).toBe(false);
  });

  it("says that waiting jobs are lost on a restart after leaving a lasting queue", () => {
    const note = queueSwitchNote({ from: redis, to: memory });
    expect(note.text).toContain("lost when the server restarts");
    expect(note.loses).toBe(true);
  });

  it("says that jobs are kept when only the settings change", () => {
    expect(queueSwitchNote({ from: redis, to: redis }).text).toContain("are kept");
  });

  it("says that jobs cannot move out of a queue that is gone", () => {
    const note = queueSwitchNote({ from: undefined, to: redis });
    expect(note.text).toContain("cannot be moved");
    expect(note.loses).toBe(true);
  });
});
