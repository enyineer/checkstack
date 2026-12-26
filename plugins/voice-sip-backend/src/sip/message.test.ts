import { describe, expect, it } from "bun:test";
import {
  extractStreamMessages,
  extractUri,
  getHeader,
  getHeaders,
  headerParams,
  parseCSeq,
  parseSipMessage,
  serializeSipMessage,
  splitHeaderList,
  topViaBranch,
  type SipRequest,
  type SipResponse,
} from "./message";

const RESPONSE = [
  "SIP/2.0 200 OK",
  "Via: SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bKtop;rport=5060, SIP/2.0/UDP 10.0.0.6;branch=z9hG4bKsecond",
  "v: SIP/2.0/UDP 10.0.0.7;branch=z9hG4bKthird",
  'f: "Alice" <sip:alice@example.com>;tag=abc',
  "t: <sip:bob@example.com>;tag=xyz",
  "i: call-1@host",
  "CSeq: 314159 INVITE",
  "m: <sip:bob@10.0.0.9:5060;transport=udp>",
  "Record-Route: <sip:proxy2.example.com;lr>, <sip:proxy1.example.com;lr>",
  "Subject: a very long",
  "  folded subject",
  "c: application/sdp",
  "l: 5",
  "",
  "v=0\r\n",
].join("\r\n");

describe("SIP parsing", () => {
  it("parses a response with compact headers, folding, multiple and comma-joined Via/Record-Route", () => {
    const message = parseSipMessage({ text: RESPONSE }) as SipResponse;
    expect(message.kind).toBe("response");
    expect(message.status).toBe(200);
    expect(message.reason).toBe("OK");
    expect(getHeaders({ message, name: "via" })).toEqual([
      "SIP/2.0/UDP 10.0.0.5:5060;branch=z9hG4bKtop;rport=5060",
      "SIP/2.0/UDP 10.0.0.6;branch=z9hG4bKsecond",
      "SIP/2.0/UDP 10.0.0.7;branch=z9hG4bKthird",
    ]);
    expect(topViaBranch({ message })).toBe("z9hG4bKtop");
    expect(getHeader({ message, name: "Call-ID" })).toBe("call-1@host");
    expect(getHeader({ message, name: "i" })).toBe("call-1@host");
    expect(getHeader({ message, name: "subject" })).toBe(
      "a very long folded subject",
    );
    expect(getHeaders({ message, name: "record-route" })).toEqual([
      "<sip:proxy2.example.com;lr>",
      "<sip:proxy1.example.com;lr>",
    ]);
    expect(getHeader({ message, name: "content-type" })).toBe(
      "application/sdp",
    );
    expect(message.body).toBe("v=0\r\n");
    expect(parseCSeq({ message })).toEqual({
      sequence: 314_159,
      method: "INVITE",
    });
  });

  it("parses a request and truncates the body to Content-Length", () => {
    const text = [
      "OPTIONS sip:bob@example.com SIP/2.0",
      "Via: SIP/2.0/TCP host;branch=z9hG4bK1",
      "Content-Length: 3",
      "",
      "abcdef",
    ].join("\r\n");
    const message = parseSipMessage({ text }) as SipRequest;
    expect(message.kind).toBe("request");
    expect(message.method).toBe("OPTIONS");
    expect(message.uri).toBe("sip:bob@example.com");
    expect(message.body).toBe("abc");
  });

  it("tolerates bare LF line endings", () => {
    const message = parseSipMessage({
      text: "SIP/2.0 180 Ringing\nCSeq: 1 INVITE\nContent-Length: 0\n\n",
    });
    expect(message.kind === "response" && message.status).toBe(180);
  });

  it("splits header lists only on top-level commas", () => {
    expect(
      splitHeaderList({
        value:
          '"Smith, John" <sip:a@x>;p="1,2", <sip:b@x;maddr=1,2>, <sip:c@x>',
      }),
    ).toEqual([
      '"Smith, John" <sip:a@x>;p="1,2"',
      "<sip:b@x;maddr=1,2>",
      "<sip:c@x>",
    ]);
  });

  it("rejects garbage", () => {
    expect(() => parseSipMessage({ text: "hello" })).toThrow();
    expect(() => parseSipMessage({ text: "" })).toThrow();
  });

  it("reads header parameters and URIs", () => {
    expect(
      headerParams({ value: '"A" <sip:a@x;transport=udp>;tag=t1;lr' }),
    ).toEqual({ tag: "t1", lr: "" });
    expect(
      headerParams({ value: "SIP/2.0/UDP h:5060;branch=b;rport" }),
    ).toEqual({ branch: "b", rport: "" });
    expect(extractUri({ value: '"A" <sip:a@x;transport=udp>;tag=t1' })).toBe(
      "sip:a@x;transport=udp",
    );
    expect(extractUri({ value: "sip:a@x;tag=1" })).toBe("sip:a@x");
  });
});

describe("SIP serialization", () => {
  it("round-trips and always recomputes Content-Length with canonical header names", () => {
    const request: SipRequest = {
      kind: "request",
      method: "INVITE",
      uri: "sip:bob@example.com",
      headers: [
        { name: "via", value: "SIP/2.0/UDP h;branch=z9hG4bK1" },
        { name: "call-id", value: "abc" },
        { name: "cseq", value: "1 INVITE" },
        { name: "content-length", value: "999" },
        { name: "max-forwards", value: "70" },
      ],
      body: "héllo",
    };
    const text = serializeSipMessage({ message: request });
    expect(text).toContain("Call-ID: abc\r\n");
    expect(text).toContain("CSeq: 1 INVITE\r\n");
    expect(text).toContain("Max-Forwards: 70\r\n");
    expect(text).toContain("Content-Length: 6\r\n");
    expect(text).not.toContain("999");
    const parsed = parseSipMessage({ text }) as SipRequest;
    expect(parsed.body).toBe("héllo");
    expect(parsed.method).toBe("INVITE");
  });
});

describe("TCP stream framing", () => {
  it("extracts back-to-back messages, keeps a partial tail and skips keep-alive CRLFs", () => {
    const a = serializeSipMessage({
      message: {
        kind: "response",
        status: 180,
        reason: "Ringing",
        headers: [{ name: "cseq", value: "1 INVITE" }],
        body: "",
      },
    });
    const b = serializeSipMessage({
      message: {
        kind: "response",
        status: 200,
        reason: "OK",
        headers: [{ name: "cseq", value: "1 INVITE" }],
        body: "v=0\r\ns=x\r\n",
      },
    });
    const stream = Buffer.from(`\r\n\r\n${a}${b}`);
    const cut = stream.length - 4;
    const first = extractStreamMessages({ buffer: stream.subarray(0, cut) });
    expect(first.messages.length).toBe(1);
    const second = extractStreamMessages({
      buffer: Buffer.concat([first.rest, stream.subarray(cut)]),
    });
    expect(second.messages.length).toBe(1);
    expect((second.messages[0] as SipResponse).body).toBe("v=0\r\ns=x\r\n");
    expect(second.rest.length).toBe(0);
  });
});
