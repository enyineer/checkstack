import { describe, expect, it } from "bun:test";
import {
  decideCallClaim,
  deferredJobId,
  GATE_MAX_ATTEMPTS,
  type GateInput,
} from "./job-gate";

const base: GateInput = {
  usesPlatformSpeech: true,
  ttsReady: true,
  flowListens: false,
  sttWanted: false,
  sttReady: false,
  attempt: 0,
};

describe("decideCallClaim", () => {
  it("a ready pod runs the call", () => {
    expect(decideCallClaim(base)).toEqual({ action: "run" });
  });
  it("a pod whose TTS engine is still installing defers", () => {
    expect(decideCallClaim({ ...base, ttsReady: false })).toMatchObject({
      action: "defer",
      nextAttempt: 1,
    });
  });
  it("listen steps need speech recognition only when it is wanted cluster-wide", () => {
    expect(
      decideCallClaim({ ...base, flowListens: true, sttWanted: false }),
    ).toEqual({ action: "run" });
    expect(
      decideCallClaim({
        ...base,
        flowListens: true,
        sttWanted: true,
        sttReady: false,
      }),
    ).toMatchObject({ action: "defer" });
    expect(
      decideCallClaim({
        ...base,
        flowListens: true,
        sttWanted: true,
        sttReady: true,
      }),
    ).toEqual({ action: "run" });
  });
  it("a provider with its own speech (Twilio) never waits for local engines", () => {
    expect(
      decideCallClaim({ ...base, usesPlatformSpeech: false, ttsReady: false }),
    ).toEqual({ action: "run" });
  });
  it("gives up deferring after the maximum and runs the call (it then fails with a clear reason)", () => {
    expect(
      decideCallClaim({ ...base, ttsReady: false, attempt: GATE_MAX_ATTEMPTS }),
    ).toEqual({ action: "run" });
  });
  it("deferred attempts get distinct job ids", () => {
    expect(deferredJobId({ callId: "c1", attempt: 2 })).toBe("c1~2");
  });
});
