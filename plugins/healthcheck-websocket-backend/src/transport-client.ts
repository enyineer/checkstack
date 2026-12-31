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

export interface WebSocketSessionInfo {
  /** The server upgraded the connection (HTTP 101). */
  connected: boolean;
  /** The HTTP status of the handshake answer (101, or e.g. 401/403/404 when refused). */
  upgradeStatus: number | undefined;
  subprotocol: string | undefined;
  secure: boolean;
  tls: TlsPeerSummary | undefined;
  /** The connection went through the configured egress proxy. */
  viaProxy: boolean;
  connectMs: number;
}

export interface WebSocketMessageOutcome {
  received: boolean;
  /** The first message (text; binary frames are described by their size). */
  message: string | undefined;
  messageBytes: number | undefined;
  /** Time from the send (or from the connection) to the message. */
  firstMessageMs: number | undefined;
  /** The server closed the socket while we waited. */
  closeCode: number | undefined;
}

export interface WebSocketCloseOutcome {
  closed: boolean;
  /** The close code the server answered (1000 = normal). */
  closeCode: number | undefined;
  closeReason: string | undefined;
  closeMs: number | undefined;
  /** The server had already closed the connection before we did. */
  closedByServer: boolean;
}

export type WebSocketRequest =
  | { action: "session" }
  | { action: "message"; send: string | undefined; waitMs: number }
  | { action: "close"; waitMs: number };

export type WebSocketResponse =
  | { action: "session"; session: WebSocketSessionInfo }
  | { action: "message"; message: WebSocketMessageOutcome }
  | { action: "close"; close: WebSocketCloseOutcome };

export type WebSocketTransportClient = TransportClient<WebSocketRequest, WebSocketResponse>;

export const webSocketTransportPlugin = defineTransportPlugin<WebSocketTransportClient>({
  pluginMetadata,
});
