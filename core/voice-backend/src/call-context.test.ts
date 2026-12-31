import { describe, expect, it, mock } from "bun:test";
import { createCalleeTimeZone, readCallContext } from "./call-context";

function zones({
  saved = null,
  server = "UTC",
  down = false,
}: { saved?: string | null; server?: string; down?: boolean } = {}) {
  const warn = mock();
  const of = createCalleeTimeZone({
    savedTimeZone: async () => {
      if (down) throw new Error("notification is down");
      return saved;
    },
    serverTimeZone: () => server,
    logger: { warn },
  });
  return { of, warn };
}

describe("the zone local times are told in", () => {
  const all = {
    userId: "alice",
    channelTimeZone: "Europe/Berlin",
    scheduleTimeZone: "Europe/London",
  };

  it("takes the phone channel first, then the saved schedule, the on-call schedule and the server", async () => {
    const full = zones({ saved: "Asia/Tokyo", server: "America/New_York" });
    expect(await full.of(all)).toBe("Europe/Berlin");
    expect(await full.of({ ...all, channelTimeZone: undefined })).toBe(
      "Asia/Tokyo",
    );
    const unsaved = zones({ server: "America/New_York" });
    expect(await unsaved.of({ ...all, channelTimeZone: undefined })).toBe(
      "Europe/London",
    );
    expect(await unsaved.of({ userId: "alice" })).toBe("America/New_York");
  });

  it.each(["UTC", "Etc/UTC", "GMT", ""])(
    "knows nothing from a server in %j",
    async (server) => {
      expect(await zones({ server }).of({ userId: "alice" })).toBeUndefined();
    },
  );

  it("skips what is not a zone and survives a failed lookup", async () => {
    const { of, warn } = zones({ down: true });
    expect(
      await of({
        userId: "alice",
        channelTimeZone: "Mars/Olympus",
        scheduleTimeZone: "Europe/London",
      }),
    ).toBe("Europe/London");
    expect(warn).toHaveBeenCalled();
  });
});

describe("a stored call context", () => {
  it("reads calls stored without one, or with one that no longer fits, as knowing nothing", () => {
    expect(readCallContext({ stored: null })).toEqual({});
    expect(readCallContext({ stored: { facts: 7 } })).toEqual({});
    expect(readCallContext({ stored: { facts: { system: "s1" } } })).toEqual({
      facts: { system: "s1" },
    });
  });
});
