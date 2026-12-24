import { describe, expect, it } from "bun:test";
import { transportCause, transportSentence } from "./transport-words";

describe("transportSentence", () => {
  it("names the host and port and says the cause once, without 'Failed to connect' or a duration", () => {
    const text = transportSentence({
      record: { stage: "connect", timedOut: false, message: "connect ECONNREFUSED 10.0.4.12:5432" },
      target: "orders-db:5432",
      message: undefined,
    });
    expect(text).toBe("Could not connect to orders-db:5432: connection refused");
  });

  it("prefers the address the run used over the check's address today", () => {
    expect(
      transportSentence({
        record: { stage: "connect", timedOut: false, message: "connect ECONNREFUSED", target: "old-db:5432" },
        target: "new-db:5432",
        message: undefined,
      }),
    ).toContain("old-db:5432");
  });
});

describe("transportCause", () => {
  it("knows the usual error codes in raw messages of any driver", () => {
    expect(transportCause({ message: "Failed to connect: connect ECONNREFUSED 127.0.0.1:1" })).toBe("connection refused");
    expect(transportCause({ message: "getaddrinfo ENOTFOUND db.internal" })).toBe("the name does not exist");
  });

  it("reads a code in front of the message, and leaves other words in front alone", () => {
    const bun = "Unable to connect. Is the computer able to access the url?";
    expect(transportCause({ message: `ECONNREFUSED: ${bun}` })).toBe("connection refused");
    expect(transportCause({ message: bun, code: "ConnectionRefused" })).toBe("connection refused");
    expect(transportCause({ message: "Password: rejected by the server" })).toBe("Password: rejected by the server");
  });

  it("takes the address from the error itself when nothing else names it", () => {
    expect(
      transportSentence({ record: { stage: "dns" }, message: "getaddrinfo ENOTFOUND db.internal", target: undefined }),
    ).toBe("Could not look up db.internal: the name does not exist");
  });
});
