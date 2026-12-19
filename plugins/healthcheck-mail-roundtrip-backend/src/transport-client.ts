import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export interface MailRoundTripRequest {
  action: "roundtrip";
  subject: string;
  /** How long to wait for the mail to show up in the mailbox. */
  maxWaitMs: number;
  pollIntervalMs: number;
  deleteProbe: boolean;
}

export interface MailRoundTripOutcome {
  /** The sending server accepted the message for delivery. */
  accepted: boolean;
  /** Reply code of the sending server when it answered with one (535, 550, ...). */
  smtpCode: number | undefined;
  smtpMessage: string | undefined;
  /** The mailbox server accepted the credentials. */
  receiveLoginOk: boolean;
  delivered: boolean;
  /** Time to hand the message to the sending server. */
  sendMs: number | undefined;
  /** From the start of the send until the mail was found in the mailbox. */
  deliveryMs: number | undefined;
}

export type MailRoundTripClient = TransportClient<MailRoundTripRequest, MailRoundTripOutcome>;

export const mailRoundTripTransportPlugin = defineTransportPlugin<MailRoundTripClient>({
  pluginMetadata,
});
