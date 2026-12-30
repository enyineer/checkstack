/**
 * SIP message model, parser and serializer (RFC 3261 section 7, 25).
 *
 * Handles header folding, compact header names, multiple headers and
 * comma-separated lists for the headers that allow it (Via, Route,
 * Record-Route), and stream framing for TCP.
 */
export interface SipHeader {
    /** Lower-case long-form name, e.g. `call-id`. */
    name: string;
    value: string;
}
export interface SipRequest {
    kind: "request";
    method: string;
    uri: string;
    headers: SipHeader[];
    body: string;
}
export interface SipResponse {
    kind: "response";
    status: number;
    reason: string;
    headers: SipHeader[];
    body: string;
}
export type SipMessage = SipRequest | SipResponse;
export declare function displayHeaderName({ name }: {
    name: string;
}): string;
/** Normalize a raw header name to lower-case long form. */
export declare function normalizeHeaderName({ name }: {
    name: string;
}): string;
/**
 * Split a header value on top-level commas, ignoring commas inside quoted
 * strings and `<...>` URIs.
 */
export declare function splitHeaderList({ value }: {
    value: string;
}): string[];
export declare class SipParseError extends Error {
}
/** Parse one complete SIP message (header block + body). */
export declare function parseSipMessage({ text }: {
    text: string;
}): SipMessage;
/** Serialize a message. `Content-Length` is always (re)computed. */
export declare function serializeSipMessage({ message, }: {
    message: SipMessage;
}): string;
export declare function getHeader({ message, name, }: {
    message: SipMessage;
    name: string;
}): string | undefined;
export declare function getHeaders({ message, name, }: {
    message: SipMessage;
    name: string;
}): string[];
/** Parameters of a header value, e.g. `;tag=abc;lr` -> `{ tag: "abc", lr: "" }`. */
export declare function headerParams({ value, }: {
    value: string;
}): Record<string, string>;
/** The URI inside `<...>` (or the bare addr-spec) of a From/To/Contact/Route value. */
export declare function extractUri({ value }: {
    value: string;
}): string;
export interface ParsedCSeq {
    sequence: number;
    method: string;
}
export declare function parseCSeq({ message, }: {
    message: SipMessage;
}): ParsedCSeq | undefined;
/** Branch parameter of the topmost Via. */
export declare function topViaBranch({ message, }: {
    message: SipMessage;
}): string | undefined;
/**
 * Extract complete messages from a TCP byte stream. Returns the parsed
 * messages and the unconsumed remainder (keep it for the next chunk).
 */
export declare function extractStreamMessages({ buffer }: {
    buffer: Buffer;
}): {
    messages: SipMessage[];
    rest: Buffer;
};
