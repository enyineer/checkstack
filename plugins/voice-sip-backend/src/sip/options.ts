/**
 * Out-of-dialog OPTIONS (RFC 3261 section 11): "is the trunk alive?". Any SIP
 * response, even 401 or 403, proves the trunk is reachable and speaking SIP.
 */
import { randomBytes } from "node:crypto";
import { extractErrorMessage } from "@checkstack/common";
import {
  newBranch,
  newTag,
  SipTimeoutError,
  type SipEndpoint,
} from "./endpoint";

export type OptionsProbe =
  | { reachable: true; status: number; reason: string }
  /** `timedOut`: sent, but never answered (many trunks ignore OPTIONS). */
  | { reachable: false; timedOut: boolean; detail: string };

export async function probeOptions({
  endpoint,
  domain,
  user,
  timeoutMs = 4000,
}: {
  endpoint: SipEndpoint;
  domain: string;
  user: string;
  timeoutMs?: number;
}): Promise<OptionsProbe> {
  const uri = `sip:${domain}`;
  try {
    const response = await endpoint.request({
      timeoutMs,
      message: {
        kind: "request",
        method: "OPTIONS",
        uri,
        headers: [
          { name: "via", value: endpoint.viaHeader({ branch: newBranch() }) },
          { name: "max-forwards", value: "70" },
          { name: "from", value: `<sip:${user}@${domain}>;tag=${newTag()}` },
          { name: "to", value: `<${uri}>` },
          {
            name: "call-id",
            value: `${randomBytes(10).toString("hex")}@${endpoint.advertisedAddress}`,
          },
          { name: "cseq", value: "1 OPTIONS" },
          { name: "contact", value: `<${endpoint.contactUri({ user })}>` },
          { name: "accept", value: "application/sdp" },
          { name: "user-agent", value: endpoint.userAgent },
        ],
        body: "",
      },
    });
    return {
      reachable: true,
      status: response.status,
      reason: response.reason,
    };
  } catch (error) {
    return {
      reachable: false,
      timedOut: error instanceof SipTimeoutError,
      detail: extractErrorMessage(error, "OPTIONS failed"),
    };
  }
}
