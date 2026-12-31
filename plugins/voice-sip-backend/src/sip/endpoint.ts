import { extractErrorMessage } from "@checkstack/common";
/**
 * A SIP endpoint: one transport towards the trunk plus message dispatch.
 *
 * - Responses are routed to whoever registered the request's transaction key
 *   (`branch|METHOD`).
 * - Requests are routed to the dialog registered for their Call-ID; anything
 *   else gets the stateless answer a UAC owes (OPTIONS 200, otherwise 481).
 * - Non-INVITE client transactions (BYE, CANCEL, REGISTER, OPTIONS) with
 *   RFC 3261 retransmission timers live here (`request`).
 *
 * Pod-local by nature (socket + in-flight transactions of the calls running on
 * this pod); durable call state is reported through CallEvents elsewhere.
 */
import { randomBytes } from "node:crypto";
import {
  getHeader,
  getHeaders,
  type SipHeader,
  type SipMessage,
  type SipRequest,
  type SipResponse,
  parseCSeq,
  topViaBranch,
} from "./message";
import {
  openTransport,
  type SipTransport,
  type SipTransportKind,
} from "./transport";

export interface SipEndpointOptions {
  transport: SipTransportKind;
  /** IP address of the server (see `resolve.ts`). */
  address: string;
  family: 4 | 6;
  port: number;
  /** Longest a TCP connect may take. */
  connectTimeoutMs?: number;
  localPort?: number;
  bindAddress?: string;
  /** Host advertised in Via and Contact (public address for NAT). */
  advertisedAddress: string;
  userAgent?: string;
  /** RFC 3261 T1 (round-trip estimate). Tests shrink it. */
  t1Ms?: number;
  t2Ms?: number;
  /** Called for diagnostics only; never receives credentials. */
  debug?: (message: string) => void;
}

export type ResponseHandler = (response: SipResponse) => void;
export type RequestHandler = (request: SipRequest) => void;

export class SipTimeoutError extends Error {}

export function newBranch(): string {
  return `z9hG4bK${randomBytes(8).toString("hex")}`;
}

export function newTag(): string {
  return randomBytes(6).toString("hex");
}

export class SipEndpoint {
  readonly t1Ms: number;
  readonly t2Ms: number;
  readonly userAgent: string;
  private readonly responseHandlers = new Map<string, ResponseHandler>();
  private readonly dialogHandlers = new Map<string, RequestHandler>();
  private transport!: SipTransport;
  private closed = false;
  private closeListeners = new Set<(reason: string) => void>();

  private constructor(private readonly options: SipEndpointOptions) {
    this.t1Ms = options.t1Ms ?? 500;
    this.t2Ms = options.t2Ms ?? 4000;
    this.userAgent = options.userAgent ?? "Checkstack-SIP";
  }

  static async create(options: SipEndpointOptions): Promise<SipEndpoint> {
    const endpoint = new SipEndpoint(options);
    endpoint.transport = await openTransport({
      kind: options.transport,
      address: options.address,
      family: options.family,
      port: options.port,
      connectTimeoutMs: options.connectTimeoutMs,
      localPort: options.localPort,
      bindAddress: options.bindAddress,
      onMessage: ({ message }) => endpoint.dispatch({ message }),
      onClose: ({ reason }) => endpoint.handleTransportClosed({ reason }),
    });
    return endpoint;
  }

  get localPort(): number {
    return this.transport.localPort;
  }

  get advertisedAddress(): string {
    return this.options.advertisedAddress;
  }

  get transportKind(): SipTransportKind {
    return this.transport.kind;
  }

  get isReliable(): boolean {
    return this.transport.kind === "tcp";
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** The resolved address of the trunk. */
  get remoteAddress(): string {
    return this.transport.remoteAddress;
  }

  /** `host:port` for Via sent-by and Contact, with IPv6 bracketed. */
  get sentBy(): string {
    const host = this.options.advertisedAddress.includes(":")
      ? `[${this.options.advertisedAddress}]`
      : this.options.advertisedAddress;
    return `${host}:${this.transport.localPort}`;
  }

  viaHeader({ branch }: { branch: string }): string {
    return `SIP/2.0/${this.transport.kind.toUpperCase()} ${this.sentBy};branch=${branch};rport`;
  }

  contactUri({ user }: { user: string }): string {
    return `sip:${user}@${this.sentBy};transport=${this.transport.kind}`;
  }

  debug(message: string): void {
    this.options.debug?.(message);
  }

  async send({ message }: { message: SipMessage }): Promise<void> {
    if (this.closed) throw new Error("SIP endpoint is closed");
    await this.transport.send({ message });
  }

  registerTransaction({
    branch,
    method,
    handler,
  }: {
    branch: string;
    method: string;
    handler: ResponseHandler;
  }): () => void {
    const key = `${branch}|${method}`;
    this.responseHandlers.set(key, handler);
    return () => {
      if (this.responseHandlers.get(key) === handler)
        this.responseHandlers.delete(key);
    };
  }

  registerDialog({
    callId,
    handler,
  }: {
    callId: string;
    handler: RequestHandler;
  }): () => void {
    this.dialogHandlers.set(callId, handler);
    return () => {
      if (this.dialogHandlers.get(callId) === handler)
        this.dialogHandlers.delete(callId);
    };
  }

  onClose({ listener }: { listener: (reason: string) => void }): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  /**
   * Send a non-INVITE request and wait for its final response, retransmitting
   * over UDP (RFC 3261 17.1.2). Rejects with `SipTimeoutError` after Timer F
   * (64 x T1) or `timeoutMs`, whichever is shorter.
   */
  request({
    message,
    timeoutMs,
  }: {
    message: SipRequest;
    timeoutMs?: number;
  }): Promise<SipResponse> {
    const branch = topViaBranch({ message });
    if (branch === undefined)
      return Promise.reject(new Error("Request has no Via branch"));
    return new Promise<SipResponse>((resolve, reject) => {
      let interval = this.t1Ms;
      let retransmit: ReturnType<typeof setTimeout> | undefined;
      let provisional = false;
      const limit = Math.min(timeoutMs ?? Infinity, 64 * this.t1Ms);
      const finish = (action: () => void) => {
        if (retransmit !== undefined) clearTimeout(retransmit);
        clearTimeout(deadline);
        unregister();
        action();
      };
      const unregister = this.registerTransaction({
        branch,
        method: message.method,
        handler: (response) => {
          if (response.status < 200) {
            provisional = true;
            return;
          }
          finish(() => resolve(response));
        },
      });
      const deadline = setTimeout(
        () =>
          finish(() =>
            reject(
              new SipTimeoutError(
                `No response to ${message.method} within ${limit} ms`,
              ),
            ),
          ),
        limit,
      );
      const attempt = () => {
        this.send({ message }).catch((error: unknown) =>
          finish(() => reject(new Error(extractErrorMessage(error)))),
        );
        if (this.isReliable) return;
        retransmit = setTimeout(() => {
          interval = Math.min(interval * 2, this.t2Ms);
          if (provisional) interval = this.t2Ms;
          attempt();
        }, interval);
      };
      attempt();
    });
  }

  /** Build a response to `request` (copies Via, From, To, Call-ID, CSeq). */
  buildResponse({
    request,
    status,
    reason,
    extraHeaders = [],
    body = "",
    toTag,
  }: {
    request: SipRequest;
    status: number;
    reason: string;
    extraHeaders?: SipHeader[];
    body?: string;
    toTag?: string;
  }): SipResponse {
    const headers: SipHeader[] = [];
    for (const via of getHeaders({ message: request, name: "via" })) {
      headers.push({ name: "via", value: via });
    }
    for (const name of ["from", "to", "call-id", "cseq"]) {
      const value = getHeader({ message: request, name });
      if (value === undefined) continue;
      if (name === "to" && toTag !== undefined && !/;\s*tag=/i.test(value)) {
        headers.push({ name, value: `${value};tag=${toTag}` });
      } else {
        headers.push({ name, value });
      }
    }
    headers.push(
      { name: "user-agent", value: this.userAgent },
      ...extraHeaders,
    );
    return { kind: "response", status, reason, headers, body };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.transport.close();
    this.responseHandlers.clear();
    this.dialogHandlers.clear();
  }

  private handleTransportClosed({ reason }: { reason: string }): void {
    if (this.closed) return;
    this.closed = true;
    for (const listener of this.closeListeners) listener(reason);
  }

  private dispatch({ message }: { message: SipMessage }): void {
    if (this.closed) return;
    if (message.kind === "response") {
      const branch = topViaBranch({ message });
      const cseq = parseCSeq({ message });
      if (branch === undefined || cseq === undefined) return;
      this.responseHandlers.get(`${branch}|${cseq.method}`)?.(message);
      return;
    }
    const callId = getHeader({ message, name: "call-id" });
    const dialogHandler =
      callId === undefined ? undefined : this.dialogHandlers.get(callId);
    if (dialogHandler !== undefined) {
      dialogHandler(message);
      return;
    }
    this.answerStateless({ request: message });
  }

  private answerStateless({ request }: { request: SipRequest }): void {
    if (request.method === "ACK") return;
    const response =
      request.method === "OPTIONS"
        ? this.buildResponse({
            request,
            status: 200,
            reason: "OK",
            extraHeaders: [
              {
                name: "allow",
                value: "INVITE, ACK, CANCEL, BYE, OPTIONS, INFO, UPDATE",
              },
            ],
            toTag: newTag(),
          })
        : this.buildResponse({
            request,
            status: 481,
            reason: "Call/Transaction Does Not Exist",
            toTag: newTag(),
          });
    this.send({ message: response }).catch(() => {});
  }
}
