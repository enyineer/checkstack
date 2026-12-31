import { describe, expect, it } from "bun:test";
import { redactCredentials } from "./redact";

describe("redactCredentials", () => {
  it.each([
    ["Incorrect API key provided: sk-proj-abc123****wxyz", "sk-proj-abc123"],
    ["Authorization: Bearer abcdefgh12345678", "abcdefgh12345678"],
    ['{"x-api-key":"topsecretvalue"}', "topsecretvalue"],
    ["GET https://user:hunter22@host/v1 failed", "hunter22"],
    ["https://host/v1?key=AIzaSyVerySecret&x=1", "AIzaSyVerySecret"],
    ["Basic dXNlcjpwYXNzd29yZA==", "dXNlcjpwYXNzd29yZA"],
  ])("removes the credential from %s", (text, secret) => {
    expect(redactCredentials({ text })).not.toContain(secret);
  });

  it("removes the given secrets wherever they appear", () => {
    expect(
      redactCredentials({ text: "bad value:abc123xyz!", secrets: ["abc123xyz"] }),
    ).toBe("bad value:[REDACTED]!");
  });

  it("leaves an ordinary error readable", () => {
    const text =
      "This model's maximum context length is 8192 tokens (you used 9000).";
    expect(redactCredentials({ text })).toBe(text);
  });
});
