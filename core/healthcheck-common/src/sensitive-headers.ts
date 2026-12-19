/**
 * Header-name fragments whose values are never stored. Matched ANYWHERE in the
 * lower-cased name with `-`, `_`, `.` and spaces removed, so every vendor
 * spelling of a credential header is caught by one rule instead of a list of
 * exact names: `x-goog-api-key`, `apikey`, `x_api_key`, `x-functions-key`,
 * `ocp-apim-subscription-key`, `x-amz-security-token`, `x-hub-signature-256`,
 * `cookie2`, `set-cookie`, `proxy-authorization`, `x-auth-token`, ...
 * Erring on the side of masking is deliberate: a masked harmless header costs
 * nothing, a stored credential is a leak.
 */
const SENSITIVE_HEADER_FRAGMENTS = [
  "auth", // authorization, proxy-authorization, x-auth-token, www-authenticate
  "apikey", // api-key, x-api-key, x-goog-api-key, apikey, x_api_key
  "accesskey",
  "functionskey", // x-functions-key (Azure Functions)
  "subscriptionkey", // ocp-apim-subscription-key
  "token", // x-access-token, x-csrf-token, x-amz-security-token
  "secret", // x-client-secret, x-webhook-secret
  "password",
  "passwd",
  "credential",
  "signature", // x-hub-signature-256, x-slack-signature
  "cookie", // cookie, cookie2, set-cookie
  "session", // x-session-id
  "csrf",
  "xsrf",
  "privatekey",
] as const;

/** Whether a header's value must be masked in a stored capture. */
export function isSensitiveHeaderName(name: string): boolean {
  const normalized = name.toLowerCase().replaceAll(/[-_.\s]/g, "");
  return SENSITIVE_HEADER_FRAGMENTS.some((fragment) =>
    normalized.includes(fragment),
  );
}

export const MASKED_HEADER_VALUE = "••••••";

