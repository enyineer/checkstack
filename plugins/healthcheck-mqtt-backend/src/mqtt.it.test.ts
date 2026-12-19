import { afterEach, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import mqtt from "mqtt";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { RetainedCollector } from "./retained-collector";
import { RoundTripCollector } from "./roundtrip-collector";
import { SessionCollector } from "./session-collector";
import { MqttHealthCheckStrategy } from "./strategy";

const { mosquitto } = itServices;
const CA_PEM = readFileSync(mosquitto.caPath, "utf8");
afterEach(() => setOutboundTrustProvider(undefined));

type Client = Awaited<ReturnType<MqttHealthCheckStrategy["createClient"]>>["client"];

async function withClient<T>({
  config,
  run,
}: {
  config: Record<string, unknown>;
  run: (client: Client) => Promise<T>;
}): Promise<T> {
  const connected = await new MqttHealthCheckStrategy().createClient({ config: { timeout: 8000, ...config } });
  try {
    return await run(connected.client);
  } finally {
    await connected.close();
  }
}
const session = ({ client }: { client: Client }) =>
  new SessionCollector().execute({ config: {}, client, pluginId: "healthcheck-mqtt" });
const roundTrip = ({ client, qos }: { client: Client; qos: "0" | "1" | "2" }) =>
  new RoundTripCollector().execute({ config: { topic: "checkstack/it", qos, waitMs: 5000 }, client, pluginId: "healthcheck-mqtt" });
const read = ({ client, topic, waitMs = 1500 }: { client: Client; topic: string; waitMs?: number }) =>
  new RetainedCollector().execute({ config: { topic, qos: "1", waitMs }, client, pluginId: "healthcheck-mqtt" });

const auth = { host: mosquitto.host, port: mosquitto.port, username: mosquitto.user, password: mosquitto.password, allowInsecureAuth: true };

describeItService("mosquitto", "mqtt (Mosquitto)", () => {
  it("connects with credentials and reports the connection", async () => {
    const out = await withClient({ config: auth, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(true);
    expect(out.result.credentialsSent).toBe(true);
    expect(out.result.tlsEstablished).toBe(false);
  });

  it("a wrong password (CONNACK 4 or 5) is a metric, not an error", async () => {
    const out = await withClient({ config: { ...auth, password: "nope" }, run: (client) => session({ client }) });
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(false);
    // Mosquitto answers 5 (not authorized); other brokers answer 4 (bad credentials).
    expect(out.result.refusalCode === 4 || out.result.refusalCode === 5).toBe(true);
  });

  it("no credentials on the password listener (CONNACK 5) is a metric", async () => {
    const out = await withClient({
      config: { host: mosquitto.host, port: mosquitto.port },
      run: (client) => session({ client }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.accepted).toBe(false);
    expect(out.result.refusalCode).toBe(5);
  });

  it("withholds the credentials on an unencrypted connection unless allowed", async () => {
    const out = await withClient({ config: { ...auth, allowInsecureAuth: false }, run: (client) => session({ client }) });
    expect(out.result.credentialsSent).toBe(false);
    expect(out.result.credentialsSkippedReason).toContain("not encrypted");
    expect(out.result.accepted).toBe(false);
  });

  it("publish and subscribe round trip at every QoS", async () => {
    for (const qos of ["0", "1", "2"] as const) {
      const out = await withClient({ config: auth, run: (client) => roundTrip({ client, qos }) });
      expect(out.error).toBeUndefined();
      expect(out.result.subscribed).toBe(true);
      expect(out.result.delivered).toBe(true);
      expect(out.result.roundTripMs).toBeGreaterThanOrEqual(0);
    }
  });

  it("a refused connection leaves the round trip undelivered, no error", async () => {
    const out = await withClient({ config: { ...auth, password: "nope" }, run: (client) => roundTrip({ client, qos: "1" }) });
    expect(out.error).toBeUndefined();
    expect(out.result.delivered).toBe(false);
  });

  it("reads a retained numeric value as a metric", async () => {
    const topic = `checkstack/it/retained/${Date.now().toString(36)}`;
    const publisher = await mqtt.connectAsync({ host: mosquitto.host, port: mosquitto.port, username: mosquitto.user, password: mosquitto.password });
    await publisher.publishAsync(topic, "21.5", { retain: true, qos: 1 });
    try {
      const out = await withClient({ config: auth, run: (client) => read({ client, topic }) });
      expect(out.error).toBeUndefined();
      expect(out.result.received).toBe(true);
      expect(out.result.retained).toBe(true);
      expect(out.result.payload).toBe("21.5");
      expect(out.result.value).toBe(21.5);
    } finally {
      await publisher.publishAsync(topic, "", { retain: true, qos: 1 });
      await publisher.endAsync();
    }
  });

  it("a topic with no message is received=false, not an error", async () => {
    const out = await withClient({
      config: auth,
      run: (client) => read({ client, topic: `checkstack/it/empty/${Date.now()}`, waitMs: 400 }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.received).toBe(false);
    expect(out.result.value).toBeUndefined();
  });

  it("anonymous listener accepts without credentials", async () => {
    const out = await withClient({
      config: { host: mosquitto.host, port: mosquitto.anonymousPort },
      run: (client) => session({ client }),
    });
    expect(out.result.accepted).toBe(true);
    expect(out.result.credentialsSent).toBe(false);
  });

  it("TLS: verifies the certificate against the trusted CA, authenticates and round-trips", async () => {
    setOutboundTrustProvider(async () => [CA_PEM]);
    const tlsConfig = { host: mosquitto.host, port: mosquitto.tlsPort, tls: true, username: mosquitto.user, password: mosquitto.password };
    const out = await withClient({
      config: tlsConfig,
      run: async (client) => ({ session: await session({ client }), trip: await roundTrip({ client, qos: "1" }) }),
    });
    expect(out.session.result.accepted).toBe(true);
    expect(out.session.result.tlsEstablished).toBe(true);
    expect(out.session.result.certValid).toBe(true);
    expect(out.session.result.certSubject).toBe("mailpit.it.test");
    expect(out.trip.result.delivered).toBe(true);
  });

  it("TLS with an untrusted CA: a failure when verifying, reported as certValid=false when not", async () => {
    setOutboundTrustProvider(async () => []);
    const tlsConfig = { host: mosquitto.host, port: mosquitto.tlsPort, tls: true, username: mosquitto.user, password: mosquitto.password };
    await expect(
      new MqttHealthCheckStrategy().createClient({ config: { ...tlsConfig, timeout: 5000 } }),
    ).rejects.toThrow();
    const out = await withClient({ config: { ...tlsConfig, verifyCertificate: false }, run: (client) => session({ client }) });
    expect(out.result.accepted).toBe(true);
    expect(out.result.certValid).toBe(false);
  });

  it("a closed port rejects createClient quickly", async () => {
    const port = await freePort();
    const started = Date.now();
    await expect(
      new MqttHealthCheckStrategy().createClient({ config: { host: "127.0.0.1", port, timeout: 2000 } }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
