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
import {
  newBranch,
  newTag,
  type SipEndpoint,
  SipTimeoutError,
} from "./endpoint";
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

/** The longest registration lifetime a registrar can ask us for or grant. */
export const MAX_EXPIRES_SECONDS = 24 * 60 * 60;

/** When to sign in again for a granted lifetime: after 80 % of it. */
export function refreshDelayMs({ seconds }: { seconds: number }): number {
  return Math.min(Math.max(10, seconds * 0.8), MAX_EXPIRES_SECONDS) * 1000;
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
  /** The shortest lifetime the registrar accepts, once it has said so. */
  private minExpiresSeconds = 0;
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

  /**
   * Rejects (`SipTimeoutError` or a send error) only when the registrar never
   * answered; every answer, a refusal included, resolves.
   */
  register({
    timeoutMs,
  }: { timeoutMs?: number } = {}): Promise<RegistrationResult> {
    return this.send({
      expires: Math.max(
        this.options.requestedExpiresSeconds,
        this.minExpiresSeconds,
      ),
      timeoutMs,
    });
  }

  unregister(): Promise<RegistrationResult> {
    return this.send({ expires: 0 });
  }

  private async send({
    expires: asked,
    timeoutMs = 10_000,
  }: {
    expires: number;
    timeoutMs?: number;
  }): Promise<RegistrationResult> {
    const { endpoint, domain, user, credentials } = this.options;
    const uri = `sip:${domain}`;
    let expires = asked;
    let challenges = 0;
    let lengthened = false;
    let response: SipResponse | undefined;
    // At most: three rounds of authentication and one longer lifetime.
    for (;;) {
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
      try {
        response = await endpoint.request({
          message: {
            kind: "request",
            method: "REGISTER",
            uri,
            headers,
            body: "",
          },
          // Only the first request decides whether the address is alive.
          timeoutMs: response === undefined ? timeoutMs : 10_000,
        });
      } catch (error) {
        if (response === undefined || !(error instanceof SipTimeoutError))
          throw error;
        return failed({
          status: 0,
          detail:
            "The provider stopped answering during the sign-in. Try again, and check the firewall between Checkstack and the provider.",
        });
      }
      // 423: ask again with the lifetime the registrar wants (RFC 3261 10.3).
      if (response.status === 423 && expires > 0) {
        const minimum = minExpiresOf({ response });
        if (
          lengthened ||
          minimum === undefined ||
          minimum <= expires ||
          minimum > MAX_EXPIRES_SECONDS
        ) {
          return failed({ status: 423, detail: tooBrief({ response }) });
        }
        lengthened = true;
        expires = minimum;
        this.minExpiresSeconds = minimum;
        // The retry may be challenged again: that is not a wrong password.
        challenges = 0;
        continue;
      }
      if (response.status !== 401 && response.status !== 407) break;
      const proxy = response.status === 407;
      const challenge = selectChallenge({
        values: getHeaders({
          message: response,
          name: proxy ? "proxy-authenticate" : "www-authenticate",
        }),
      });
      if (credentials === undefined) {
        return failed({
          status: response.status,
          detail:
            "The provider asks for a password to sign in, but none is set. Enter the username and password under Account.",
        });
      }
      if (
        challenge === undefined ||
        challenges >= 2 ||
        (this.auth !== undefined && !challenge.stale && challenges >= 1)
      ) {
        return failed({
          status: response.status,
          detail: rejectedSignIn({ response }),
        });
      }
      challenges++;
      this.auth = {
        challenge,
        header: proxy ? "proxy-authorization" : "authorization",
        nc: 0,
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
    return failed({
      status: response.status,
      detail: refusedSignIn({ response }),
    });
  }
}

function failed({
  status,
  detail,
}: {
  status: number;
  detail: string;
}): RegistrationResult {
  return { ok: false, status, detail, expiresSeconds: 0 };
}

function minExpiresOf({
  response,
}: {
  response: SipResponse;
}): number | undefined {
  const value = getHeader({ message: response, name: "min-expires" })?.trim();
  return value !== undefined && /^\d+$/.test(value)
    ? Number.parseInt(value, 10)
    : undefined;
}

const codeOf = (response: SipResponse) =>
  `${response.status} ${response.reason}`;

function rejectedSignIn({ response }: { response: SipResponse }): string {
  return `The provider rejected the sign-in (${codeOf(response)}). Check the username and password.`;
}

function tooBrief({ response }: { response: SipResponse }): string {
  return `The provider does not accept how often Checkstack signs in (${codeOf(response)}) and did not name a time Checkstack can use. Set a longer time for "Renew sign-in every" under Advanced settings.`;
}

function refusedSignIn({ response }: { response: SipResponse }): string {
  if (response.status === 403) return rejectedSignIn({ response });
  if (response.status === 404)
    return `The provider does not know this account (${codeOf(response)}). Check the username and the provider domain.`;
  return `The provider refused the sign-in (${codeOf(response)}). Try again later, or ask your provider what this answer means.`;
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
