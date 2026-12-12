import { describe, expect, it } from "bun:test";
import { createTestPlugin } from "@checkstack/test-utils-backend";
import {
  outboundProxyContract,
  outboundProxySettings,
} from "@checkstack/outbound-proxy-common";
import outboundProxyBackend from "./index";

describe("outbound-proxy-backend plugin", () => {
  it("registers the proxy settings and its capability from register()", () => {
    const t = createTestPlugin({ plugin: outboundProxyBackend });

    expect(t.settings.map((s) => s.definition.id)).toContain(
      outboundProxySettings.id,
    );
    expect(t.capabilities.length).toBeGreaterThan(0);
  });

  it("serves the outbound proxy contract in init", async () => {
    const t = createTestPlugin({ plugin: outboundProxyBackend });

    await t.init();

    expect(t.routers.map((router) => router.contract)).toEqual([
      outboundProxyContract,
    ]);
  });
});
