import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";
import { adminPersona, renderPlugin } from "@checkstack/test-utils-frontend";
import type {
  SpeechLibrary,
  SpeechLibraryEntryStatus,
  SpeechLibraryPod,
} from "@checkstack/voice-common";
import { evaluateSpeechReadiness } from "@checkstack/voice-common";
import {
  activationBlockReason,
  SpeechRequirementStepView,
} from "./SpeechRequirementStep";

afterEach(cleanup);

const pod = (over: Partial<SpeechLibraryPod> = {}): SpeechLibraryPod => ({
  label: "pod-a",
  thisServer: true,
  state: "ready",
  meetsRequirements: true,
  requirementIssues: [],
  ...over,
});

const flite = (
  over: Partial<SpeechLibraryEntryStatus> = {},
  licenses = [{ spdx: "MIT", scope: "engine" }],
): SpeechLibraryEntryStatus => ({
  meta: {
    id: "flite",
    name: "Flite (CMU)",
    kind: "tts",
    setup: "install",
    summary: "Small, fast text to speech.",
    requirements: {
      cpuCores: 1,
      ramMb: 128,
      diskMb: 60,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency: "fast",
    languages: { kind: "tags", tags: ["en"] },
    cost: "Free",
    privacy: "local",
    pros: [],
    cons: [],
    licenses,
    installOnRequest: true,
    licenseNotice: "License notice text",
  },
  connection: null,
  installed: false,
  configured: false,
  installedAt: null,
  licenseAcknowledgedAt: null,
  licenseAcknowledgedBy: null,
  settings: null,
  pods: [],
  downloadBytes: 13_700_000,
  onlyWithProviderName: null,
  packs: [],
  variants: [],
  voices: [],
  speedRange: null,
  speed: 1,
  speedByLanguage: {},
  files: [],
  ...over,
});

const kokoro = (): SpeechLibraryEntryStatus => {
  const base = flite();
  return {
    ...base,
    meta: {
      ...base.meta,
      id: "kokoro",
      name: "Kokoro",
      summary:
        "Natural sounding voices that run on your own CPU, with no account and no GPU.",
      requirements: {
        cpuCores: 2,
        recommendedCpuCores: 4,
        ramMb: 1200,
        diskMb: 110,
        gpu: "none",
        arches: ["x64", "arm64"],
      },
    },
    downloadBytes: 95_000_000,
    onlyWithProviderName: null,
  };
};

const library = (
  entries: SpeechLibraryEntryStatus[],
  recommendedVoiceId = "flite",
): SpeechLibrary => ({
  entries,
  storage: { state: "ready" },
  preferences: {
    tts: { default: null, byLocale: {} },
    stt: { default: null, byLocale: {} },
  },
  recommendedVoiceId,
  recommendedRecognitionId: null,
});

const view = async (
  entries: SpeechLibraryEntryStatus[],
  onInstall = mock(() => {}),
  recommended = "flite",
) => {
  const utils = await renderPlugin({
    as: adminPersona(),
    ui: (
    <SpeechRequirementStepView
      library={library(entries, recommended)}
      canManage
      busy={false}
      onInstall={onInstall}
    />
    ),
  });
  return { ...utils, onInstall };
};

describe("SpeechRequirementStepView", () => {
  it("no engine: marks the step Required, recommends Kokoro with its RAM need, installs it with one click and links to the library", async () => {
    const { getByTestId, getByText, getByRole, onInstall } = await view(
      [kokoro(), flite()],
      undefined,
      "kokoro",
    );
    expect(getByTestId("install-voice-step").getAttribute("data-state")).toBe(
      "no_engine",
    );
    expect(getByText("Required")).toBeTruthy();
    expect(getByText("Kokoro")).toBeTruthy();
    expect(
      getByText(/Natural sounding voices that run on your own CPU/),
    ).toBeTruthy();
    expect(getByText(/about 1\.2 GB RAM/)).toBeTruthy();
    expect(
      getByRole("link", {
        name: "Voices",
      }).getAttribute("href"),
    ).toBe("/settings/voice/speech");
    fireEvent.click(getByRole("button", { name: /Install/ }));
    expect(onInstall).toHaveBeenCalledWith({
      entryId: "kokoro",
      acknowledgeLicense: false,
    });
  });

  it("an entry with a non-permissive library license asks for the acknowledgement before installing", async () => {
    const { getByRole, getByText, onInstall } = await view([
      flite({}, [{ spdx: "LGPL-2.1-or-later", scope: "alsa-lib" }]),
    ]);
    fireEvent.click(getByRole("button", { name: /Install/ }));
    expect(onInstall).not.toHaveBeenCalled();
    expect(getByText("License notice text")).toBeTruthy();
  });

  it("installing: shows the per-server progress and no install button", async () => {
    const { getByTestId, queryByRole, getByText } = await view([
      flite({
        installed: true,
        configured: true,
        pods: [pod({ state: "installing", progress: 0.4 })],
      }),
    ]);
    expect(getByTestId("install-voice-step").getAttribute("data-state")).toBe(
      "installing",
    );
    expect(getByText("Installing 40%")).toBeTruthy();
    expect(queryByRole("button", { name: /Install/ })).toBeNull();
  });

  it("failed: shows the reason and offers a retry", async () => {
    const { getByTestId, getAllByText, getByRole, onInstall } = await view([
      flite({
        installed: true,
        configured: true,
        pods: [pod({ state: "failed", reason: "checksum mismatch" })],
      }),
    ]);
    expect(getByTestId("install-voice-step").getAttribute("data-state")).toBe(
      "failed",
    );
    expect(getAllByText(/checksum mismatch/).length).toBeGreaterThan(0);
    fireEvent.click(getByRole("button", { name: /Install/ }));
    expect(onInstall).toHaveBeenCalledWith({
      entryId: "flite",
      acknowledgeLicense: false,
    });
  });

  it("ready: shows Ready on the server and no install button", async () => {
    const { getByTestId, getAllByText, queryByRole, queryByText } = await view([
      flite({ installed: true, configured: true, pods: [pod()] }),
    ]);
    expect(getByTestId("install-voice-step").getAttribute("data-state")).toBe(
      "ready_local",
    );
    expect(getByTestId("install-voice-ready").textContent).toContain("ready");
    expect(getAllByText("Ready").length).toBe(2); // the step badge and the server badge
    expect(queryByText("Required")).toBeNull();
    expect(queryByRole("button", { name: /Install/ })).toBeNull();
  });
});

describe("activationBlockReason", () => {
  const readinessOf = (entries: SpeechLibraryEntryStatus[]) =>
    evaluateSpeechReadiness({ entries });
  it("explains each blocked state and is silent when ready", async () => {
    expect(activationBlockReason({ readiness: undefined })).toContain(
      "Checking",
    );
    expect(
      activationBlockReason({ readiness: readinessOf([flite()]) }),
    ).toContain("Install a voice first");
    expect(
      activationBlockReason({
        readiness: readinessOf([
          flite({ installed: true, pods: [pod({ state: "installing" })] }),
        ]),
      }),
    ).toContain("finish installing");
    expect(
      activationBlockReason({
        readiness: readinessOf([flite({ installed: true, pods: [pod()] })]),
      }),
    ).toBeUndefined();
  });
});
