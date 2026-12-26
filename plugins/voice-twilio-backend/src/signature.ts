import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Twilio request signing (https://www.twilio.com/docs/usage/webhooks/webhooks-security):
 * take the full URL Twilio requested, append every POST parameter sorted by
 * name as `name` + `value`, HMAC-SHA1 the result with the account auth token
 * and base64 it. The signature arrives in `X-Twilio-Signature`.
 */
export function computeTwilioSignature({
  authToken,
  url,
  params,
}: {
  authToken: string;
  url: string;
  params: Record<string, string | string[]>;
}): string {
  let data = url;
  for (const key of Object.keys(params).toSorted()) {
    const value = params[key];
    const values = Array.isArray(value) ? value.toSorted() : [value ?? ""];
    for (const entry of values) data += key + entry;
  }
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

/**
 * Twilio signs the URL it was given, which may or may not spell the port.
 * Accept the URL as written plus its port-toggled spelling (the default port
 * added, or an explicit port removed), and nothing else.
 */
export function candidateUrls({ url }: { url: string }): string[] {
  const parsed = new URL(url);
  const plain = parsed.toString();
  // `URL` drops a default port, so an empty port means the default one.
  const defaultPort = parsed.protocol === "https:" ? "443" : "80";
  const toggled =
    parsed.port === ""
      ? `${parsed.protocol}//${parsed.hostname}:${defaultPort}${parsed.pathname}${parsed.search}`
      : (() => {
          const copy = new URL(plain);
          copy.port = "";
          return copy.toString();
        })();
  return [plain, toggled];
}

/** Constant-time check of an `X-Twilio-Signature` header against a request. */
export function validateTwilioSignature({
  authToken,
  signature,
  url,
  params,
}: {
  authToken: string;
  signature: string | null;
  url: string;
  params: Record<string, string | string[]>;
}): boolean {
  if (!signature) return false;
  const given = Buffer.from(signature);
  return candidateUrls({ url }).some((candidate) => {
    const expected = Buffer.from(
      computeTwilioSignature({ authToken, url: candidate, params }),
    );
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

/** Parse a form-encoded body the way Twilio signs it: repeated names become lists. */
export function parseFormParams({
  body,
}: {
  body: string;
}): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(body)) {
    const existing = out[key];
    if (existing === undefined) out[key] = value;
    else
      out[key] = Array.isArray(existing)
        ? [...existing, value]
        : [existing, value];
  }
  return out;
}
