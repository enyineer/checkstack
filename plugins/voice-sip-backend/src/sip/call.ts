import { extractErrorMessage } from "@checkstack/common";
/**
 * Outbound INVITE client (UAC) with its dialog: ringing, early media,
 * 2xx/ACK, digest retry, CANCEL, in-dialog BYE/re-INVITE/OPTIONS/INFO, and
 * both directions of hangup. RFC 3261 sections 13, 15, 17.1.1, 22.
 *
 * All state lives in this object for the lifetime of one call on one pod; the
 * result is reported through `InviteOutcome` and the callbacks.
 */
import type { CallFailure } from "@checkstack/voice-common";
import {
  inviteStatusFailure,
  reachFailure,
  signInFailure,
  unexplained,
} from "../failure";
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
  extractUri,
  getHeader,
  getHeaders,
  headerParams,
  parseCSeq,
  type SipHeader,
  type SipRequest,
  type SipResponse,
} from "./message";
import { randomBytes } from "node:crypto";

export type InviteOutcome =
  | { kind: "answered"; answerSdp: string; answerContentType?: string }
  | { kind: "busy"; detail: string }
  | { kind: "no_answer"; detail: string }
  | {
      kind: "failed";
      detail: string;
      failure: CallFailure;
      /** Nothing at all was heard from this address. */
      unanswered?: boolean;
      /** 503 with no provisional response but 100: another address may be tried. */
      unavailable?: boolean;
    };

/** Map a final non-2xx INVITE status to the CallEvent vocabulary. */
export function mapFailureStatus({
  status,
  reason,
}: {
  status: number;
  reason: string;
}): Exclude<InviteOutcome, { kind: "answered" }> {
  const detail = `${status} ${reason}`.trim();
  if (status === 401 || status === 403 || status === 407) {
    return {
      kind: "failed",
      detail: `The provider refused the call (${detail}). Check the username, password and caller number.`,
      failure: inviteStatusFailure({ status, reason }),
    };
  }
  if (status === 486 || status === 600) return { kind: "busy", detail };
  // 408 request timeout / 480 temporarily unavailable: nobody picked up.
  if (status === 408 || status === 480) return { kind: "no_answer", detail };
  return {
    kind: "failed",
    detail,
    failure: inviteStatusFailure({ status, reason }),
  };
}

export interface SipCallCallbacks {
  onRinging: () => void;
  /** SDP carried by a 183 (early media). */
  onEarlyMedia?: (args: { sdp: string }) => void;
  /** SDP of a re-INVITE / UPDATE from the trunk (media may have moved). */
  onRemoteSdp: (args: { sdp: string }) => void;
  /** A digit delivered by SIP INFO (application/dtmf-relay or application/dtmf). */
  onInfoDigit: (args: { digit: string }) => void;
  /** The trunk hung up (BYE). */
  onRemoteBye: () => void;
}

export interface SipCallOptions {
  endpoint: SipEndpoint;
  /** Request-URI and To, e.g. `sip:+4915112345@trunk.example.com`. */
  targetUri: string;
  fromUser: string;
  fromDisplayName?: string;
  fromDomain: string;
  credentials?: DigestCredentials;
  sdpOffer: string;
  ringTimeoutMs: number;
  /** How long to wait for the first answer of any kind (default 64 x T1). */
  responseTimeoutMs?: number;
  callbacks: SipCallCallbacks;
}

interface AuthState {
  challenge: DigestChallenge;
  headerName: "authorization" | "proxy-authorization";
  nonceCount: number;
}

const ALLOW = "INVITE, ACK, CANCEL, BYE, OPTIONS, INFO, UPDATE";

export class SipCall {
  readonly callId: string;
  private readonly localTag = newTag();
  private remoteTag: string | undefined;
  private remoteTarget: string | undefined;
  private routeSet: string[] = [];
  private localCseq = 0;
  private auth: AuthState | undefined;
  private authRetries = 0;

  private inviteRequest: SipRequest | undefined;
  private inviteBranch = "";
  private state:
    "idle" | "calling" | "proceeding" | "confirmed" | "terminated" = "idle";
  private gotProvisional = false;
  /** Any response ever received for this call. */
  private heard = false;
  /** A provisional response beyond 100: the call may be ringing somewhere. */
  private progressed = false;
  /** Given up unanswered: a late answer is canceled or hung up. */
  private abandoned = false;
  private ringingReported = false;
  private cancelRequested: "no_answer" | "aborted" | undefined;
  private cancelSent = false;
  private settle: ((outcome: InviteOutcome) => void) | undefined;
  private settled = false;
  private unregisterInvite: (() => void) | undefined;
  private unregisterDialog: (() => void) | undefined;
  private inviteRetransmit: ReturnType<typeof setTimeout> | undefined;
  private inviteDeadline: ReturnType<typeof setTimeout> | undefined;
  private ringTimer: ReturnType<typeof setTimeout> | undefined;
  private cancelGuard: ReturnType<typeof setTimeout> | undefined;
  private ackRequest: SipRequest | undefined;
  private readonly remoteResponses = new Map<string, SipResponse>();
  private readonly pendingTwoHundreds = new Map<
    number,
    ReturnType<typeof setTimeout>
  >();
  private hungUp = false;
  private localSdp: string;

  constructor(private readonly options: SipCallOptions) {
    this.callId = `${randomBytes(10).toString("hex")}@${options.endpoint.advertisedAddress}`;
    this.localSdp = options.sdpOffer;
  }

  get isConfirmed(): boolean {
    return this.state === "confirmed";
  }

  /** Dial. Resolves once the call is answered or definitively did not connect. */
  invite(): Promise<InviteOutcome> {
    return new Promise<InviteOutcome>((resolve) => {
      this.settle = resolve;
      this.state = "calling";
      this.unregisterDialog = this.options.endpoint.registerDialog({
        callId: this.callId,
        handler: (request) => this.handleDialogRequest({ request }),
      });
      this.ringTimer = setTimeout(
        () => this.cancel({ reason: "no_answer" }),
        this.options.ringTimeoutMs,
      );
      this.sendInvite();
    });
  }

  /** Stop ringing (CANCEL) or end an answered call (BYE). Safe to call repeatedly. */
  async hangup(): Promise<void> {
    if (this.hungUp) return;
    this.hungUp = true;
    if (this.state === "confirmed") {
      await this.sendBye();
      return;
    }
    if (this.state === "calling" || this.state === "proceeding") {
      this.cancel({ reason: "aborted" });
      return;
    }
    this.terminate();
  }

  // ---------------------------------------------------------------- INVITE

  private get fromUri(): string {
    return `sip:${this.options.fromUser}@${this.options.fromDomain}`;
  }

  private fromHeader(): string {
    const display = this.options.fromDisplayName;
    const name = display ? `"${display.replaceAll(/["\\]/g, "")}" ` : "";
    return `${name}<${this.fromUri}>;tag=${this.localTag}`;
  }

  private authHeaderFor({
    method,
    uri,
  }: {
    method: string;
    uri: string;
  }): SipHeader | undefined {
    const { auth, options } = this;
    if (auth === undefined || options.credentials === undefined)
      return undefined;
    auth.nonceCount++;
    return {
      name: auth.headerName,
      value: buildAuthorization({
        challenge: auth.challenge,
        credentials: options.credentials,
        method,
        uri,
        nonceCount: auth.nonceCount,
      }),
    };
  }

  private sendInvite(): void {
    const { endpoint, targetUri } = this.options;
    this.localCseq++;
    this.inviteBranch = newBranch();
    const headers: SipHeader[] = [
      { name: "via", value: endpoint.viaHeader({ branch: this.inviteBranch }) },
      { name: "max-forwards", value: "70" },
      { name: "from", value: this.fromHeader() },
      { name: "to", value: `<${targetUri}>` },
      { name: "call-id", value: this.callId },
      { name: "cseq", value: `${this.localCseq} INVITE` },
      {
        name: "contact",
        value: `<${endpoint.contactUri({ user: this.options.fromUser })}>`,
      },
      { name: "allow", value: ALLOW },
      { name: "supported", value: "replaces" },
      { name: "user-agent", value: endpoint.userAgent },
    ];
    const authHeader = this.authHeaderFor({ method: "INVITE", uri: targetUri });
    if (authHeader) headers.push(authHeader);
    headers.push({ name: "content-type", value: "application/sdp" });
    const request: SipRequest = {
      kind: "request",
      method: "INVITE",
      uri: targetUri,
      headers,
      body: this.options.sdpOffer,
    };
    this.inviteRequest = request;
    this.gotProvisional = false;
    this.unregisterInvite?.();
    this.unregisterInvite = endpoint.registerTransaction({
      branch: this.inviteBranch,
      method: "INVITE",
      handler: (response) => this.handleInviteResponse({ response }),
    });

    this.clearInviteTimers();
    // Timer B: give up if the trunk never answers at all.
    this.inviteDeadline = setTimeout(
      () => this.giveUpUnanswered(),
      this.heard
        ? 64 * endpoint.t1Ms
        : (this.options.responseTimeoutMs ?? 64 * endpoint.t1Ms),
    );
    const attempt = (interval: number) => {
      endpoint.send({ message: request }).catch((error: unknown) =>
        this.finish({
          kind: "failed",
          detail: `Cannot send the call to the provider: ${extractErrorMessage(error)}`,
          failure: reachFailure(
            `Cannot send the call to the provider: ${extractErrorMessage(error)}`,
          ),
          unanswered: !this.heard,
        }),
      );
      if (endpoint.isReliable) return;
      // Timer A: retransmit until any provisional response arrives.
      this.inviteRetransmit = setTimeout(() => {
        if (!this.gotProvisional && !this.settled)
          attempt(Math.min(interval * 2, endpoint.t2Ms));
      }, interval);
    };
    attempt(endpoint.t1Ms);
  }

  private clearInviteTimers(): void {
    if (this.inviteRetransmit !== undefined)
      clearTimeout(this.inviteRetransmit);
    if (this.inviteDeadline !== undefined) clearTimeout(this.inviteDeadline);
    this.inviteRetransmit = undefined;
    this.inviteDeadline = undefined;
  }

  private giveUpUnanswered(): void {
    this.finish({
      kind: "failed",
      detail: "The provider did not answer the call",
      failure: reachFailure("The provider did not answer the call"),
      unanswered: !this.heard,
    });
  }

  /** A response from a server we already gave up on: end that call there. */
  private handleLateResponse({ response }: { response: SipResponse }): void {
    if (response.status < 200) {
      this.gotProvisional = true;
      this.sendCancel();
      return;
    }
    if (response.status >= 300) {
      this.sendNonTwoHundredAck({ response });
      return;
    }
    if (this.state === "confirmed") return;
    this.acceptDialog({ response });
    void this.sendBye();
  }

  private handleInviteResponse({ response }: { response: SipResponse }): void {
    this.heard = true;
    if (this.abandoned) {
      this.handleLateResponse({ response });
      return;
    }
    if (this.settled && this.state !== "confirmed") return;
    if (response.status < 200) {
      this.handleProvisional({ response });
      return;
    }
    if (response.status < 300) {
      this.handleSuccess({ response });
      return;
    }
    // Final failure: the client transaction ACKs it.
    this.sendNonTwoHundredAck({ response });
    if (this.settled) return;
    if (response.status === 401 || response.status === 407) {
      this.handleChallenge({ response });
      return;
    }
    if (response.status === 487 && this.cancelRequested !== undefined) {
      this.finish(
        this.cancelRequested === "no_answer"
          ? {
              kind: "no_answer",
              detail: "No answer within the ring timeout (CANCEL sent)",
            }
          : {
              kind: "failed",
              detail: "Call canceled",
              failure: unexplained("Call canceled"),
            },
      );
      return;
    }
    const outcome = mapFailureStatus({
      status: response.status,
      reason: response.reason,
    });
    this.finish(
      outcome.kind === "failed" && response.status === 503 && !this.progressed
        ? { ...outcome, unavailable: true }
        : outcome,
    );
  }

  private handleProvisional({ response }: { response: SipResponse }): void {
    this.gotProvisional = true;
    if (this.state === "calling") this.state = "proceeding";
    if (this.inviteRetransmit !== undefined)
      clearTimeout(this.inviteRetransmit);
    this.inviteRetransmit = undefined;
    // From here the trunk is alive; the ring timer governs how long we wait.
    if (this.inviteDeadline !== undefined) clearTimeout(this.inviteDeadline);
    this.inviteDeadline = undefined;
    if (response.status > 100) this.progressed = true;
    if (response.status > 100 && this.cancelRequested === undefined) {
      this.captureRemoteTag({ response });
      if (
        !this.ringingReported &&
        (response.status === 180 || response.status === 183)
      ) {
        this.ringingReported = true;
        this.options.callbacks.onRinging();
      }
      if (response.status === 183 && response.body.length > 0) {
        this.options.callbacks.onEarlyMedia?.({ sdp: response.body });
      }
    }
    if (this.cancelRequested !== undefined && !this.cancelSent)
      this.sendCancel();
  }

  private captureRemoteTag({ response }: { response: SipResponse }): void {
    const to = getHeader({ message: response, name: "to" });
    if (to === undefined) return;
    this.remoteTag = headerParams({ value: to }).tag ?? this.remoteTag;
  }

  private handleChallenge({ response }: { response: SipResponse }): void {
    const proxy = response.status === 407;
    const challenge = selectChallenge({
      values: getHeaders({
        message: response,
        name: proxy ? "proxy-authenticate" : "www-authenticate",
      }),
    });
    if (this.options.credentials === undefined) {
      const detail = `The provider asks for a sign-in (${response.status} ${response.reason}), but no username and password are set. Enter them under Account.`;
      this.finish({ kind: "failed", detail, failure: signInFailure(detail) });
      return;
    }
    if (challenge === undefined) {
      const detail = `Unsupported authentication challenge (${response.status}); need Digest MD5 or SHA-256`;
      this.finish({ kind: "failed", detail, failure: signInFailure(detail) });
      return;
    }
    // A second challenge is only legitimate when the nonce went stale.
    if (this.authRetries >= 1 && !challenge.stale) {
      const detail = `The provider rejected the sign-in (${response.status} ${response.reason}). Check the username and password.`;
      this.finish({ kind: "failed", detail, failure: signInFailure(detail) });
      return;
    }
    if (this.authRetries >= 3) {
      const detail =
        "The provider keeps asking for a new sign-in. Check the username and password.";
      this.finish({ kind: "failed", detail, failure: signInFailure(detail) });
      return;
    }
    this.authRetries++;
    this.auth = {
      challenge,
      headerName: proxy ? "proxy-authorization" : "authorization",
      nonceCount: 0,
    };
    this.sendInvite();
  }

  private handleSuccess({ response }: { response: SipResponse }): void {
    if (this.state === "confirmed") {
      // 2xx retransmission: our ACK was lost, resend it.
      if (this.ackRequest)
        this.options.endpoint
          .send({ message: this.ackRequest })
          .catch(() => {});
      return;
    }
    if (this.state === "terminated") return;
    this.clearInviteTimers();
    if (this.ringTimer !== undefined) clearTimeout(this.ringTimer);
    this.ringTimer = undefined;
    this.acceptDialog({ response });

    if (this.cancelRequested !== undefined) {
      // The call connected just as we gave up: hang it up cleanly.
      const reason = this.cancelRequested;
      void this.sendBye().finally(() =>
        this.finish(
          reason === "no_answer"
            ? { kind: "no_answer", detail: "No answer within the ring timeout" }
            : {
                kind: "failed",
                detail: "Call canceled",
                failure: unexplained("Call canceled"),
              },
        ),
      );
      return;
    }
    this.finish({
      kind: "answered",
      answerSdp: response.body,
      answerContentType: getHeader({ message: response, name: "content-type" }),
    });
  }

  /** The dialog a 2xx establishes; ACKs it. */
  private acceptDialog({ response }: { response: SipResponse }): void {
    this.captureRemoteTag({ response });
    const contact = getHeader({ message: response, name: "contact" });
    this.remoteTarget =
      contact === undefined
        ? this.options.targetUri
        : extractUri({ value: contact });
    this.routeSet = getHeaders({
      message: response,
      name: "record-route",
    }).toReversed();
    this.state = "confirmed";
    this.sendAckForTwoHundred();
  }

  private cancel({ reason }: { reason: "no_answer" | "aborted" }): void {
    if (this.settled || this.cancelRequested !== undefined) return;
    // The ring time ran out without a sign of life: that is not "no answer".
    if (reason === "no_answer" && !this.heard) {
      this.giveUpUnanswered();
      return;
    }
    this.cancelRequested = reason;
    // RFC 3261 9.1: CANCEL only after a provisional response.
    if (this.gotProvisional) this.sendCancel();
    // Whatever the trunk does, do not hang forever.
    this.cancelGuard = setTimeout(
      () =>
        this.finish(
          reason === "no_answer"
            ? { kind: "no_answer", detail: "No answer within the ring timeout" }
            : {
                kind: "failed",
                detail: "Call canceled",
                failure: unexplained("Call canceled"),
              },
        ),
      Math.min(10 * this.options.endpoint.t1Ms, 5000),
    );
  }

  private sendCancel(): void {
    const invite = this.inviteRequest;
    if (invite === undefined || this.cancelSent) return;
    this.cancelSent = true;
    const request: SipRequest = {
      kind: "request",
      method: "CANCEL",
      uri: invite.uri,
      headers: [
        {
          name: "via",
          value: this.options.endpoint.viaHeader({ branch: this.inviteBranch }),
        },
        { name: "max-forwards", value: "70" },
        {
          name: "from",
          value: getHeader({ message: invite, name: "from" }) ?? "",
        },
        { name: "to", value: getHeader({ message: invite, name: "to" }) ?? "" },
        { name: "call-id", value: this.callId },
        { name: "cseq", value: `${this.localCseq} CANCEL` },
        { name: "user-agent", value: this.options.endpoint.userAgent },
      ],
      body: "",
    };
    // The 487 on the INVITE transaction decides the outcome; this only
    // makes sure the CANCEL itself is retransmitted until acknowledged.
    this.options.endpoint
      .request({ message: request, timeoutMs: 5000 })
      .catch(() => {});
  }

  private sendNonTwoHundredAck({ response }: { response: SipResponse }): void {
    const invite = this.inviteRequest;
    if (invite === undefined) return;
    const to =
      getHeader({ message: response, name: "to" }) ??
      getHeader({ message: invite, name: "to" }) ??
      "";
    const ack: SipRequest = {
      kind: "request",
      method: "ACK",
      uri: invite.uri,
      headers: [
        {
          name: "via",
          value: this.options.endpoint.viaHeader({ branch: this.inviteBranch }),
        },
        { name: "max-forwards", value: "70" },
        {
          name: "from",
          value: getHeader({ message: invite, name: "from" }) ?? "",
        },
        { name: "to", value: to },
        { name: "call-id", value: this.callId },
        { name: "cseq", value: `${this.localCseq} ACK` },
      ],
      body: "",
    };
    this.options.endpoint.send({ message: ack }).catch(() => {});
  }

  private dialogHeaders({
    method,
    cseq,
  }: {
    method: string;
    cseq: number;
  }): SipHeader[] {
    const { endpoint } = this.options;
    const to = `<${this.options.targetUri}>${this.remoteTag ? `;tag=${this.remoteTag}` : ""}`;
    const headers: SipHeader[] = [
      { name: "via", value: endpoint.viaHeader({ branch: newBranch() }) },
      { name: "max-forwards", value: "70" },
    ];
    for (const route of this.routeSet)
      headers.push({ name: "route", value: route });
    headers.push(
      { name: "from", value: this.fromHeader() },
      { name: "to", value: to },
      { name: "call-id", value: this.callId },
      { name: "cseq", value: `${cseq} ${method}` },
      { name: "user-agent", value: endpoint.userAgent },
    );
    return headers;
  }

  private sendAckForTwoHundred(): void {
    const ack: SipRequest = {
      kind: "request",
      method: "ACK",
      uri: this.remoteTarget ?? this.options.targetUri,
      headers: this.dialogHeaders({ method: "ACK", cseq: this.localCseq }),
      body: "",
    };
    this.ackRequest = ack;
    this.options.endpoint.send({ message: ack }).catch(() => {});
  }

  // ------------------------------------------------------------- in dialog

  private async sendBye(): Promise<void> {
    const { endpoint } = this.options;
    const uri = this.remoteTarget ?? this.options.targetUri;
    const attempt = async (): Promise<SipResponse> => {
      this.localCseq++;
      const headers = this.dialogHeaders({
        method: "BYE",
        cseq: this.localCseq,
      });
      const authHeader = this.authHeaderFor({ method: "BYE", uri });
      if (authHeader) headers.push(authHeader);
      return endpoint.request({
        message: { kind: "request", method: "BYE", uri, headers, body: "" },
        timeoutMs: 5000,
      });
    };
    try {
      let response = await attempt();
      if (
        (response.status === 401 || response.status === 407) &&
        this.options.credentials !== undefined
      ) {
        const proxy = response.status === 407;
        const challenge = selectChallenge({
          values: getHeaders({
            message: response,
            name: proxy ? "proxy-authenticate" : "www-authenticate",
          }),
        });
        if (challenge !== undefined) {
          this.auth = {
            challenge,
            headerName: proxy ? "proxy-authorization" : "authorization",
            nonceCount: 0,
          };
          response = await attempt();
        }
      }
    } catch (error) {
      if (!(error instanceof SipTimeoutError)) {
        endpoint.debug(`BYE failed: ${extractErrorMessage(error)}`);
      }
    } finally {
      this.terminate();
    }
  }

  private handleDialogRequest({ request }: { request: SipRequest }): void {
    const { endpoint, callbacks } = this.options;
    const cseq = parseCSeq({ message: request });
    const cacheKey = `${cseq?.sequence ?? 0}|${request.method}`;

    if (request.method === "ACK") {
      const sequence = cseq?.sequence;
      if (sequence !== undefined) {
        const timer = this.pendingTwoHundreds.get(sequence);
        if (timer !== undefined) clearTimeout(timer);
        this.pendingTwoHundreds.delete(sequence);
      }
      return;
    }
    const cached = this.remoteResponses.get(cacheKey);
    if (cached !== undefined) {
      endpoint.send({ message: cached }).catch(() => {});
      return;
    }
    const reply = (response: SipResponse) => {
      this.remoteResponses.set(cacheKey, response);
      endpoint.send({ message: response }).catch(() => {});
      return response;
    };
    const toTag = this.localTag;

    switch (request.method) {
      case "BYE": {
        reply(
          endpoint.buildResponse({ request, status: 200, reason: "OK", toTag }),
        );
        if (this.state !== "terminated") {
          this.terminate();
          callbacks.onRemoteBye();
        }
        break;
      }
      case "INVITE":
      case "UPDATE": {
        if (request.body.length > 0)
          callbacks.onRemoteSdp({ sdp: request.body });
        // Keep media exactly as negotiated: answer with our own SDP unchanged.
        const response = reply(
          endpoint.buildResponse({
            request,
            status: 200,
            reason: "OK",
            toTag,
            extraHeaders: [
              {
                name: "contact",
                value: `<${endpoint.contactUri({ user: this.options.fromUser })}>`,
              },
              { name: "allow", value: ALLOW },
              { name: "content-type", value: "application/sdp" },
            ],
            body: this.localSdp,
          }),
        );
        if (request.method === "INVITE" && cseq !== undefined)
          this.retransmitTwoHundred({ response, sequence: cseq.sequence });
        break;
      }
      case "OPTIONS": {
        reply(
          endpoint.buildResponse({
            request,
            status: 200,
            reason: "OK",
            toTag,
            extraHeaders: [{ name: "allow", value: ALLOW }],
          }),
        );
        break;
      }
      case "INFO": {
        const digit = parseInfoDigit({
          contentType: getHeader({ message: request, name: "content-type" }),
          body: request.body,
        });
        reply(
          endpoint.buildResponse({ request, status: 200, reason: "OK", toTag }),
        );
        if (digit !== undefined) callbacks.onInfoDigit({ digit });
        break;
      }
      case "NOTIFY":
      case "MESSAGE": {
        reply(
          endpoint.buildResponse({ request, status: 200, reason: "OK", toTag }),
        );
        break;
      }
      default: {
        reply(
          endpoint.buildResponse({
            request,
            status: 405,
            reason: "Method Not Allowed",
            toTag,
            extraHeaders: [{ name: "allow", value: ALLOW }],
          }),
        );
      }
    }
  }

  /** RFC 3261 13.3.1.4: resend a 2xx to an INVITE until its ACK arrives. */
  private retransmitTwoHundred({
    response,
    sequence,
  }: {
    response: SipResponse;
    sequence: number;
  }): void {
    const { endpoint } = this.options;
    if (endpoint.isReliable) return;
    let interval = endpoint.t1Ms;
    let elapsed = 0;
    const step = () => {
      elapsed += interval;
      if (elapsed > 64 * endpoint.t1Ms || this.state === "terminated") {
        this.pendingTwoHundreds.delete(sequence);
        return;
      }
      endpoint.send({ message: response }).catch(() => {});
      interval = Math.min(interval * 2, endpoint.t2Ms);
      this.pendingTwoHundreds.set(sequence, setTimeout(step, interval));
    };
    this.pendingTwoHundreds.set(sequence, setTimeout(step, interval));
  }

  // --------------------------------------------------------------- cleanup

  private finish(outcome: InviteOutcome): void {
    if (this.settled) return;
    this.settled = true;
    this.clearInviteTimers();
    if (this.ringTimer !== undefined) clearTimeout(this.ringTimer);
    if (this.cancelGuard !== undefined) clearTimeout(this.cancelGuard);
    this.ringTimer = undefined;
    this.cancelGuard = undefined;
    // Without any answer the server may still be there, only slow: keep
    // listening, so that a late answer does not leave a call ringing.
    if (!this.heard) this.abandoned = true;
    else if (outcome.kind !== "answered") this.terminate();
    this.settle?.(outcome);
  }

  private terminate(): void {
    this.state = "terminated";
    this.clearInviteTimers();
    if (this.ringTimer !== undefined) clearTimeout(this.ringTimer);
    this.ringTimer = undefined;
    for (const timer of this.pendingTwoHundreds.values()) clearTimeout(timer);
    this.pendingTwoHundreds.clear();
    this.unregisterInvite?.();
    // Keep answering retransmitted BYEs briefly, then drop the dialog.
    const unregisterDialog = this.unregisterDialog;
    this.unregisterDialog = undefined;
    if (unregisterDialog) setTimeout(unregisterDialog, 2000).unref();
  }

  /** Whether the dialog is over (BYE either way, failure, or cancel). */
  get isTerminated(): boolean {
    return this.state === "terminated";
  }
}

const isDigit = (value: string) =>
  value.length === 1 && "0123456789*#ABCDabcd".includes(value);

/** Decode a SIP INFO DTMF body (`application/dtmf-relay` or `application/dtmf`). */
export function parseInfoDigit({
  contentType,
  body,
}: {
  contentType: string | undefined;
  body: string;
}): string | undefined {
  const type = contentType?.split(";")[0].trim().toLowerCase();
  if (type === "application/dtmf-relay") {
    for (const line of body.split(/\r?\n/)) {
      const [key, value] = line.split("=").map((part) => part.trim());
      if (
        key?.toLowerCase() === "signal" &&
        value !== undefined &&
        isDigit(value)
      ) {
        return value.toUpperCase();
      }
    }
    return undefined;
  }
  if (type === "application/dtmf") {
    const value = body.trim();
    return isDigit(value) ? value.toUpperCase() : undefined;
  }
  return undefined;
}
