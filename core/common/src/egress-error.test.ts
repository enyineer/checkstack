import { describe, expect, it } from "bun:test";
import { egressErrorText, hasSystemErrorCode } from "./egress-error";

describe("egressErrorText", () => {
  it("words a DNS failure the same for every channel, never the raw getaddrinfo text", () => {
    const error = Object.assign(new Error("getaddrinfo ENOTFOUND smtp.acme.invalid"), {
      code: "ENOTFOUND",
    });
    expect(egressErrorText({ error, host: "smtp.acme.invalid" })).toBe(
      'Could not resolve host "smtp.acme.invalid".',
    );
    expect(egressErrorText({ error })).toBe('Could not resolve host "smtp.acme.invalid".');
  });

  it("maps refused connections, timeouts, rejected logins and certificate problems", () => {
    expect(
      egressErrorText({
        error: Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:587"), { code: "ECONNREFUSED" }),
        host: "mail.acme.test",
      }),
    ).toBe('Connection refused by "mail.acme.test".');
    expect(
      egressErrorText({
        error: Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" }),
        host: "mail.acme.test",
      }),
    ).toBe('Timed out waiting for "mail.acme.test".');
    expect(
      egressErrorText({
        error: Object.assign(new Error("Invalid login: 535 5.7.8"), { code: "EAUTH" }),
      }),
    ).toBe("The server rejected the username or password.");
    expect(
      egressErrorText({
        error: Object.assign(new Error("self-signed certificate"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }),
        host: "mail.acme.test",
      }),
    ).toBe('Could not verify the security certificate of "mail.acme.test".');
  });

  it("keeps the message of an unrecognized error", () => {
    expect(egressErrorText({ error: new Error("550 mailbox full") })).toBe("550 mailbox full");
  });

  it("words every connection code, and reads a code that is only in the text", () => {
    for (const code of ["ECONNRESET", "EPIPE", "EHOSTUNREACH", "ENETUNREACH", "EPROTO", "EACCES", "ENOENT"]) {
      expect(hasSystemErrorCode({ text: egressErrorText({ error: `connect ${code} 10.0.0.1:443` }) })).toBe(false);
    }
    expect(egressErrorText({ error: "getaddrinfo ENOTFOUND jira.example.com" })).toBe(
      'Could not resolve host "jira.example.com".',
    );
  });

  it("does not take a normal upper-case word for a code", () => {
    expect(hasSystemErrorCode({ text: "EXAMPLE and ERROR are words" })).toBe(false);
  });
});
