import { describe, expect, it } from "bun:test";
import { SECRET_CLEAR_SENTINEL } from "@checkstack/common";
import { DEFAULT_TEAM_CHANNEL_SCHEDULE } from "@checkstack/notification-common";
import {
  activeStep,
  addressChanged,
  createDirty,
  nextCodeAt,
  pickedAddress,
  primaryAction,
  resendLabel,
  resendRemainingSeconds,
  saveSummary,
  scheduleChanged,
  sectionHint,
  setupIssues,
  teamChannelKeptSecrets,
  stepPosition,
  TEAM_CHANNEL_CODE_COOLDOWN_MS,
  type TeamChannelProgress,
} from "./teamChannelSetup.logic";

const progress = (overrides: Partial<TeamChannelProgress> = {}): TeamChannelProgress => ({
  mode: "create",
  typeChosen: false,
  created: false,
  codeSent: false,
  verified: false,
  ...overrides,
});

describe("activeStep", () => {
  it("walks type, destination, verify, delivery", () => {
    expect(activeStep({ progress: progress() })).toBe("type");
    expect(activeStep({ progress: progress({ typeChosen: true }) })).toBe("destination");
    expect(activeStep({ progress: progress({ typeChosen: true, created: true }) })).toBe("verify");
    expect(
      activeStep({ progress: progress({ typeChosen: true, created: true, verified: true }) }),
    ).toBe("delivery");
  });
});

describe("stepPosition", () => {
  it("numbers the step for the save bar", () => {
    expect(stepPosition({ progress: progress() })).toBe("Step 1 of 4: Type");
    expect(stepPosition({ progress: progress({ typeChosen: true, created: true }) })).toBe(
      "Step 3 of 4: Verify",
    );
  });
});

describe("sectionHint", () => {
  const hint = (section: "destination" | "verify" | "delivery", p: TeamChannelProgress) =>
    sectionHint({ progress: p, section, destinationSummary: "#ops (Slack)" });

  it("locks the later sections until the earlier step is done", () => {
    expect(hint("destination", progress())).toBe("Choose a type first");
    expect(hint("verify", progress())).toBe("Send the code first");
    expect(hint("verify", progress({ typeChosen: true }))).toBe("Send the code first");
    expect(hint("delivery", progress({ typeChosen: true }))).toBe(
      "Available after the channel is verified",
    );
    expect(hint("delivery", progress({ typeChosen: true, created: true }))).toBe(
      "Available after the channel is verified",
    );
  });

  it("fixes the destination once the channel was added", () => {
    expect(hint("destination", progress({ typeChosen: true }))).toBeUndefined();
    expect(hint("destination", progress({ typeChosen: true, created: true }))).toBe("#ops (Slack)");
  });

  it("opens everything for an existing channel", () => {
    const edit = progress({ mode: "edit", typeChosen: true, created: true });
    expect(hint("destination", edit)).toBeUndefined();
    expect(hint("verify", edit)).toBeUndefined();
    expect(hint("delivery", edit)).toBeUndefined();
  });
});

describe("primaryAction", () => {
  const act = (p: TeamChannelProgress, draftDirty = false, addressTouched = false) =>
    primaryAction({ progress: p, draftDirty, addressTouched });

  it("create: Send code, Confirm channel, Save", () => {
    const typed = progress({ typeChosen: true });
    expect(act(typed)).toEqual({ kind: "create", label: "Send code" });
    expect(act({ ...typed, created: true })).toEqual({ kind: "send-code", label: "Send code" });
    expect(act({ ...typed, created: true, codeSent: true })).toEqual({
      kind: "confirm",
      label: "Confirm channel",
    });
    expect(act({ ...typed, created: true, verified: true })).toEqual({ kind: "save", label: "Save" });
  });

  it("edit: save changes first, a new address also sends a code", () => {
    const edit = progress({ mode: "edit", typeChosen: true, created: true, verified: true });
    expect(act(edit, true)).toEqual({ kind: "save", label: "Save" });
    expect(act(edit, true, true)).toEqual({ kind: "save", label: "Save and send code" });
  });

  it("edit: an unconfirmed channel without changes sends or confirms the code", () => {
    const edit = progress({ mode: "edit", typeChosen: true, created: true });
    expect(act(edit).kind).toBe("send-code");
    expect(act({ ...edit, codeSent: true }).kind).toBe("confirm");
    expect(act({ ...edit, verified: true }).kind).toBe("save");
  });
});

describe("setupIssues", () => {
  const base = {
    name: "#ops",
    addressIssues: [],
    addressTouched: false,
    code: "",
    scheduleProblem: undefined,
  };

  it("create: the name and the address block adding the channel", () => {
    const p = progress({ typeChosen: true });
    const action = primaryAction({ progress: p, draftDirty: false, addressTouched: false });
    const addressIssues = [
      { section: "destination" as const, anchor: "tc-address-channelId", message: "Channel id is required" },
    ];
    expect(setupIssues({ ...base, progress: p, action, name: " ", addressIssues }).map((i) => i.message)).toEqual([
      "Enter a name.",
      "Channel id is required",
    ]);
    expect(setupIssues({ ...base, progress: p, action })).toEqual([]);
  });

  it("the code blocks Confirm channel only while it is empty", () => {
    const p = progress({ typeChosen: true, created: true, codeSent: true });
    const action = primaryAction({ progress: p, draftDirty: false, addressTouched: false });
    expect(setupIssues({ ...base, progress: p, action }).map((i) => i.message)).toEqual(["Enter the code."]);
    expect(setupIssues({ ...base, progress: p, action, code: "123456" })).toEqual([]);
  });

  it("does not ask for the name again once the channel exists", () => {
    const p = progress({ typeChosen: true, created: true, codeSent: true });
    const action = primaryAction({ progress: p, draftDirty: false, addressTouched: false });
    expect(setupIssues({ ...base, progress: p, action, name: "", code: "1" })).toEqual([]);
  });

  it("edit: an untouched address is never validated, a touched one is", () => {
    const p = progress({ mode: "edit", typeChosen: true, created: true, verified: true });
    const action = primaryAction({ progress: p, draftDirty: true, addressTouched: false });
    const addressIssues = [
      { section: "destination" as const, anchor: "tc-address-url", message: "URL is required" },
    ];
    expect(setupIssues({ ...base, progress: p, action, addressIssues })).toEqual([]);
    const touched = primaryAction({ progress: p, draftDirty: true, addressTouched: true });
    expect(
      setupIssues({ ...base, progress: p, action: touched, addressTouched: true, addressIssues }),
    ).toHaveLength(1);
  });

  it("a bad quiet-hours window blocks saving", () => {
    const p = progress({ typeChosen: true, created: true, verified: true });
    const action = primaryAction({ progress: p, draftDirty: false, addressTouched: false });
    const issues = setupIssues({
      ...base,
      progress: p,
      action,
      scheduleProblem: "Quiet hours need different start and end times.",
    });
    expect(issues.map((i) => i.section)).toEqual(["delivery"]);
  });
});

describe("saveSummary", () => {
  it("says what each action does", () => {
    expect(
      saveSummary({ action: { kind: "create", label: "Send code" }, typeLabel: "Slack", name: "#ops" }),
    ).toBe("Adds #ops (Slack) to the team and sends it a 6-digit code.");
    expect(
      saveSummary({ action: { kind: "confirm", label: "Confirm channel" }, typeLabel: "Slack", name: "" }),
    ).toContain("the channel receives the team's alerts");
    expect(
      saveSummary({ action: { kind: "save", label: "Save and send code" }, typeLabel: undefined, name: "#ops" }),
    ).toContain("sends a code to its new address");
  });
});

describe("resending a code", () => {
  const result = (status: "sent" | "rate-limited" | "failed") =>
    status === "sent"
      ? ({ status, challengeId: "c", expiresAt: new Date(0) } as const)
      : status === "rate-limited"
        ? ({ status, retryAfterMs: 12_000 } as const)
        : ({ status, error: "boom" } as const);

  it("waits a cooldown after a sent code, the server's time when limited, none on failure", () => {
    expect(nextCodeAt({ result: result("sent"), now: 1000 })).toBe(1000 + TEAM_CHANNEL_CODE_COOLDOWN_MS);
    expect(nextCodeAt({ result: result("rate-limited"), now: 1000 })).toBe(13_000);
    expect(nextCodeAt({ result: result("failed"), now: 1000 })).toBe(1000);
  });

  it("counts whole seconds down and labels the button", () => {
    expect(resendRemainingSeconds({ now: 0, availableAt: undefined })).toBe(0);
    expect(resendRemainingSeconds({ now: 0, availableAt: 1500 })).toBe(2);
    expect(resendRemainingSeconds({ now: 2000, availableAt: 1500 })).toBe(0);
    expect(resendLabel({ remainingSeconds: 24 })).toBe("Send again in 24 s");
    expect(resendLabel({ remainingSeconds: 0 })).toBe("Send again");
  });
});

describe("dirty state", () => {
  it("detects a changed schedule and address", () => {
    expect(scheduleChanged({ schedule: DEFAULT_TEAM_CHANNEL_SCHEDULE })).toBe(false);
    expect(scheduleChanged({ schedule: { ...DEFAULT_TEAM_CHANNEL_SCHEDULE, mode: "daily" } })).toBe(true);
    expect(addressChanged({ initial: { a: 1 }, value: { a: 1 } })).toBe(false);
    expect(addressChanged({ initial: { a: 1 }, value: { a: 2 } })).toBe(true);
  });

  it("create: asks before leaving typed input, then while the code waits, then for the delivery", () => {
    const dirty = (p: TeamChannelProgress, extra: Partial<Parameters<typeof createDirty>[0]> = {}) =>
      createDirty({ progress: p, name: "", addressDirty: false, scheduleDirty: false, ...extra });
    expect(dirty(progress())).toBe(false);
    expect(dirty(progress({ typeChosen: true }))).toBe(false);
    expect(dirty(progress({ typeChosen: true }), { name: "#ops" })).toBe(true);
    expect(dirty(progress({ typeChosen: true }), { addressDirty: true })).toBe(true);
    expect(dirty(progress({ typeChosen: true, created: true }))).toBe(true);
    expect(dirty(progress({ typeChosen: true, created: true, verified: true }))).toBe(false);
    expect(
      dirty(progress({ typeChosen: true, created: true, verified: true }), { scheduleDirty: true }),
    ).toBe(true);
  });
});

describe("teamChannelKeptSecrets", () => {
  it("keeps only the secrets the channel stores", () => {
    expect(
      teamChannelKeptSecrets({ mode: "edit", channel: { storedAddressSecretFields: ["token"] } }),
    ).toEqual(["token"]);
  });
  it("leaves a secret that was never saved empty, and keeps none on create", () => {
    expect(teamChannelKeptSecrets({ mode: "edit", channel: { storedAddressSecretFields: [] } })).toEqual([]);
    expect(
      teamChannelKeptSecrets({ mode: "create", channel: { storedAddressSecretFields: ["token"] } }),
    ).toEqual([]);
  });
});

describe("pickedAddress", () => {
  it("removes the stored webhook URL of the destination it replaces", () => {
    expect(pickedAddress({ picked: { channelId: "C1" }, keptSecrets: ["webhookUrl"] })).toEqual({
      channelId: "C1",
      webhookUrl: SECRET_CLEAR_SENTINEL,
    });
  });

  it("is the picked address when nothing is stored", () => {
    expect(pickedAddress({ picked: { url: "https://x" }, keptSecrets: [] })).toEqual({ url: "https://x" });
    expect(pickedAddress({ picked: { url: "https://x" }, keptSecrets: ["url"] })).toEqual({ url: "https://x" });
  });
});
