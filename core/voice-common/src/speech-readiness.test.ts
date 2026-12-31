import { describe, expect, it } from "bun:test";
import type {
  SpeechLibraryEntryStatus,
  SpeechLibraryPod,
} from "./speech-library";
import {
  evaluateSpeechReadiness,
  evaluateSpeechUninstall,
  INSTALL_VOICE_MESSAGE,
} from "./speech-readiness";

const pod = (over: Partial<SpeechLibraryPod> = {}): SpeechLibraryPod => ({
  label: "pod-a",
  thisServer: true,
  state: "ready",
  meetsRequirements: true,
  requirementIssues: [],
  ...over,
});

const entry = (
  id: string,
  over: Partial<Omit<SpeechLibraryEntryStatus, "meta">> & {
    meta?: Partial<SpeechLibraryEntryStatus["meta"]>;
  } = {},
): SpeechLibraryEntryStatus => {
  const { meta, ...rest } = over;
  return {
    meta: {
      id,
      name: id,
      kind: "tts",
      setup: "install",
      summary: "s",
      requirements: {
        cpuCores: 1,
        ramMb: 1,
        diskMb: 1,
        gpu: "none",
        arches: ["x64"],
      },
      latency: "fast",
      languages: { kind: "tags", tags: ["en"] },
      cost: "Free",
      privacy: "local",
      pros: [],
      cons: [],
      licenses: [{ spdx: "MIT", scope: "engine" }],
      installOnRequest: true,
      ...meta,
    },
    installed: false,
    configured: false,
    connection: null,
    installedAt: null,
    licenseAcknowledgedAt: null,
    licenseAcknowledgedBy: null,
    settings: null,
    pods: [],
    downloadBytes: 1,
    onlyWithProviderName: null,
    packs: [],
    variants: [],
    voices: [],
    speedRange: null,
    speed: 1,
    speedByLanguage: {},
    files: [],
    ...rest,
  };
};

const installed = (id: string, pods: SpeechLibraryPod[]) =>
  entry(id, { installed: true, configured: true, pods });
const remote = (id: string, configured: boolean) =>
  entry(id, {
    meta: { setup: id === "openai" ? "cloud" : "self-hosted", kind: "both" },
    configured,
    installed: configured,
  });

describe("evaluateSpeechReadiness", () => {
  it("blocks with an actionable message when no engine is installed or connected", () => {
    const result = evaluateSpeechReadiness({
      entries: [entry("flite"), remote("srv", false)],
    });
    expect(result.state).toBe("no_engine");
    expect(result.canActivate).toBe(false);
    expect(result.message).toBe(INSTALL_VOICE_MESSAGE);
    expect(result.message).toContain(
      "Calls have no voice yet. Install one first",
    );
  });

  it("blocks while an install is running, and while a server has not reported yet", () => {
    const running = evaluateSpeechReadiness({
      entries: [
        installed("flite", [pod({ state: "installing", progress: 0.4 })]),
      ],
    });
    expect(running).toMatchObject({
      state: "installing",
      canActivate: false,
      installingEntryIds: ["flite"],
    });
    const waiting = evaluateSpeechReadiness({
      entries: [installed("flite", [])],
    });
    expect(waiting.state).toBe("installing");
    const pendingReconcile = evaluateSpeechReadiness({
      entries: [installed("flite", [pod({ state: "not_installed" })])],
    });
    expect(pendingReconcile.state).toBe("installing");
  });

  it("blocks a failed install and says why", () => {
    const result = evaluateSpeechReadiness({
      entries: [
        installed("flite", [
          pod({ state: "failed", reason: "checksum mismatch" }),
        ]),
      ],
    });
    expect(result.state).toBe("failed");
    expect(result.canActivate).toBe(false);
    expect(result.failed).toEqual([
      { entryId: "flite", name: "flite", reason: "checksum mismatch" },
    ]);
    expect(result.message).toContain("checksum mismatch");
  });

  it("allows a local engine that is Ready on a server, even when another server failed", () => {
    const result = evaluateSpeechReadiness({
      entries: [
        installed("flite", [
          pod({ label: "a" }),
          pod({ label: "b", state: "failed", reason: "x" }),
        ]),
      ],
    });
    expect(result).toMatchObject({
      state: "ready_local",
      canActivate: true,
      readyEntryIds: ["flite"],
    });
  });

  it("allows a saved remote connection (self-hosted or cloud)", () => {
    expect(
      evaluateSpeechReadiness({ entries: [remote("srv", true)] }),
    ).toMatchObject({
      state: "ready_remote",
      canActivate: true,
      readyEntryIds: ["srv"],
    });
    expect(
      evaluateSpeechReadiness({ entries: [remote("openai", true)] }).state,
    ).toBe("ready_remote");
  });

  it("does not count speech recognition or the Twilio native entry as a voice", () => {
    const whisper = installed("whisper-cpp", [pod()]);
    const stt = { ...whisper, meta: { ...whisper.meta, kind: "stt" as const } };
    const twilio = entry("twilio-native", {
      meta: { kind: "both", setup: "provider-native" },
      configured: true,
      installed: true,
    });
    expect(evaluateSpeechReadiness({ entries: [stt, twilio] }).state).toBe(
      "no_engine",
    );
  });

  it("prefers ready over installing over failed", () => {
    const result = evaluateSpeechReadiness({
      entries: [
        installed("a", [pod({ state: "failed", reason: "boom" })]),
        installed("b", [pod({ state: "installing" })]),
        remote("srv", true),
      ],
    });
    expect(result.state).toBe("ready_remote");
    expect(
      evaluateSpeechReadiness({
        entries: [
          installed("a", [pod({ state: "failed", reason: "boom" })]),
          installed("b", [pod({ state: "installing" })]),
        ],
      }).state,
    ).toBe("installing");
  });
});

describe("evaluateSpeechUninstall", () => {
  const flite = installed("flite", [pod()]);

  it("blocks removing the last ready engine while a platform-speech provider is active", () => {
    const decision = evaluateSpeechUninstall({
      entries: [flite],
      entryId: "flite",
      activeProviderUsesPlatformSpeech: true,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.message).toContain("is the only working voice");
  });

  it("allows it when another engine can still speak", () => {
    expect(
      evaluateSpeechUninstall({
        entries: [flite, remote("srv", true)],
        entryId: "flite",
        activeProviderUsesPlatformSpeech: true,
      }),
    ).toEqual({ allowed: true });
  });

  it("allows it when no provider that uses platform speech is active", () => {
    expect(
      evaluateSpeechUninstall({
        entries: [flite],
        entryId: "flite",
        activeProviderUsesPlatformSpeech: false,
      }),
    ).toEqual({ allowed: true });
  });

  it("allows removing a failed or installing entry, a recognition engine, and an unknown id", () => {
    const failed = installed("flite", [pod({ state: "failed", reason: "x" })]);
    expect(
      evaluateSpeechUninstall({
        entries: [failed],
        entryId: "flite",
        activeProviderUsesPlatformSpeech: true,
      }).allowed,
    ).toBe(true);
    expect(
      evaluateSpeechUninstall({
        entries: [flite],
        entryId: "nope",
        activeProviderUsesPlatformSpeech: true,
      }).allowed,
    ).toBe(true);
  });

  it("blocks removing the last saved connection too", () => {
    expect(
      evaluateSpeechUninstall({
        entries: [remote("srv", true)],
        entryId: "srv",
        activeProviderUsesPlatformSpeech: true,
      }).allowed,
    ).toBe(false);
  });
});
