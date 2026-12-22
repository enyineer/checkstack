import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type {
  SpeechLibrary,
  SpeechLibraryEntryStatus,
} from "@checkstack/voice-common";
import { MemoryRouter } from "react-router";
import {
  anyInstalling,
  defaultVariantChoice,
  EntryCard,
  licenseKindText,
  providerBadgeText,
  groupEntries,
  localeLabel,
  SETUP_LABEL,
  SpeechLibraryView,
  type LibraryHandlers,
} from "./SpeechLibrarySection";
import { uploadSpeechFile } from "./speech-upload";

afterEach(cleanup);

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
  variants: [],
  voices: [],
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
  recommendedVoiceId: null,
});

const handlers = (over: Partial<LibraryHandlers> = {}): LibraryHandlers => ({
  canManage: true,
  busy: false,
  onInstall: () => {},
  onUpload: async () => ({ ok: true }),
  onChooseVoice: () => {},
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
  it("groups the cards into text to speech, speech recognition and both", () => {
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

  it("shows requirements, privacy, licenses and a per-server check that passes or fails", () => {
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
    const { getByTestId, getByText, getAllByText } = render(
      <MemoryRouter>
        <SpeechLibraryView
          library={lib}
          handlers={handlers()}
          onDefaults={() => {}}
        />
      </MemoryRouter>,
    );
    expect(getByText("Audio never leaves your instance.")).toBeTruthy();
    expect(getAllByText(/MIT/).length).toBeGreaterThan(0);
    expect(getByTestId("pod-pod-a").getAttribute("data-state")).toBe("ready");
    expect(getByTestId("pod-pod-b").textContent).toContain(
      "Needs 2 CPU cores, this server has 1.",
    );
    expect(getByTestId("pod-pod-b").textContent).toContain("Installing 40%");
  });

  it("installs a permissively licensed entry with one click", () => {
    const calls: unknown[] = [];
    const { getByRole } = render(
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

  it("a GPL entry shows the notice and installs only after the acknowledgement checkbox", () => {
    const calls: unknown[] = [];
    const { getByRole, getByText, getByLabelText } = render(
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

  it("explains that no shared storage is configured, and nothing is changeable without the manage rule", () => {
    const { getByTestId, getByRole } = render(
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
      "No shared large-file storage",
    );
    expect(
      (getByRole("button", { name: /Install/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("a self-hosted entry has a connection form with Test; the cloud entry has a fixed URL", () => {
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
    const { queryByLabelText, getAllByRole } = render(
      <SpeechLibraryView
        library={lib}
        handlers={handlers({ onTest: (args) => tests.push(args) })}
        onDefaults={() => {}}
      />,
    );
    expect(
      queryByLabelText("Base URL", { selector: "#vc-cloud-url" }),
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

  it("polls while a server is installing", () => {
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

  it("uses no animation classes (low-power safe)", () => {
    const { container } = render(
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
    <MemoryRouter>
      <SpeechLibraryView
        library={lib}
        handlers={handlers(over)}
        onDefaults={() => {}}
      />
    </MemoryRouter>,
  );

const radio = ({ container, id }: { container: HTMLElement; id: string }) =>
  container.querySelector(
    `input[type="radio"][value="${id}"]`,
  ) as HTMLInputElement;

describe("whisper card (one mechanism: the library)", () => {
  it("has a model picker that starts on the recommended model and installs the picked one", () => {
    const calls: unknown[] = [];
    const { getByRole, container } = renderView({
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

  it("starts on the installed model and offers Switch model only for another one", () => {
    const calls: unknown[] = [];
    const installed = WHISPER({
      installed: true,
      variants: WHISPER().variants.map((variant) => ({
        ...variant,
        selected: variant.id === "whisper-small.en",
      })),
    });
    const { container, queryByRole, getByRole } = renderView({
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

  it("has no install controls of its own besides the library's and shows a missing engine program", () => {
    const { getByTestId, container } = renderView({
      lib: library([WHISPER({ engineProblem: "whisper-cli was not found" })]),
    });
    expect(getByTestId("engine-problem-whisper-cpp").textContent).toContain(
      "whisper-cli was not found",
    );
    expect(container.textContent).not.toContain("Enable speech recognition");
    expect(container.textContent).not.toContain("Remove the model");
  });

  it("defaultVariantChoice: the installed one, else the recommended one", () => {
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

  it("lists the pinned files with URL, checksum and whether they are uploaded", () => {
    const { getByTestId } = renderView({ lib: library([WHISPER()]) });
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
    const { container, findByText } = renderView({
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
    const { container, findByText, getByText } = renderView({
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
      getByText(/This is not the pinned file \(its size is 3, expected 10\)/),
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

  it("without large-file storage the controls are disabled and the message points to Settings > Storage", () => {
    const { getByTestId, container } = renderView({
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

  it("is disabled for someone without the manage rule", () => {
    const { container } = renderView({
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
        },
        {
          id: "am_michael",
          label: "Michael (male)",
          description: "Steady.",
          language: "en-US",
          selected: false,
        },
      ],
      ...over,
    });

  it("lists the voices of an installed model, marks the one in use and chooses another without a download", () => {
    const chosen: unknown[] = [];
    const { getByTestId, getByLabelText, getByText } = render(
      <MemoryRouter>
        <SpeechLibraryView
          library={library([kokoro()])}
          handlers={handlers({ onChooseVoice: (args) => chosen.push(args) })}
          onDefaults={() => {}}
        />
      </MemoryRouter>,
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
      const { getByTestId } = render(
        <MemoryRouter>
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
          />
        </MemoryRouter>,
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
    const { getByTestId, findByText, rerender } = render(
      <MemoryRouter>
        <SpeechLibraryView
          library={library([kokoro()])}
          handlers={handlers({
            onPreview: async () => ({
              ok: false,
              message: "Kokoro is not installed on this server",
            }),
          })}
          onDefaults={() => {}}
        />
      </MemoryRouter>,
    );
    fireEvent.click(getByTestId("preview-kokoro-af_heart"));
    expect(
      await findByText("Kokoro is not installed on this server"),
    ).toBeTruthy();
    rerender(
      <MemoryRouter>
        <SpeechLibraryView
          library={library([kokoro({ pods: [] })])}
          handlers={handlers()}
          onDefaults={() => {}}
        />
      </MemoryRouter>,
    );
    expect(
      (getByTestId("preview-kokoro-af_heart") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("names the languages of a card, groups the voices by dialect and filters the library by language", () => {
    const { getByTestId, queryByTestId, getAllByText, getByText } = render(
      <MemoryRouter>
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
                },
                {
                  id: "bf_emma",
                  label: "Emma (female)",
                  description: "British.",
                  language: "en-GB",
                  selected: false,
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
        />
      </MemoryRouter>,
    );
    // A readable name, never a raw tag.
    expect(getAllByText("American English, British English").length).toBe(1);
    expect(queryByTestId("voice-group-kokoro-en-US")).toBeTruthy();
    expect(queryByTestId("voice-group-kokoro-en-GB")).toBeTruthy();
    expect(getByTestId("language-filter")).toBeTruthy();
    expect(getByText("German voice")).toBeTruthy();
  });

  it("an engine without voices has one preview button, and the recommended entry carries a badge", () => {
    const { getByTestId, queryByTestId } = render(
      <MemoryRouter>
        <SpeechLibraryView
          library={{
            ...library([
              kokoro({ voices: [] }),
              entry({ meta: meta({ id: "flite", name: "Flite" }) }),
            ]),
            recommendedVoiceId: "kokoro",
          }}
          handlers={handlers()}
          onDefaults={() => {}}
        />
      </MemoryRouter>,
    );
    expect(getByTestId("preview-kokoro")).toBeTruthy();
    expect(getByTestId("recommended-kokoro")).toBeTruthy();
    expect(queryByTestId("recommended-flite")).toBeNull();
  });

  it("states the cores and RAM a model needs on each server that speaks", () => {
    const { getByText } = render(
      <MemoryRouter>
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
        />
      </MemoryRouter>,
    );
    expect(
      getByText(
        /2 CPU cores \(4 recommended\), 1.2 GB RAM on each server that speaks/,
      ),
    ).toBeTruthy();
  });
});

describe("SETUP_LABEL", () => {
  it("describes where an engine runs and never claims install state", () => {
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

  it("shows what each variant speaks, the GPL note and the program it also installs", () => {
    const { getByTestId, container } = renderView({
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

  it("the English variant installs at once; the multilingual one asks for the GPL acknowledgement first", () => {
    const calls: unknown[] = [];
    const { getByRole, getByText, container } = renderView({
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

  it("a language only another variant offers still lists the card, says which variant and preselects it", () => {
    const lib = library([PACKS()]);
    expect(
      groupEntries({ library: lib, language: "es" })[0]?.entries,
    ).toHaveLength(1);
    expect(groupEntries({ library: lib, language: "ja" })).toHaveLength(0);
    const { getByTestId, container, getByRole } = render(
      <MemoryRouter>
        <EntryCard
          entry={PACKS()}
          handlers={handlers()}
          storage={lib.storage}
          language="es"
        />
      </MemoryRouter>,
    );
    expect(getByTestId("variant-offers-kokoro").textContent).toContain(
      "Spanish with the Multilingual variant",
    );
    expect(radioOf({ container, id: "voice-ef_dora" }).checked).toBe(true);
    expect(getByRole("button", { name: /^Install$/ })).toBeTruthy();
  });

  it("an installed entry that offers the language itself shows no variant line", () => {
    const installed = PACKS({
      installed: true,
      variants: PACKS().variants.map((variant) => ({
        ...variant,
        selected: variant.id === "voice-ef_dora",
      })),
    });
    const lib = library([installed]);
    const { queryByTestId } = render(
      <MemoryRouter>
        <EntryCard
          entry={installed}
          handlers={handlers()}
          storage={lib.storage}
          language="es"
        />
      </MemoryRouter>,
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

  it("shows the provider by its display name, never by its id", () => {
    const { getByText, container } = render(
      <MemoryRouter>
        <EntryCard entry={CARD} handlers={handlers()} storage={lib.storage} />
      </MemoryRouter>,
    );
    expect(getByText("Only with Twilio")).toBeTruthy();
    expect(container.textContent).not.toContain("voice-twilio");
    expect(providerBadgeText({ providerName: null })).toBe(
      "Only with one call provider",
    );
  });

  it("lists strengths and limitations as bullets and keeps licenses behind a disclosure", () => {
    const { container, getByTestId } = render(
      <MemoryRouter>
        <EntryCard entry={CARD} handlers={handlers()} storage={lib.storage} />
      </MemoryRouter>,
    );
    expect(container.textContent).not.toContain(" - ");
    expect(container.querySelectorAll("li").length).toBeGreaterThanOrEqual(3);
    const details = getByTestId("details-twilio");
    expect(
      details.querySelector("button[aria-expanded]")?.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(details.textContent).toContain("MIT (free to use)");
    expect(licenseKindText({ spdx: "GPL-3.0-or-later" })).toContain("copyleft");
  });

  it("an unknown download size is never shown as 1 MB", () => {
    const { container } = render(
      <MemoryRouter>
        <EntryCard
          entry={{
            ...CARD,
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
        />
      </MemoryRouter>,
    );
    expect(container.textContent).toContain("Small (size unknown)");
    expect(container.textContent).not.toContain("1 MB");
  });
});

describe("localeLabel", () => {
  it("names a stored locale key and leaves a key that is no language as it is", () => {
    expect(localeLabel({ code: "de" })).toBe("German");
    expect(localeLabel({ code: "pt_BR" })).toContain("Portuguese");
    expect(localeLabel({ code: "not a locale" })).toBe("not a locale");
  });
});
