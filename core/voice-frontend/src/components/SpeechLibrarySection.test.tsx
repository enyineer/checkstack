import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { adminPersona, renderPlugin } from "@checkstack/test-utils-frontend";
import type {
  SpeechLibrary,
  SpeechLibraryEntryStatus,
} from "@checkstack/voice-common";
import {
  anyInstalling,
  defaultVariantChoice,
  EntryCard,
  entryLead,
  licenseKindText,
  providerBadgeText,
  groupEntries,
  localeLabel,
  SETUP_LABEL,
  SpeechLibraryView,
  type LibraryHandlers,
} from "./SpeechLibrarySection";
import { speedChoices, speedLabel } from "./SpeedControl";
import { uploadSpeechFile } from "./speech-upload";

afterEach(cleanup);

/** With the providers of the app: the cards link to settings pages. */
const render = (ui: React.ReactElement) =>
  renderPlugin({ ui, as: adminPersona() });

const meta = (
  over: Partial<SpeechLibraryEntryStatus["meta"]>,
): SpeechLibraryEntryStatus["meta"] => ({
  id: "x",
  name: "Engine",
  kind: "tts",
  setup: "install",
  summary: "Summary",
  requirements: {
    cpuCores: 2,
    ramMb: 128,
    diskMb: 60,
    gpu: "none",
    arches: ["x64", "arm64"],
  },
  latency: "fast",
  languages: { kind: "tags", tags: ["en"] },
  cost: "Free",
  privacy: "Audio never leaves your instance.",
  pros: ["small"],
  cons: ["robotic"],
  licenses: [{ spdx: "MIT", scope: "engine" }],
  installOnRequest: true,
  ...over,
});

const entry = (
  over: Partial<SpeechLibraryEntryStatus> & {
    meta: SpeechLibraryEntryStatus["meta"];
  },
): SpeechLibraryEntryStatus => ({
  connection: null,
  installed: false,
  configured: false,
  installedAt: null,
  licenseAcknowledgedAt: null,
  licenseAcknowledgedBy: null,
  settings: null,
  pods: [],
  downloadBytes: 13_000_000,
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

const library = (
  entries: SpeechLibraryEntryStatus[],
  storage: SpeechLibrary["storage"] = { state: "ready" },
): SpeechLibrary => ({
  entries,
  storage,
  preferences: {
    tts: { default: null, byLocale: {} },
    stt: { default: null, byLocale: {} },
  },
  recommendedRecognitionId: null,
  recommendedVoiceId: null,
});

const handlers = (over: Partial<LibraryHandlers> = {}): LibraryHandlers => ({
  canManage: true,
  busy: false,
  onInstall: () => {},
  onUpload: async () => ({ ok: true }),
  onChooseVoice: () => {},
  onSetSpeed: () => {},
  onPreview: async () => ({ ok: false, message: "no preview in tests" }),
  onUninstall: () => {},
  onSave: () => {},
  onTest: () => {},
  secretNames: [],
  testResults: {},
  testing: undefined,
  ...over,
});

const GPL = entry({
  meta: meta({
    id: "espeak-ng",
    name: "espeak-ng",
    licenses: [{ spdx: "GPL-3.0-or-later", scope: "engine" }],
    licenseNotice: "GPL-3.0 notice text",
  }),
});

describe("SpeechLibraryView", () => {
  it("groups the cards into text to speech, speech recognition and both", async () => {
    const lib = library([
      entry({ meta: meta({ id: "a", kind: "tts" }) }),
      entry({ meta: meta({ id: "b", kind: "stt" }) }),
      entry({ meta: meta({ id: "c", kind: "both", setup: "cloud" }) }),
    ]);
    expect(groupEntries({ library: lib }).map((group) => group.id)).toEqual([
      "tts",
      "stt",
      "both",
    ]);
  });

  it("shows requirements, privacy, licenses and a per-server check that passes or fails", async () => {
    const lib = library([
      entry({
        meta: meta({ id: "w", name: "whisper.cpp", kind: "stt" }),
        installed: true,
        pods: [
          {
            label: "pod-a",
            thisServer: true,
            state: "ready",
            meetsRequirements: true,
            requirementIssues: [],
          },
          {
            label: "pod-b",
            thisServer: false,
            state: "installing",
            progress: 0.4,
            meetsRequirements: false,
            requirementIssues: ["Needs 2 CPU cores, this server has 1."],
          },
        ],
      }),
    ]);
    const { getByTestId, getByText, getAllByText } = await render(
        <SpeechLibraryView
          library={lib}
          handlers={handlers()}
          onDefaults={() => {}}
        />,
    );
    expect(getByText("Audio never leaves your instance.")).toBeTruthy();
    expect(getAllByText(/MIT/).length).toBeGreaterThan(0);
    expect(getByTestId("pod-pod-a").getAttribute("data-state")).toBe("ready");
    expect(getByTestId("pod-pod-b").textContent).toContain(
      "Needs 2 CPU cores, this server has 1.",
    );
    expect(getByTestId("pod-pod-b").textContent).toContain("Installing 40%");
  });

  it("installs a permissively licensed entry with one click", async () => {
    const calls: unknown[] = [];
    const { getByRole } = await render(
      <SpeechLibraryView
        library={library([
          entry({ meta: meta({ id: "flite", name: "Flite" }) }),
        ])}
        handlers={handlers({ onInstall: (args) => calls.push(args) })}
        onDefaults={() => {}}
      />,
    );
    fireEvent.click(getByRole("button", { name: /Install/ }));
    expect(calls).toEqual([{ entryId: "flite", acknowledgeLicense: false }]);
  });

  it("a GPL entry shows the notice and installs only after the acknowledgement checkbox", async () => {
    const calls: unknown[] = [];
    const { getByRole, getByText, getByLabelText } = await render(
      <SpeechLibraryView
        library={library([GPL])}
        handlers={handlers({ onInstall: (args) => calls.push(args) })}
        onDefaults={() => {}}
      />,
    );
    fireEvent.click(getByRole("button", { name: /^Install$/ }));
    expect(getByText("GPL-3.0 notice text")).toBeTruthy();
    const confirm = getByRole("button", {
      name: "Install espeak-ng",
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(getByLabelText(/I have read the license notice/));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(calls).toEqual([{ entryId: "espeak-ng", acknowledgeLicense: true }]);
  });

  it("explains that no shared storage is configured, and nothing is changeable without the manage rule", async () => {
    const { getByTestId, getByRole } = await render(
      <SpeechLibraryView
        library={library([entry({ meta: meta({ id: "flite" }) })], {
          state: "unconfigured",
          message: "none",
        })}
        handlers={handlers({ canManage: false })}
        onDefaults={() => {}}
      />,
    );
    expect(getByTestId("storage-note").textContent).toContain(
      "Every server downloads its own copy",
    );
    expect(
      (getByRole("button", { name: /Install/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("a self-hosted entry has a connection form with Test; the cloud entry has a fixed URL", async () => {
    const tests: unknown[] = [];
    const lib = library([
      entry({
        meta: meta({
          id: "srv",
          name: "Server",
          kind: "both",
          setup: "self-hosted",
          installOnRequest: false,
        }),
        configured: true,
        installed: true,
        installedAt: "2026-12-18T00:00:00.000Z",
        settings: {
          baseUrl: "http://gpu:8000/v1",
          model: "",
          voice: "",
          apiKeySecretId: null,
        },
      }),
      entry({
        meta: meta({
          id: "cloud",
          name: "Cloud",
          kind: "both",
          setup: "cloud",
          installOnRequest: false,
        }),
      }),
    ]);
    const { queryByLabelText, getAllByRole } = await render(
      <SpeechLibraryView
        library={lib}
        handlers={handlers({ onTest: (args) => tests.push(args) })}
        onDefaults={() => {}}
      />,
    );
    expect(
      queryByLabelText("Server address", { selector: "#vc-cloud-url" }),
    ).toBeNull();
    const buttons = getAllByRole("button", {
      name: "Test",
    }) as HTMLButtonElement[];
    fireEvent.click(buttons[0]!);
    expect(tests).toEqual([
      {
        entryId: "srv",
        baseUrl: "http://gpu:8000/v1",
        model: "",
        voice: "",
        apiKeySecretId: null,
      },
    ]);
  });

  it("polls while a server is installing", async () => {
    expect(anyInstalling({ library: undefined })).toBe(false);
    expect(
      anyInstalling({
        library: library([
          entry({
            meta: meta({}),
            pods: [
              {
                label: "p",
                thisServer: true,
                state: "installing",
                meetsRequirements: true,
                requirementIssues: [],
              },
            ],
          }),
        ]),
      }),
    ).toBe(true);
  });

  it("uses no animation classes (low-power safe)", async () => {
    const { container } = await render(
      <SpeechLibraryView
        library={library([GPL])}
        handlers={handlers()}
        onDefaults={() => {}}
      />,
    );
    expect(container.innerHTML).not.toMatch(/animate-(spin|pulse|bounce)/);
  });
});

const WHISPER = (over: Partial<SpeechLibraryEntryStatus> = {}) =>
  entry({
    meta: meta({ id: "whisper-cpp", name: "whisper.cpp", kind: "stt" }),
    packs: [],
    variants: [
      {
        id: "whisper-small.en",
        label: "Whisper small",
        description: "Accurate",
        sizeBytes: 487_614_201,
        selected: false,
        recommended: false,
        languages: null,
        requires: [],
        notice: null,
        licenseNotice: null,
      },
      {
        id: "whisper-base.en",
        label: "Whisper base",
        description: "Fast",
        sizeBytes: 147_964_211,
        selected: false,
        recommended: true,
        languages: null,
        requires: [],
        notice: null,
        licenseNotice: null,
      },
    ],
    files: [
      {
        artifactId: "whisper-base.en",
        label: "Whisper base",
        platforms: ["linux-x64", "linux-arm64"],
        url: "https://huggingface.co/base.bin",
        sha256: "a".repeat(64),
        size: 10,
        uploaded: false,
      },
      {
        artifactId: "whisper-small.en",
        label: "Whisper small",
        platforms: ["linux-x64"],
        url: "https://huggingface.co/small.bin",
        sha256: "b".repeat(64),
        size: 20,
        uploaded: true,
      },
    ],
    ...over,
  });

const renderView = ({
  lib,
  over,
}: {
  lib: SpeechLibrary;
  over?: Partial<LibraryHandlers>;
}) =>
  render(
      <SpeechLibraryView
        library={lib}
        handlers={handlers(over)}
        onDefaults={() => {}}
      />,
  );

const radio = ({ container, id }: { container: HTMLElement; id: string }) =>
  container.querySelector(
    `input[type="radio"][value="${id}"]`,
  ) as HTMLInputElement;

describe("whisper card (one mechanism: the library)", () => {
  it("has a model picker that starts on the recommended model and installs the picked one", async () => {
    const calls: unknown[] = [];
    const { getByRole, container } = await renderView({
      lib: library([WHISPER()]),
      over: { onInstall: (args) => calls.push(args) },
    });
    expect(radio({ container, id: "whisper-base.en" }).checked).toBe(true);
    fireEvent.click(radio({ container, id: "whisper-small.en" }));
    fireEvent.click(getByRole("button", { name: /^Install$/ }));
    expect(calls).toEqual([
      {
        entryId: "whisper-cpp",
        acknowledgeLicense: false,
        variantId: "whisper-small.en",
      },
    ]);
  });

  it("starts on the installed model and offers Switch model only for another one", async () => {
    const calls: unknown[] = [];
    const installed = WHISPER({
      installed: true,
      variants: WHISPER().variants.map((variant) => ({
        ...variant,
        selected: variant.id === "whisper-small.en",
      })),
    });
    const { container, queryByRole, getByRole } = await renderView({
      lib: library([installed]),
      over: { onInstall: (args) => calls.push(args) },
    });
    expect(radio({ container, id: "whisper-small.en" }).checked).toBe(true);
    expect(queryByRole("button", { name: "Switch model" })).toBeNull();
    fireEvent.click(radio({ container, id: "whisper-base.en" }));
    fireEvent.click(getByRole("button", { name: "Switch model" }));
    expect(calls).toEqual([
      {
        entryId: "whisper-cpp",
        acknowledgeLicense: false,
        variantId: "whisper-base.en",
      },
    ]);
  });

  it("has no install controls of its own besides the library's and shows a missing engine program", async () => {
    const { getByTestId, container } = await renderView({
      lib: library([WHISPER({ engineProblem: "whisper-cli was not found" })]),
    });
    expect(getByTestId("engine-problem-whisper-cpp").textContent).toContain(
      "whisper-cli was not found",
    );
    expect(container.textContent).not.toContain("Enable speech recognition");
    expect(container.textContent).not.toContain("Remove the model");
  });

  it("defaultVariantChoice: the installed one, else the recommended one", async () => {
    expect(defaultVariantChoice({ entry: WHISPER() })).toBe("whisper-base.en");
    expect(
      defaultVariantChoice({
        entry: WHISPER({
          variants: WHISPER().variants.map((variant) => ({
            ...variant,
            selected: variant.id === "whisper-small.en",
          })),
        }),
      }),
    ).toBe("whisper-small.en");
  });
});

describe("upload files (an install without internet access)", () => {
  const pick = ({
    container,
    id,
    file,
  }: {
    container: HTMLElement;
    id: string;
    file: File;
  }) => {
    const input = container.querySelector(`#${id}`) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
  };

  it("lists the pinned files with URL, checksum and whether they are uploaded", async () => {
    const { getByTestId } = await renderView({ lib: library([WHISPER()]) });
    expect(getByTestId(`file-${"a".repeat(12)}`).textContent).toContain(
      "https://huggingface.co/base.bin",
    );
    expect(
      getByTestId(`file-${"a".repeat(12)}`).getAttribute("data-uploaded"),
    ).toBe("false");
    expect(
      getByTestId(`file-${"b".repeat(12)}`).getAttribute("data-uploaded"),
    ).toBe("true");
  });

  it("uploads a file of the pinned size and shows the verdict", async () => {
    const uploads: unknown[] = [];
    const { container, findByText } = await renderView({
      lib: library([WHISPER()]),
      over: {
        onUpload: async (args) => (
          uploads.push({
            entryId: args.entryId,
            sha: args.file.sha256,
            size: args.data.size,
          }),
          { ok: true }
        ),
      },
    });
    pick({
      container,
      id: `vc-upload-whisper-cpp-${"a".repeat(12)}`,
      file: new File(["0123456789"], "base.bin"),
    });
    expect(await findByText("Uploaded and verified.")).toBeTruthy();
    expect(uploads).toEqual([
      { entryId: "whisper-cpp", sha: "a".repeat(64), size: 10 },
    ]);
  });

  it("refuses a file of the wrong size without sending it, and shows the server's refusal otherwise", async () => {
    const uploads: unknown[] = [];
    const { container, findByText, getByText } = await renderView({
      lib: library([WHISPER()]),
      over: {
        onUpload: async (args) => (
          uploads.push(args.file.sha256),
          {
            ok: false,
            message: "The file does not match the pinned checksum or size.",
          }
        ),
      },
    });
    pick({
      container,
      id: `vc-upload-whisper-cpp-${"a".repeat(12)}`,
      file: new File(["123"], "short.bin"),
    });
    expect(
      getByText(/This is not the right file: it has 3 bytes, not 10/),
    ).toBeTruthy();
    expect(uploads).toEqual([]);
    pick({
      container,
      id: `vc-upload-whisper-cpp-${"a".repeat(12)}`,
      file: new File(["abcdefghij"], "wrong.bin"),
    });
    expect(
      await findByText("The file does not match the pinned checksum or size."),
    ).toBeTruthy();
  });

  it("without large-file storage the controls are disabled and the message points to Settings > Storage", async () => {
    const { getByTestId, container } = await renderView({
      lib: library([WHISPER()], {
        state: "unconfigured",
        message: "No large-file storage is configured.",
      }),
    });
    expect(getByTestId("upload-needs-storage").textContent).toContain(
      "Storage",
    );
    const input = container.querySelector(
      `#vc-upload-whisper-cpp-${"a".repeat(12)}`,
    ) as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });

  it("is disabled for someone without the manage rule", async () => {
    const { container } = await renderView({
      lib: library([WHISPER()]),
      over: { canManage: false },
    });
    expect(
      (
        container.querySelector(
          `#vc-upload-whisper-cpp-${"a".repeat(12)}`,
        ) as HTMLInputElement
      ).disabled,
    ).toBe(true);
  });

  it("uploadSpeechFile PUTs the raw bytes to the entry and checksum and reports a refusal's message", async () => {
    const seen: Array<{
      path: string;
      method: string | undefined;
      type: string | null;
    }> = [];
    const answer =
      (status: number, body: unknown) =>
      async (path: string, init?: RequestInit) => {
        seen.push({
          path,
          method: init?.method,
          type: new Headers(init?.headers).get("content-type"),
        });
        return Response.json(body, { status });
      };
    const ok = await uploadSpeechFile({
      pluginFetch: { fetch: answer(201, { stored: true }) },
      entryId: "flite",
      sha256: "c".repeat(64),
      data: new Blob(["x"]),
    });
    const refused = await uploadSpeechFile({
      pluginFetch: { fetch: answer(400, { error: "nope" }) },
      entryId: "flite",
      sha256: "c".repeat(64),
      data: new Blob(["x"]),
    });
    expect(ok).toEqual({ ok: true });
    expect(refused).toEqual({ ok: false, message: "nope" });
    expect(seen[0]).toEqual({
      path: `/speech-upload/flite/${"c".repeat(64)}`,
      method: "PUT",
      type: "application/octet-stream",
    });
  });
});

describe("model voices and the preview", () => {
  const kokoro = (over: Partial<SpeechLibraryEntryStatus> = {}) =>
    entry({
      meta: meta({
        id: "kokoro",
        name: "Kokoro",
        summary: "Natural voices on your CPU.",
      }),
      installed: true,
      pods: [
        {
          label: "pod-a",
          thisServer: true,
          state: "ready",
          meetsRequirements: true,
          requirementIssues: [],
        },
      ],
      voices: [
        {
          id: "af_heart",
          label: "Heart (female)",
          description: "Best rated.",
          language: "en-US",
          selected: true,
          speed: 1,
        },
        {
          id: "am_michael",
          label: "Michael (male)",
          description: "Steady.",
          language: "en-US",
          selected: false,
          speed: 1,
        },
      ],
      ...over,
    });

  it("lists the voices of an installed model, marks the one in use and chooses another without a download", async () => {
    const chosen: unknown[] = [];
    const { getByTestId, getByLabelText, getByText } = await render(
        <SpeechLibraryView
          library={library([kokoro()])}
          handlers={handlers({ onChooseVoice: (args) => chosen.push(args) })}
          onDefaults={() => {}}
        />,
    );
    expect(getByTestId("voices-kokoro")).toBeTruthy();
    expect(getByText("In use")).toBeTruthy();
    expect((getByLabelText(/Heart/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(getByLabelText(/Michael/));
    expect(chosen).toEqual([{ entryId: "kokoro", voiceId: "am_michael" }]);
  });

  it("previews a voice: asks the server, then plays the audio it returns", async () => {
    const asked: unknown[] = [];
    const played: string[] = [];
    const OriginalAudio = globalThis.Audio;
    class FakeAudio {
      private listeners = new Map<string, () => void>();
      constructor(public src: string) {
        played.push(src);
      }
      addEventListener(name: string, listener: () => void) {
        this.listeners.set(name, listener);
      }
      pause() {}
      play() {
        queueMicrotask(() => this.listeners.get("ended")?.());
        return Promise.resolve();
      }
    }
    globalThis.Audio = FakeAudio as unknown as typeof Audio;
    try {
      const { getByTestId } = await render(
          <SpeechLibraryView
            library={library([kokoro()])}
            handlers={handlers({
              onPreview: async (args) => {
                asked.push(args);
                return {
                  ok: true,
                  result: {
                    audioBase64: "UklGRg==",
                    mimeType: "audio/wav",
                    durationMs: 3400,
                    synthMs: 1500,
                    engineId: "kokoro",
                    voiceId: args.voiceId ?? null,
                    text: "sample",
                  },
                };
              },
            })}
            onDefaults={() => {}}
          />,
      );
      fireEvent.click(getByTestId("preview-kokoro-am_michael"));
      await waitFor(() =>
        expect(played).toEqual(["data:audio/wav;base64,UklGRg=="]),
      );
      expect(asked).toEqual([{ entryId: "kokoro", voiceId: "am_michael" }]);
      await waitFor(() =>
        expect(
          getByTestId("preview-kokoro-am_michael").getAttribute("data-phase"),
        ).toBe("idle"),
      );
    } finally {
      globalThis.Audio = OriginalAudio;
    }
  });

  it("shows why a preview failed, and cannot preview before a server has the voice", async () => {
    const { getByTestId, findByText } = await render(
        <SpeechLibraryView
          library={library([kokoro()])}
          handlers={handlers({
            onPreview: async () => ({
              ok: false,
              message: "Kokoro is not installed on this server",
            }),
          })}
          onDefaults={() => {}}
        />,
    );
    fireEvent.click(getByTestId("preview-kokoro-af_heart"));
    expect(
      await findByText("Kokoro is not installed on this server"),
    ).toBeTruthy();
    cleanup();
    const before = await render(
        <SpeechLibraryView
          library={library([kokoro({ pods: [] })])}
          handlers={handlers()}
          onDefaults={() => {}}
        />,
    );
    expect(
      (before.getByTestId("preview-kokoro-af_heart") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("names the languages of a card, groups the voices by dialect and filters the library by language", async () => {
    const { getByTestId, queryByTestId, getByText } = await render(
        <SpeechLibraryView
          library={library([
            kokoro({
              meta: meta({
                id: "kokoro",
                name: "Kokoro",
                languages: { kind: "tags", tags: ["en-US", "en-GB"] },
              }),
              voices: [
                {
                  id: "af_heart",
                  label: "Heart (female)",
                  description: "Best rated.",
                  language: "en-US",
                  selected: true,
                  speed: 1,
                },
                {
                  id: "bf_emma",
                  label: "Emma (female)",
                  description: "British.",
                  language: "en-GB",
                  selected: false,
                  speed: 1,
                },
              ],
            }),
            entry({
              meta: meta({
                id: "german",
                name: "German voice",
                languages: { kind: "tags", tags: ["de-DE"] },
              }),
            }),
          ])}
          handlers={handlers()}
          onDefaults={() => {}}
        />,
    );
    // A readable name, never a raw tag.
    expect(getByTestId("lead-kokoro").textContent).toContain(
      "American English, British English",
    );
    expect(queryByTestId("voice-group-kokoro-en-US")).toBeTruthy();
    expect(queryByTestId("voice-group-kokoro-en-GB")).toBeTruthy();
    expect(getByTestId("language-filter")).toBeTruthy();
    expect(getByText("German voice")).toBeTruthy();
  });

  it("an engine without voices has one preview button, and the recommended entry carries a badge", async () => {
    const { getByTestId, queryByTestId } = await render(
        <SpeechLibraryView
          library={{
            ...library([
              kokoro({ voices: [] }),
              entry({ meta: meta({ id: "flite", name: "Flite" }) }),
            ]),
            recommendedRecognitionId: null,
            recommendedVoiceId: "kokoro",
          }}
          handlers={handlers()}
          onDefaults={() => {}}
        />,
    );
    expect(getByTestId("preview-kokoro")).toBeTruthy();
    expect(getByTestId("recommended-kokoro")).toBeTruthy();
    expect(queryByTestId("recommended-flite")).toBeNull();
  });

  it("states the cores and RAM a model needs on each server that speaks", async () => {
    const { getByText } = await render(
        <SpeechLibraryView
          library={library([
            entry({
              meta: meta({
                id: "kokoro",
                name: "Kokoro",
                requirements: {
                  cpuCores: 2,
                  recommendedCpuCores: 4,
                  ramMb: 1200,
                  diskMb: 110,
                  gpu: "none",
                  arches: ["x64"],
                },
              }),
            }),
          ])}
          handlers={handlers()}
          onDefaults={() => {}}
        />,
    );
    expect(
      getByText(
        /2 CPU cores \(4 recommended\), 1\.2 GB RAM on each server that speaks/,
      ),
    ).toBeTruthy();
  });
});

describe("SETUP_LABEL", () => {
  it("describes where an engine runs and never claims install state", async () => {
    expect(SETUP_LABEL.install).toBe("Runs on your servers");
    for (const label of Object.values(SETUP_LABEL)) {
      expect(label.toLowerCase()).not.toContain("installed");
    }
  });
});

describe("a model with language packs (Kokoro)", () => {
  const PACKS = (over: Partial<SpeechLibraryEntryStatus> = {}) =>
    entry({
      meta: meta({
        id: "kokoro",
        name: "Kokoro",
        languages: { kind: "tags", tags: ["en-US", "en-GB"] },
      }),
      packs: [],
      variants: [
        {
          id: "voice-af_heart",
          label: "English (US and UK)",
          description: "American and British English voices.",
          sizeBytes: 4_700_000,
          selected: false,
          recommended: true,
          languages: { kind: "tags", tags: ["en-US", "en-GB"] },
          requires: [],
          notice: null,
          licenseNotice: null,
        },
        {
          id: "voice-ef_dora",
          label: "Multilingual",
          description: "Adds Spanish, French and more.",
          sizeBytes: 9_400_000,
          selected: false,
          recommended: false,
          languages: {
            kind: "tags",
            tags: ["en-US", "en-GB", "es", "fr-FR"],
          },
          requires: ["espeak-ng"],
          notice:
            "Uses eSpeak NG (GPL-3.0), downloaded from Alpine on install and run as a separate program.",
          licenseNotice: "GPL-3.0 notice text",
        },
      ],
      ...over,
    });
  const radioOf = ({ container, id }: { container: HTMLElement; id: string }) =>
    container.querySelector(
      `input[type="radio"][value="${id}"]`,
    ) as HTMLInputElement;

  it("shows what each variant speaks, the GPL note and the program it also installs", async () => {
    const { getByTestId, container } = await renderView({
      lib: library([PACKS()]),
    });
    expect(
      getByTestId("variant-languages-voice-ef_dora").textContent,
    ).toContain("Spanish");
    expect(getByTestId("variant-notice-voice-ef_dora").textContent).toBe(
      "Uses eSpeak NG (GPL-3.0), downloaded from Alpine on install and run as a separate program.",
    );
    expect(container.textContent).toContain("Also installs: espeak-ng");
    expect(radioOf({ container, id: "voice-af_heart" }).checked).toBe(true);
  });

  it("the English variant installs at once; the multilingual one asks for the GPL acknowledgement first", async () => {
    const calls: unknown[] = [];
    const { getByRole, getByText, container } = await renderView({
      lib: library([PACKS()]),
      over: { onInstall: (args) => calls.push(args) },
    });
    fireEvent.click(getByRole("button", { name: /^Install$/ }));
    expect(calls).toEqual([
      {
        entryId: "kokoro",
        acknowledgeLicense: false,
        variantId: "voice-af_heart",
      },
    ]);
    fireEvent.click(radioOf({ container, id: "voice-ef_dora" }));
    fireEvent.click(getByRole("button", { name: /^Install$/ }));
    expect(getByText("GPL-3.0 notice text")).toBeTruthy();
    expect(calls).toHaveLength(1);
    fireEvent.click(getByRole("checkbox"));
    fireEvent.click(getByRole("button", { name: "Install Kokoro" }));
    expect(calls[1]).toEqual({
      entryId: "kokoro",
      acknowledgeLicense: true,
      variantId: "voice-ef_dora",
    });
  });

  it("a language only another variant offers still lists the card, says which variant and preselects it", async () => {
    const lib = library([PACKS()]);
    expect(
      groupEntries({ library: lib, language: "es" })[0]?.entries,
    ).toHaveLength(1);
    expect(groupEntries({ library: lib, language: "ja" })).toHaveLength(0);
    const { getByTestId, container, getByRole } = await render(
        <EntryCard
          entry={PACKS()}
          handlers={handlers()}
          storage={lib.storage}
          language="es"
        />,
    );
    expect(getByTestId("variant-offers-kokoro").textContent).toContain(
      'Spanish comes with the choice "Multilingual"',
    );
    expect(radioOf({ container, id: "voice-ef_dora" }).checked).toBe(true);
    expect(getByRole("button", { name: /^Install$/ })).toBeTruthy();
  });

  it("an installed entry that offers the language itself shows no variant line", async () => {
    const installed = PACKS({
      installed: true,
      variants: PACKS().variants.map((variant) => ({
        ...variant,
        selected: variant.id === "voice-ef_dora",
      })),
    });
    const lib = library([installed]);
    const { queryByTestId } = await render(
        <EntryCard
          entry={installed}
          handlers={handlers()}
          storage={lib.storage}
          language="es"
        />,
    );
    expect(queryByTestId("variant-offers-kokoro")).toBeNull();
  });
});

describe("a readable card", () => {
  const CARD = entry({
    meta: meta({
      id: "twilio",
      name: "Twilio speech",
      onlyWithProvider: "voice-twilio.twilio",
      pros: ["Natural voices", "No server to run"],
      cons: ["Needs internet access"],
      licenses: [{ spdx: "MIT", scope: "Only the connection code" }],
    }),
    onlyWithProviderName: "Twilio",
    downloadBytes: 0,
  });
  const lib = library([CARD]);

  it("shows the provider by its display name, never by its id", async () => {
    const { getByText, container } = await render(
        <EntryCard entry={CARD} handlers={handlers()} storage={lib.storage} />,
    );
    expect(getByText("Only with Twilio")).toBeTruthy();
    expect(container.textContent).not.toContain("voice-twilio");
    expect(providerBadgeText({ providerName: null })).toBe(
      "Only with one phone provider",
    );
  });

  it("lists strengths and limitations as bullets and keeps licenses behind a disclosure", async () => {
    const { container, getByTestId } = await render(
        <EntryCard entry={CARD} handlers={handlers()} storage={lib.storage} />,
    );
    expect(container.textContent).not.toContain(" - ");
    expect(container.querySelectorAll("li").length).toBeGreaterThanOrEqual(3);
    const details = getByTestId("details-twilio");
    expect(
      details.querySelector("button[aria-expanded]")?.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(details.textContent).toContain("MIT (free to use)");
    expect(licenseKindText({ spdx: "GPL-3.0-or-later" })).toContain(
      "read the license notice",
    );
  });

  it("an unknown download size is never shown as 1 MB", async () => {
    const { container } = await render(
        <EntryCard
          entry={{
            ...CARD,
            packs: [],
            variants: [
              {
                id: "a",
                label: "Small",
                description: "x",
                sizeBytes: 0,
                selected: false,
                recommended: true,
                languages: null,
                requires: [],
                notice: null,
                licenseNotice: null,
              },
            ],
            meta: { ...CARD.meta, setup: "install" },
          }}
          handlers={handlers()}
          storage={lib.storage}
        />,
    );
    expect(container.textContent).toContain("Small");
    expect(container.textContent).not.toMatch(/size unknown|0 B\b/);
    expect(container.textContent).not.toContain("1 MB");
  });
});

describe("localeLabel", () => {
  it("names a stored locale key and leaves a key that is no language as it is", async () => {
    expect(localeLabel({ code: "de" })).toBe("German");
    expect(localeLabel({ code: "pt_BR" })).toContain("Portuguese");
    expect(localeLabel({ code: "not a locale" })).toBe("not a locale");
  });
});

describe("a card leads with what decides, and folds the rest away", () => {
  const CARD = entry({
    meta: meta({ id: "kitten", name: "Kitten", quality: "Natural voice" }),
    pods: [
      {
        label: "server-a",
        thisServer: true,
        state: "not_installed",
        meetsRequirements: true,
        requirementIssues: [],
      },
    ],
  });
  const card = (over: Partial<SpeechLibraryEntryStatus> = {}) =>
    render(
      <EntryCard
        entry={{ ...CARD, ...over }}
        handlers={handlers()}
        storage={{ state: "ready" }}
      />,
    );

  it("says language, quality, size and where it runs before anything else", async () => {
    expect(entryLead({ entry: CARD })).toBe(
      "English · Natural voice · 12.4 MB download · Runs on your servers",
    );
    expect(
      entryLead({ entry: { ...CARD, downloadBytes: 0 } }),
    ).toBe("English · Natural voice · Runs on your servers");
    const { getByTestId } = await card();
    const text = getByTestId("entry-kitten").textContent ?? "";
    expect(text.indexOf("Natural voice")).toBeLessThan(text.indexOf("MIT"));
  });

  it("keeps requirements, licenses and idle servers under one closed Details", async () => {
    const { getByTestId } = await card();
    const details = getByTestId("details-kitten");
    for (const text of ["MIT", "CPU core", "server-a"])
      expect(details.textContent).toContain(text);
    expect(
      details
        .querySelector("button[aria-expanded]")
        ?.getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("shows a server at once when something happens or something is wrong on it", async () => {
    const pod = CARD.pods[0]!;
    for (const pods of [
      [{ ...pod, state: "failed" as const }],
      [{ ...pod, meetsRequirements: false, requirementIssues: ["Too small."] }],
    ]) {
      const { getByTestId } = await card({ pods });
      expect(getByTestId("details-kitten").textContent).not.toContain("server-a");
      expect(getByTestId("pod-server-a")).toBeTruthy();
      cleanup();
    }
  });

  it("a voice that comes with a phone provider links to the provider choice", async () => {
    const { getByRole } = await card({
      meta: meta({ id: "twilio", setup: "provider-native" }),
      onlyWithProviderName: "Twilio",
    });
    expect(
      getByRole("link", { name: "Phone provider" }).getAttribute("href"),
    ).toBe("/settings/voice/provider");
  });
});

describe("the defaults", () => {
  it("offers no default while nothing is installed, and one per installed kind", async () => {
    const voice = entry({ meta: meta({ id: "a" }) });
    const none = await renderView({ lib: library([voice]) });
    expect(none.queryByRole("region", { name: "Defaults" })).toBeNull();
    cleanup();
    const one = await renderView({
      lib: library([{ ...voice, installed: true }]),
    });
    expect(one.getByText("Default voice")).toBeTruthy();
    expect(one.queryByText("Default for spoken answers")).toBeNull();
  });
});

/** Open the speed list and take one entry, with the keyboard. */
async function chooseSpeed({
  view,
  testId,
  label,
}: {
  view: Awaited<ReturnType<typeof render>>;
  testId: string;
  label: string;
}) {
  fireEvent.keyDown(view.getByTestId(testId), { key: "ArrowDown" });
  const option = await waitFor(() =>
    view.getByRole("option", { name: label }),
  );
  fireEvent.keyDown(option, { key: "Enter" });
}

describe("speaking speed", () => {
  const RANGE = { min: 0.7, max: 1.3 };
  const ready = [
    {
      label: "pod-a",
      thisServer: true,
      state: "ready" as const,
      meetsRequirements: true,
      requirementIssues: [],
    },
  ];
  const voices = [
    {
      id: "df_anna",
      label: "Anna (female)",
      description: "German.",
      language: "de-DE",
      selected: true,
      speed: 0.8,
    },
    {
      id: "bf_emma",
      label: "Emma (female)",
      description: "British.",
      language: "en-GB",
      selected: false,
      speed: 1,
    },
  ];
  const adjustable = (over: Partial<SpeechLibraryEntryStatus> = {}) =>
    entry({
      meta: meta({ id: "kokoro", name: "Kokoro" }),
      installed: true,
      pods: ready,
      voices,
      speedRange: RANGE,
      speed: 0.8,
      ...over,
    });

  it("labels speeds in plain words, in steps of 5 %", () => {
    expect(speedLabel(1)).toBe("Normal");
    expect(speedLabel(0.9)).toBe("90 % speed");
    expect(speedChoices({ range: RANGE, current: 1 })).toEqual([
      0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3,
    ]);
    // A speed set in between (by an assistant) stays selectable.
    expect(speedChoices({ range: RANGE, current: 0.83 })).toContain(0.83);
  });

  it("shows no speed for an engine that cannot change it", async () => {
    const view = await renderView({
      lib: library([adjustable({ speedRange: null })]),
    });
    expect(view.queryByTestId("speed-kokoro")).toBeNull();
  });

  it("shows the speed of the voice in use, previews and saves what is chosen", async () => {
    const asked: unknown[] = [];
    const saved: unknown[] = [];
    const view = await renderView({
      lib: library([adjustable()]),
      over: {
        onSetSpeed: (args) => saved.push(args),
        onPreview: async (args) => {
          asked.push(args);
          return { ok: false, message: "no audio in tests" };
        },
      },
    });
    expect(view.getByTestId("speed-kokoro").textContent).toContain(
      "80 % speed",
    );
    expect(view.queryByRole("button", { name: "Save changes" })).toBeNull();
    // Untouched: the server speaks with the saved speed.
    fireEvent.click(view.getByTestId("preview-kokoro-df_anna"));
    await waitFor(() => expect(asked).toHaveLength(1));
    await chooseSpeed({ view, testId: "speed-kokoro", label: "90 % speed" });
    fireEvent.click(view.getByTestId("preview-kokoro-df_anna"));
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked).toEqual([
      { entryId: "kokoro", voiceId: "df_anna" },
      { entryId: "kokoro", voiceId: "df_anna", speed: 0.9 },
    ]);
    expect(saved).toEqual([]);
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    expect(saved).toEqual([
      { entryId: "kokoro", voiceId: "df_anna", speed: 0.9 },
    ]);
  });

  it("says which language is spoken at another speed, and lets any choice replace it", async () => {
    const saved: unknown[] = [];
    const view = await renderView({
      lib: library([
        adjustable({ voices: [], speed: 1, speedByLanguage: { de: 0.9 } }),
      ]),
      over: { onSetSpeed: (args) => saved.push(args) },
    });
    expect(view.getByTestId("entry-kokoro").textContent).toContain(
      "German is spoken at 90 % speed",
    );
    // "Normal" is what the list shows already, but not what German is spoken at.
    await chooseSpeed({ view, testId: "speed-kokoro", label: "95 % speed" });
    await chooseSpeed({ view, testId: "speed-kokoro", label: "Normal" });
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    expect(saved).toEqual([{ entryId: "kokoro", speed: 1 }]);
  });

  it("offers the speed of an engine with one voice, with a preview", async () => {
    const saved: unknown[] = [];
    const view = await renderView({
      lib: library([adjustable({ voices: [], speed: 1 })]),
      over: { onSetSpeed: (args) => saved.push(args) },
    });
    expect(view.getAllByTestId("preview-kokoro")).toHaveLength(1);
    await chooseSpeed({ view, testId: "speed-kokoro", label: "75 % speed" });
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    expect(saved).toEqual([{ entryId: "kokoro", speed: 0.75 }]);
  });
});
