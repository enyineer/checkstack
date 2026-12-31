import { sipConfigSchema, type SipConfig } from "../config";

/** A loopback trunk config for tests; numbers like ringTimeoutSeconds may be fractional. */
export function testConfig({
  port,
  overrides = {},
}: {
  port: number;
  overrides?: Partial<SipConfig>;
}): SipConfig {
  return {
    ...sipConfigSchema.parse({
      host: "127.0.0.1",
      port,
      fromNumber: "1000",
      publicAddress: "127.0.0.1",
      rtpPortMin: 31_000,
      rtpPortMax: 31_098,
    }),
    ...overrides,
  };
}
