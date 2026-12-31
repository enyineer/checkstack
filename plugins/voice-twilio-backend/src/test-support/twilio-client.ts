import { computeTwilioSignature } from "../signature";

export const TEST_CONFIG = {
  accountSid: `AC${"a".repeat(32)}`,
  authToken: "0123456789abcdef0123456789abcdef",
  fromNumber: "+14155550100",
  publicBaseUrl: "https://cs.example",
  ringTimeoutSeconds: 30,
} as const;

/** A request the way Twilio sends it: form body, signed over the public URL. */
export function twilioRequest({
  path,
  query = {},
  params = {},
  authToken = TEST_CONFIG.authToken,
  publicBaseUrl = TEST_CONFIG.publicBaseUrl,
  signature,
  host = "http://pod-internal:3000",
}: {
  path: string;
  query?: Record<string, string>;
  params?: Record<string, string>;
  authToken?: string;
  publicBaseUrl?: string;
  /** Override the computed signature (tampering tests). */
  signature?: string;
  /** Where the pod actually received it (behind a proxy this is not the public address). */
  host?: string;
}): Request {
  const search = new URLSearchParams(query).toString();
  const suffix = `${path}${search ? `?${search}` : ""}`;
  const allParams = { AccountSid: TEST_CONFIG.accountSid, ...params };
  const signed =
    signature ??
    computeTwilioSignature({
      authToken,
      url: `${publicBaseUrl}${suffix}`,
      params: allParams,
    });
  return new Request(`${host}${suffix}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": signed,
    },
    body: new URLSearchParams(allParams).toString(),
  });
}

/** Pull the action URL of the (first) Gather / Redirect out of a TwiML document: what Twilio would post to next. */
export function nextActionOf({
  twiml,
}: {
  twiml: string;
}): { path: string; query: Record<string, string> } | undefined {
  const match = /<Gather[^>]* action="([^"]+)"/.exec(twiml);
  if (!match?.[1]) return undefined;
  const url = new URL(match[1].replaceAll("&amp;", "&"));
  return { path: url.pathname, query: Object.fromEntries(url.searchParams) };
}
