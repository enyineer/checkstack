import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export interface TlsPeerSummary {
  protocol: string | undefined;
  authorized: boolean;
  subject: string;
  issuer: string;
  daysRemaining: number;
  selfSigned: boolean;
}

export type MqttQos = 0 | 1 | 2;

export interface MqttSessionInfo {
  /** The broker accepted the connection (CONNACK success). */
  accepted: boolean;
  /** The CONNACK refusal code (4 bad credentials, 5 not authorized, ...). */
  refusalCode: number | undefined;
  refusalMessage: string | undefined;
  credentialsSent: boolean;
  credentialsSkippedReason: string | undefined;
  secure: boolean;
  tls: TlsPeerSummary | undefined;
  connectMs: number;
}

export interface MqttRoundTripOutcome {
  /** The broker granted the subscription. */
  subscribed: boolean;
  delivered: boolean;
  roundTripMs: number | undefined;
}

export interface MqttReadOutcome {
  subscribed: boolean;
  received: boolean;
  payload: string | undefined;
  /** The message was delivered because the broker retained it. */
  retained: boolean | undefined;
  waitedMs: number;
}

export type MqttRequest =
  | { action: "session" }
  | { action: "roundtrip"; topic: string; qos: MqttQos; payload: string; waitMs: number }
  | { action: "read"; topic: string; qos: MqttQos; waitMs: number };

export type MqttResponse =
  | { action: "session"; session: MqttSessionInfo }
  | { action: "roundtrip"; roundTrip: MqttRoundTripOutcome }
  | { action: "read"; read: MqttReadOutcome };

export type MqttTransportClient = TransportClient<MqttRequest, MqttResponse>;

export const mqttTransportPlugin = defineTransportPlugin<MqttTransportClient>({
  pluginMetadata,
});
