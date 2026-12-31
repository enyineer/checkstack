import { describe, expect, it } from "bun:test";
import {
  candidateUrls,
  computeTwilioSignature,
  parseFormParams,
  validateTwilioSignature,
} from "./signature";

// The worked example from Twilio's webhook security documentation.
const DOC = {
  authToken: "12345",
  url: "https://mycompany.com/myapp.php?foo=1&bar=2",
  params: {
    CallSid: "CA1234567890ABCDE",
    Caller: "+14158675310",
    Digits: "1234",
    From: "+14158675310",
    To: "+18005551212",
  },
  signature: "GvWf1cFY/Q7PnoempGyD5oXAezc=",
};

describe("Twilio signature", () => {
  it("matches the documented test vector", () => {
    expect(computeTwilioSignature(DOC)).toBe(DOC.signature);
    expect(validateTwilioSignature(DOC)).toBe(true);
  });

  it("rejects a tampered parameter, a different URL, a wrong token and a missing header", () => {
    expect(
      validateTwilioSignature({
        ...DOC,
        params: { ...DOC.params, Digits: "1" },
      }),
    ).toBe(false);
    expect(
      validateTwilioSignature({
        ...DOC,
        params: { ...DOC.params, Extra: "x" },
      }),
    ).toBe(false);
    expect(
      validateTwilioSignature({
        ...DOC,
        url: "https://evil.example/myapp.php?foo=1&bar=2",
      }),
    ).toBe(false);
    expect(validateTwilioSignature({ ...DOC, url: `${DOC.url}&x=1` })).toBe(
      false,
    );
    expect(validateTwilioSignature({ ...DOC, authToken: "54321" })).toBe(false);
    expect(validateTwilioSignature({ ...DOC, signature: null })).toBe(false);
    expect(validateTwilioSignature({ ...DOC, signature: "" })).toBe(false);
    expect(validateTwilioSignature({ ...DOC, signature: "short" })).toBe(false);
  });

  it("accepts the default port spelled or left out, but no other port", () => {
    const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
    const withPort = "https://mycompany.com:443/myapp.php?foo=1&bar=2";
    const signedWithPort = computeTwilioSignature({ ...DOC, url: withPort });
    expect(
      validateTwilioSignature({ ...DOC, url, signature: signedWithPort }),
    ).toBe(true);
    const other = computeTwilioSignature({
      ...DOC,
      url: "https://mycompany.com:8443/myapp.php?foo=1&bar=2",
    });
    expect(validateTwilioSignature({ ...DOC, url, signature: other })).toBe(
      false,
    );
    expect(candidateUrls({ url: "https://h.example:8443/p" })).toEqual([
      "https://h.example:8443/p",
      "https://h.example/p",
    ]);
  });

  it("signs repeated parameters in sorted order", () => {
    const params = parseFormParams({ body: "b=2&a=1&a=0" });
    expect(params).toEqual({ b: "2", a: ["1", "0"] });
    const signature = computeTwilioSignature({
      authToken: "t",
      url: "https://h.example/x",
      params,
    });
    expect(
      validateTwilioSignature({
        authToken: "t",
        url: "https://h.example/x",
        params,
        signature,
      }),
    ).toBe(true);
    // Same values, other order in the body: the same signature.
    const reordered = parseFormParams({ body: "a=0&b=2&a=1" });
    expect(
      computeTwilioSignature({
        authToken: "t",
        url: "https://h.example/x",
        params: reordered,
      }),
    ).toBe(signature);
  });
});
