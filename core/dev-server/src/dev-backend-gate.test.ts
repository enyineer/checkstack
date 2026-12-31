import { describe, expect, it } from "bun:test";
import { createBackendStatus, isBackendRequest } from "./dev-backend-gate";

describe("createBackendStatus", () => {
  it("lets a request wait for the start and go through once the backend is ready", async () => {
    const status = createBackendStatus();
    const waiting = status.settled({ timeoutMs: 1000 });
    status.set("ready");
    expect(await waiting).toBe("ready");
    expect(await status.settled({ timeoutMs: 1000 })).toBe("ready");
  });

  it("answers at once when the backend is down, and waits again when it restarts", async () => {
    const status = createBackendStatus();
    status.set("down");
    expect(await status.settled({ timeoutMs: 1000 })).toBe("down");
    status.set("starting");
    const waiting = status.settled({ timeoutMs: 1000 });
    status.set("down");
    expect(await waiting).toBe("down");
  });

  it("stops waiting after the timeout", async () => {
    expect(await createBackendStatus().settled({ timeoutMs: 1 })).toBe("starting");
  });

  it("reports each change once", () => {
    const status = createBackendStatus();
    const seen: string[] = [];
    const stop = status.onChange(({ from, to }) => seen.push(`${from}>${to}`));
    status.set("ready");
    status.set("ready");
    status.set("down");
    stop();
    status.set("ready");
    expect(seen).toEqual(["starting>ready", "ready>down"]);
  });
});

describe("isBackendRequest", () => {
  it("covers what the browser asks the backend for, not the app's own files", () => {
    for (const url of ["/api/widget/listItems", "/rest/x", "/assets/plugins/@a/b/x.js"]) {
      expect(isBackendRequest({ url })).toBe(true);
    }
    for (const url of ["/", "/api-docs", "/src/main.tsx", "/assets/logo.svg"]) {
      expect(isBackendRequest({ url })).toBe(false);
    }
  });
});
