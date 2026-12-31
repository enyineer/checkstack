import tls from "node:tls";
import net from "node:net";
import mqtt, { type MqttClient } from "mqtt";
import { z } from "zod";
import { describeTlsPeer } from "@checkstack/net-probe-utils";
import type {
  MqttQos,
  MqttReadOutcome,
  MqttRoundTripOutcome,
  MqttSessionInfo,
} from "./transport-client";

export interface MqttConnectOptions {
  ip: string;
  host: string;
  port: number;
  secure: boolean;
  username: string | undefined;
  password: string | undefined;
  allowInsecureAuth: boolean;
  rejectUnauthorized: boolean;
  ca: string[] | undefined;
  timeoutMs: number;
}

export interface MqttSession {
  info: MqttSessionInfo;
  roundTrip(args: {
    topic: string;
    qos: MqttQos;
    payload: string;
    waitMs: number;
  }): Promise<MqttRoundTripOutcome>;
  read(args: { topic: string; qos: MqttQos; waitMs: number }): Promise<MqttReadOutcome>;
  close(): Promise<void>;
}

const NO_MESSAGE: undefined = undefined;
const REFUSED = /^Connection refused:/;

function refusalOf({ error }: { error: Error }): { code: number } | undefined {
  const code = (error as { code?: unknown }).code;
  return REFUSED.test(error.message) && typeof code === "number" ? { code } : undefined;
}

const subackRefusalSchema = z.object({
  packet: z.object({ granted: z.array(z.number()).min(1) }),
});

/**
 * Did the broker answer SUBSCRIBE with a failure code (0x80 and above, for
 * example an ACL)? mqtt.js reports that as an error carrying the SUBACK.
 */
function isRefusedSubscription({ error }: { error: Error }): boolean {
  const parsed = subackRefusalSchema.safeParse(error);
  return parsed.success && parsed.data.packet.granted.some((code) => code >= 0x80);
}

function textOf({ payload }: { payload: Buffer | Uint8Array }): string {
  return Buffer.from(payload).toString("utf8");
}

/**
 * Connect to a broker, pinned to the guard-validated address. A CONNACK
 * refusal (bad credentials, not authorized) is the broker's answer and comes
 * back in `info`; a refused or closed connection, a timeout or a bad
 * certificate throws.
 */
export async function openMqttSession({
  options,
}: {
  options: MqttConnectOptions;
}): Promise<MqttSession> {
  const sendCredentials =
    options.username !== undefined &&
    options.password !== undefined &&
    (options.secure || options.allowInsecureAuth);
  let credentialsSkippedReason: string | undefined;
  if (!sendCredentials && options.username !== undefined) {
    credentialsSkippedReason = options.secure
      ? "No password is configured"
      : "The connection is not encrypted, so the credentials were not sent";
  }
  const started = performance.now();
  const client: MqttClient = mqtt.connect({
    protocol: options.secure ? "mqtts" : "mqtt",
    host: options.ip,
    port: options.port,
    protocolVersion: 4,
    clientId: `checkstack-${crypto.randomUUID().slice(0, 8)}`,
    clean: true,
    reconnectPeriod: 0,
    connectTimeout: options.timeoutMs,
    ...(net.isIP(options.host) === 0 ? { servername: options.host } : {}),
    rejectUnauthorized: options.rejectUnauthorized,
    ...(options.ca ? { ca: options.ca } : {}),
    ...(sendCredentials
      ? { username: options.username, password: options.password }
      : {}),
  });
  const stream = client.stream;

  const outcome = await new Promise<
    { accepted: true } | { accepted: false; code: number; message: string }
  >((resolve, reject) => {
    client.once("connect", () => resolve({ accepted: true }));
    client.once("error", (error) => {
      const refusal = refusalOf({ error });
      if (refusal) {
        resolve({ accepted: false, code: refusal.code, message: error.message });
      } else {
        reject(error);
      }
    });
    // The client reports a broker that hangs up without an answer, and some
    // socket errors, only as a closed connection.
    let socketError: Error | undefined;
    stream.once("error", (error) => {
      socketError = error;
    });
    client.once("close", () =>
      reject(
        socketError ??
          new Error("The broker closed the connection before it answered"),
      ),
    );
  }).catch((error: unknown) => {
    client.end(true);
    throw error;
  });
  // Later errors must not crash the process.
  client.on("error", () => {});

  const connectMs = Math.max(0, Math.round(performance.now() - started));
  const tlsSocket = stream instanceof tls.TLSSocket ? stream : undefined;
  const info: MqttSessionInfo = {
    accepted: outcome.accepted,
    refusalCode: outcome.accepted ? undefined : outcome.code,
    refusalMessage: outcome.accepted ? undefined : outcome.message,
    credentialsSent: sendCredentials,
    credentialsSkippedReason,
    secure: options.secure,
    tls:
      tlsSocket && tlsSocket.getPeerCertificate().valid_to
        ? describeTlsPeer({ socket: tlsSocket })
        : undefined,
    connectMs,
  };

  const subscribe = (topic: string, qos: MqttQos): Promise<boolean> =>
    new Promise((resolve, reject) => {
      client.subscribe(topic, { qos }, (error, granted) => {
        // A refusal is the broker's answer, not a failure.
        if (error) {
          return isRefusedSubscription({ error })
            ? resolve(false)
            : reject(error);
        }
        resolve((granted ?? []).every((entry) => entry.qos < 0x80));
      });
    });

  return {
    info,
    async roundTrip({ topic, qos, payload, waitMs }) {
      if (!info.accepted) return { subscribed: false, delivered: false, roundTripMs: undefined };
      const subscribed = await subscribe(topic, qos);
      if (!subscribed) return { subscribed, delivered: false, roundTripMs: undefined };
      const started = performance.now();
      const delivered = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          client.off("message", onMessage);
          resolve(false);
        }, waitMs);
        const onMessage = (received: string, body: Buffer) => {
          if (received === topic && textOf({ payload: body }) === payload) {
            clearTimeout(timer);
            client.off("message", onMessage);
            resolve(true);
          }
        };
        client.on("message", onMessage);
      });
      await new Promise<void>((resolve, reject) =>
        client.publish(topic, payload, { qos }, (error) => (error ? reject(error) : resolve())),
      );
      const ok = await delivered;
      await new Promise<void>((resolve) => client.unsubscribe(topic, () => resolve()));
      return {
        subscribed,
        delivered: ok,
        roundTripMs: ok ? Math.max(0, Math.round(performance.now() - started)) : undefined,
      };
    },
    async read({ topic, qos, waitMs }) {
      if (!info.accepted) {
        return { subscribed: false, received: false, payload: undefined, retained: undefined, waitedMs: 0 };
      }
      const started = performance.now();
      const first = new Promise<{ payload: string; retained: boolean } | undefined>((resolve) => {
        const timer = setTimeout(() => {
          client.off("message", onMessage);
          resolve(NO_MESSAGE);
        }, waitMs);
        const onMessage = (
          received: string,
          body: Buffer,
          packet: { retain?: boolean },
        ) => {
          if (received !== topic) return;
          clearTimeout(timer);
          client.off("message", onMessage);
          resolve({ payload: textOf({ payload: body }), retained: packet.retain === true });
        };
        client.on("message", onMessage);
      });
      const subscribed = await subscribe(topic, qos);
      if (!subscribed) {
        return { subscribed, received: false, payload: undefined, retained: undefined, waitedMs: 0 };
      }
      const message = await first;
      await new Promise<void>((resolve) => client.unsubscribe(topic, () => resolve()));
      return {
        subscribed,
        received: message !== undefined,
        payload: message?.payload,
        retained: message?.retained,
        waitedMs: Math.max(0, Math.round(performance.now() - started)),
      };
    },
    close: async () => {
      await new Promise<void>((resolve) => client.end(false, {}, () => resolve()));
    },
  };
}
