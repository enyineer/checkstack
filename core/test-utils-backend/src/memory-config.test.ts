import { describe, expect, it } from "bun:test";
import { Versioned, secret } from "@checkstack/common";
import { z } from "zod";
import { createMemoryConfig } from "./create-test-plugin";

const config = new Versioned({
  version: 1,
  schema: z.object({ url: z.string(), token: secret() }),
});

describe("createMemoryConfig", () => {
  it("drops secret() fields on a redacted read, like production", async () => {
    const store = createMemoryConfig();
    await store.set({ id: "a", config, data: { url: "https://x", token: "s3cret" } });
    expect(await store.getRedacted({ id: "a", config })).toEqual({ url: "https://x" });
    expect(await store.get({ id: "a", config })).toEqual({ url: "https://x", token: "s3cret" });
  });

  it("keeps the stored secret when a write leaves it blank", async () => {
    const store = createMemoryConfig();
    await store.set({ id: "a", config, data: { url: "https://x", token: "s3cret" } });
    await store.set({ id: "a", config, data: { url: "https://y", token: "" } });
    expect(await store.get({ id: "a", config })).toEqual({ url: "https://y", token: "s3cret" });
  });

  it("returns undefined for a row that was never saved", async () => {
    expect(await createMemoryConfig().getRedacted({ id: "none", config })).toBeUndefined();
  });
});
