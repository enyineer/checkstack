import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import { savedChannel } from "./router";

const clientWith =
  ({ channels }: { channels: unknown[] }): (() => Promise<RpcClient>) =>
  async () =>
    ({
      forPlugin: () => ({ getUserDeliveryChannels: async () => channels }),
    }) as unknown as RpcClient;

const channelOf = (channels: unknown[]) =>
  savedChannel({ rpcClientAsUser: clientWith({ channels }), userId: "alice" });
const run = async (channels: unknown[]) => (await channelOf(channels)).number;

describe("savedChannel (the only destination of a test call)", () => {
  it("dials the number as saved, normalized to international form", async () => {
    expect(
      await run([
        {
          strategyId: "voice.voice",
          userConfig: { phoneNumber: "+49 (151) 234-5678" },
        },
      ]),
    ).toBe("+491512345678");
  });

  it("keeps a SIP address as it is", async () => {
    expect(
      await run([
        {
          strategyId: "voice.voice",
          userConfig: { phoneNumber: "sip:me@pbx.example.com" },
        },
      ]),
    ).toBe("sip:me@pbx.example.com");
  });

  it("ignores other channels and a missing or blank number", async () => {
    expect(
      await run([
        {
          strategyId: "telegram.telegram",
          userConfig: { phoneNumber: "+4915100000000" },
        },
      ]),
    ).toBeUndefined();
    expect(
      await run([{ strategyId: "voice.voice", userConfig: {} }]),
    ).toBeUndefined();
    expect(
      await run([
        { strategyId: "voice.voice", userConfig: { phoneNumber: "  " } },
      ]),
    ).toBeUndefined();
    expect(await run([])).toBeUndefined();
  });
});

describe("savedChannel time zone", () => {
  it("reads the zone saved with the number, and only from the voice channel", async () => {
    const channels = [
      { strategyId: "telegram.telegram", userConfig: { timeZone: "UTC" } },
      { strategyId: "voice.voice", userConfig: { timeZone: "Europe/Berlin" } },
    ];
    expect((await channelOf(channels)).timeZone).toBe("Europe/Berlin");
    expect((await channelOf([])).timeZone).toBeUndefined();
  });
});
