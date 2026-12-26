/**
 * Optional REGISTER (RFC 3261 section 10). Many trunks authenticate by IP and
 * need none; trunks that do require it get a registration that lives exactly
 * as long as the endpoint is in use (see `endpoint-pool.ts`).
 */
import { randomBytes } from "node:crypto";
import {
  buildAuthorization,
  selectChallenge,
  type DigestChallenge,
  type DigestCredentials,
} from "./digest";
import { newBranch, newTag, type SipEndpoint } from "./endpoint";
import {
  getHeader,
  getHeaders,
  headerParams,
  type SipHeader,
  type SipResponse,
} from "./message";

export interface RegistrationResult {
  ok: boolean;
  status: number;
  detail: string;
  /** Registration lifetime the registrar granted, in seconds. */
  expiresSeconds: number;
}

export interface SipRegistrationOptions {
  endpoint: SipEndpoint;
  /** Registrar domain: `sip:<domain>` is the Request-URI. */
  domain: string;
  user: string;
  credentials?: DigestCredentials;
  requestedExpiresSeconds: number;
}

export class SipRegistration {
  private readonly callId: string;
  private readonly tag = newTag();
  private cseq = 0;
  private auth:
    | {
        challenge: DigestChallenge;
        header: "authorization" | "proxy-authorization";
        nc: number;
      }
    | undefined;

  constructor(private readonly options: SipRegistrationOptions) {
    this.callId = `${randomBytes(10).toString("hex")}@${options.endpoint.advertisedAddress}`;
  }

  register(): Promise<RegistrationResult> {
    return this.send({ expires: this.options.requestedExpiresSeconds });
  }

  unregister(): Promise<RegistrationResult> {
    return this.send({ expires: 0 });
  }

  private async send({
    expires,
  }: {
    expires: number;
  }): Promise<RegistrationResult> {
    const { endpoint, domain, user, credentials } = this.options;
    const uri = `sip:${domain}`;
    let response: SipResponse | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      this.cseq++;
      const headers: SipHeader[] = [
        { name: "via", value: endpoint.viaHeader({ branch: newBranch() }) },
        { name: "max-forwards", value: "70" },
        { name: "from", value: `<sip:${user}@${domain}>;tag=${this.tag}` },
        { name: "to", value: `<sip:${user}@${domain}>` },
        { name: "call-id", value: this.callId },
        { name: "cseq", value: `${this.cseq} REGISTER` },
        {
          name: "contact",
          value: `<${endpoint.contactUri({ user })}>;expires=${expires}`,
        },
        { name: "expires", value: String(expires) },
        { name: "user-agent", value: endpoint.userAgent },
      ];
      if (this.auth !== undefined && credentials !== undefined) {
        this.auth.nc++;
        headers.push({
          name: this.auth.header,
          value: buildAuthorization({
            challenge: this.auth.challenge,
            credentials,
            method: "REGISTER",
            uri,
            nonceCount: this.auth.nc,
          }),
        });
      }
      response = await endpoint.request({
        message: {
          kind: "request",
          method: "REGISTER",
          uri,
          headers,
          body: "",
        },
        timeoutMs: 10_000,
      });
      if (response.status !== 401 && response.status !== 407) break;
      const proxy = response.status === 407;
      const challenge = selectChallenge({
        values: getHeaders({
          message: response,
          name: proxy ? "proxy-authenticate" : "www-authenticate",
        }),
      });
      if (credentials === undefined) {
        return {
          ok: false,
          status: response.status,
          detail:
            "Registrar requires authentication but no username/password is configured",
          expiresSeconds: 0,
        };
      }
      if (
        challenge === undefined ||
        (this.auth !== undefined && !challenge.stale && attempt >= 1)
      ) {
        return {
          ok: false,
          status: response.status,
          detail: "Registrar rejected the credentials",
          expiresSeconds: 0,
        };
      }
      this.auth = {
        challenge,
        header: proxy ? "proxy-authorization" : "authorization",
        nc: 0,
      };
    }
    if (response === undefined) {
      return {
        ok: false,
        status: 0,
        detail: "No response from registrar",
        expiresSeconds: 0,
      };
    }
    if (response.status >= 200 && response.status < 300) {
      return {
        ok: true,
        status: response.status,
        detail: "Registered",
        expiresSeconds: grantedExpires({ response, requested: expires }),
      };
    }
    return {
      ok: false,
      status: response.status,
      detail: `${response.status} ${response.reason}`,
      expiresSeconds: 0,
    };
  }
}

function grantedExpires({
  response,
  requested,
}: {
  response: SipResponse;
  requested: number;
}): number {
  for (const contact of getHeaders({ message: response, name: "contact" })) {
    const value = headerParams({ value: contact }).expires;
    if (value !== undefined && /^\d+$/.test(value))
      return Number.parseInt(value, 10);
  }
  const header = getHeader({ message: response, name: "expires" });
  if (header !== undefined && /^\d+$/.test(header.trim()))
    return Number.parseInt(header.trim(), 10);
  return requested;
}
