import { describe, expect, it } from "bun:test";
import { createFixtureTtsEngine } from "./fixture-engine";
import { createTtsService } from "../tts-service";
import { FIXTURE_PERMISSIVE_ID } from "./fixture-entries";

describe("fixture TTS engine", () => {
  it("belongs to its library entry, so the entry's voice preview finds it", async () => {
    const engine = createFixtureTtsEngine({
      id: FIXTURE_PERMISSIVE_ID,
      ready: async () => true,
    });
    expect(engine.libraryEntryId).toBe(FIXTURE_PERMISSIVE_ID);

    const service = createTtsService({
      engines: () => [engine],
      cache: {
        wrap: async <T>({ loader }: { loader: () => Promise<T> }) => loader(),
      },
    });
    expect(service.engineIdOfEntry({ entryId: FIXTURE_PERMISSIVE_ID })).toBe(
      FIXTURE_PERMISSIVE_ID,
    );
    const spoken = await service.synthesizeWith({
      entryId: FIXTURE_PERMISSIVE_ID,
      text: "Hello",
      locale: "en",
      voice: "high",
    });
    expect(spoken.durationMs).toBeGreaterThan(0);
  });

  it("is not available until this server has the entry installed", async () => {
    const engine = createFixtureTtsEngine({
      id: FIXTURE_PERMISSIVE_ID,
      ready: async () => false,
    });
    expect((await engine.checkAvailable()).available).toBe(false);
  });
});
