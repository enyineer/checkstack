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

const COMPACT_NAMES: Record<string, string> = {
  i: "call-id",
  m: "contact",
  e: "content-encoding",
  l: "content-length",
  c: "content-type",
  f: "from",
  s: "subject",
  k: "supported",
  t: "to",
  v: "via",
};

/** Headers whose value may be a comma-separated list of independent entries. */
const LIST_HEADERS = new Set(["via", "route", "record-route"]);

const DISPLAY_NAMES: Record<string, string> = {
  "call-id": "Call-ID",
  cseq: "CSeq",
  "www-authenticate": "WWW-Authenticate",
  "max-forwards": "Max-Forwards",
  "user-agent": "User-Agent",
  "content-type": "Content-Type",
  "content-length": "Content-Length",
  "record-route": "Record-Route",
  "proxy-authenticate": "Proxy-Authenticate",
  "proxy-authorization": "Proxy-Authorization",
};

export function displayHeaderName({ name }: { name: string }): string {
  return (
    DISPLAY_NAMES[name] ??
    name
      .split("-")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join("-")
  );
}

/** Normalise a raw header name to lower-case long form. */
export function normalizeHeaderName({ name }: { name: string }): string {
  const lower = name.trim().toLowerCase();
  return COMPACT_NAMES[lower] ?? lower;
}

/**
 * Split a header value on top-level commas, ignoring commas inside quoted
 * strings and `<...>` URIs.
 */
export function splitHeaderList({ value }: { value: string }): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  let angleDepth = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === "\\" && inQuotes) {
      current += character + (value[index + 1] ?? "");
      index++;
      continue;
    }
    if (character === '"') inQuotes = !inQuotes;
    else if (!inQuotes && character === "<") angleDepth++;
    else if (!inQuotes && character === ">")
      angleDepth = Math.max(0, angleDepth - 1);
    if (character === "," && !inQuotes && angleDepth === 0) {
      if (current.trim().length > 0) parts.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
}

export class SipParseError extends Error {}

/** Parse one complete SIP message (header block + body). */
export function parseSipMessage({ text }: { text: string }): SipMessage {
  const separator = text.indexOf("\r\n\r\n");
  const lenientSeparator = text.indexOf("\n\n");
  let headerText: string;
  let bodyText: string;
  if (
    separator !== -1 &&
    (lenientSeparator === -1 || separator <= lenientSeparator)
  ) {
    headerText = text.slice(0, separator);
    bodyText = text.slice(separator + 4);
  } else if (lenientSeparator === -1) {
    headerText = text;
    bodyText = "";
  } else {
    headerText = text.slice(0, lenientSeparator);
    bodyText = text.slice(lenientSeparator + 2);
  }

  // Unfold: a line starting with SP or HT continues the previous header.
  const rawLines = headerText.split(/\r?\n/);
  const lines: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += ` ${line.trim()}`;
    } else {
      lines.push(line);
    }
  }
  // Tolerate leading CRLF keep-alives.
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  if (lines.length === 0) throw new SipParseError("Empty SIP message");

  const startLine = lines[0];
  const headers: SipHeader[] = [];
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(":");
    if (colon <= 0) throw new SipParseError(`Malformed header line: ${line}`);
    const name = normalizeHeaderName({ name: line.slice(0, colon) });
    const value = line.slice(colon + 1).trim();
    if (LIST_HEADERS.has(name)) {
      for (const entry of splitHeaderList({ value }))
        headers.push({ name, value: entry });
    } else {
      headers.push({ name, value });
    }
  }

  const contentLengthHeader = headers.find(
    (header) => header.name === "content-length",
  );
  let body = bodyText;
  if (contentLengthHeader !== undefined) {
    const length = Number.parseInt(contentLengthHeader.value, 10);
    if (Number.isFinite(length) && length >= 0) {
      body = Buffer.from(bodyText, "utf8").subarray(0, length).toString("utf8");
    }
  }

  if (/^SIP\/2\.0 /i.test(startLine)) {
    const [, statusText = "", ...reasonParts] = startLine.split(" ");
    const status = Number.parseInt(statusText, 10);
    if (!Number.isInteger(status) || status < 100 || status > 699) {
      throw new SipParseError(`Malformed status line: ${startLine}`);
    }
    return {
      kind: "response",
      status,
      reason: reasonParts.join(" ").trim(),
      headers,
      body,
    };
  }
  const requestMatch = /^([A-Za-z]+)\s+(\S+)\s+SIP\/2\.0$/i.exec(startLine);
  if (requestMatch) {
    return {
      kind: "request",
      method: requestMatch[1].toUpperCase(),
      uri: requestMatch[2],
      headers,
      body,
    };
  }
  throw new SipParseError(`Malformed start line: ${startLine}`);
}

/** Serialize a message. `Content-Length` is always (re)computed. */
export function serializeSipMessage({
  message,
}: {
  message: SipMessage;
}): string {
  const startLine =
    message.kind === "request"
      ? `${message.method} ${message.uri} SIP/2.0`
      : `SIP/2.0 ${message.status} ${message.reason}`;
  const lines = [startLine];
  for (const header of message.headers) {
    if (header.name === "content-length") continue;
    lines.push(`${displayHeaderName({ name: header.name })}: ${header.value}`);
  }
  lines.push(
    `Content-Length: ${Buffer.byteLength(message.body, "utf8")}`,
    "",
    message.body,
  );
  return lines.join("\r\n");
}

export function getHeader({
  message,
  name,
}: {
  message: SipMessage;
  name: string;
}): string | undefined {
  const wanted = normalizeHeaderName({ name });
  return message.headers.find((header) => header.name === wanted)?.value;
}

export function getHeaders({
  message,
  name,
}: {
  message: SipMessage;
  name: string;
}): string[] {
  const wanted = normalizeHeaderName({ name });
  return message.headers
    .filter((header) => header.name === wanted)
    .map((header) => header.value);
}

/** Parameters of a header value, e.g. `;tag=abc;lr` -> `{ tag: "abc", lr: "" }`. */
export function headerParams({
  value,
}: {
  value: string;
}): Record<string, string> {
  const source = value.includes(">")
    ? value.slice(value.lastIndexOf(">") + 1)
    : value;
  const params: Record<string, string> = {};
  for (const piece of source.split(";").slice(1)) {
    const equals = piece.indexOf("=");
    const key = (equals === -1 ? piece : piece.slice(0, equals))
      .trim()
      .toLowerCase();
    if (key.length === 0) continue;
    params[key] =
      equals === -1
        ? ""
        : piece
            .slice(equals + 1)
            .trim()
            .replaceAll(/^"|"$/g, "");
  }
  return params;
}

/** The URI inside `<...>` (or the bare addr-spec) of a From/To/Contact/Route value. */
export function extractUri({ value }: { value: string }): string {
  const open = value.indexOf("<");
  const close = open === -1 ? -1 : value.indexOf(">", open);
  if (open !== -1 && close !== -1) return value.slice(open + 1, close);
  return value.split(";")[0].trim();
}

export interface ParsedCSeq {
  sequence: number;
  method: string;
}

export function parseCSeq({
  message,
}: {
  message: SipMessage;
}): ParsedCSeq | undefined {
  const value = getHeader({ message, name: "cseq" });
  if (value === undefined) return undefined;
  const match = /^(\d+)\s+(\S+)/.exec(value.trim());
  if (!match) return undefined;
  return {
    sequence: Number.parseInt(match[1], 10),
    method: match[2].toUpperCase(),
  };
}

/** Branch parameter of the topmost Via. */
export function topViaBranch({
  message,
}: {
  message: SipMessage;
}): string | undefined {
  const via = getHeader({ message, name: "via" });
  if (via === undefined) return undefined;
  return headerParams({ value: via }).branch;
}

/**
 * Extract complete messages from a TCP byte stream. Returns the parsed
 * messages and the unconsumed remainder (keep it for the next chunk).
 */
export function extractStreamMessages({ buffer }: { buffer: Buffer }): {
  messages: SipMessage[];
  rest: Buffer;
} {
  const messages: SipMessage[] = [];
  let rest = buffer;
  for (;;) {
    // Skip keep-alive CRLFs between messages (RFC 5626).
    let start = 0;
    while (
      start < rest.length &&
      (rest[start] === 0x0D || rest[start] === 0x0A)
    )
      start++;
    if (start > 0) rest = rest.subarray(start);
    const headerEnd = rest.indexOf("\r\n\r\n");
    if (headerEnd === -1) break;
    const headerText = rest.subarray(0, headerEnd).toString("utf8");
    const lengthMatch = /^(?:content-length|l)\s*:\s*(\d+)/im.exec(headerText);
    const bodyLength = lengthMatch ? Number.parseInt(lengthMatch[1], 10) : 0;
    const total = headerEnd + 4 + bodyLength;
    if (rest.length < total) break;
    const raw = rest.subarray(0, total).toString("utf8");
    rest = rest.subarray(total);
    try {
      messages.push(parseSipMessage({ text: raw }));
    } catch {
      // Drop an unparseable frame but keep the stream in sync.
    }
  }
  return { messages, rest };
}
