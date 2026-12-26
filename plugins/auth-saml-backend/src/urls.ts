import type { AuthStrategySetupUrl } from "@checkstack/auth-backend-api";

/**
 * The public base URL the SAML endpoints are served under. `PUBLIC_URL` wins
 * over the platform's `BASE_URL`; the last fallback is the local dev server.
 * One place, used by the real sign-in (ACS URL in the SP metadata) and by the
 * setup page that tells the admin what to register at the identity provider.
 */
export function resolveSamlBaseUrl({
  baseUrl,
  env = process.env,
}: {
  baseUrl?: string | undefined;
  env?: Record<string, string | undefined>;
} = {}): string {
  return trimTrailingSlash({ value: env.PUBLIC_URL || env.BASE_URL || baseUrl || "http://localhost:3000" });
}

/** The assertion consumer service URL the identity provider posts the response to. */
export function samlAcsUrl({ baseUrl }: { baseUrl: string }): string {
  return `${baseUrl}/api/auth-saml/saml/acs`;
}

/** The service provider metadata URL an identity provider can import. */
export function samlSpMetadataUrl({ baseUrl }: { baseUrl: string }): string {
  return `${baseUrl}/api/auth-saml/saml/metadata`;
}

/** The URLs the admin registers at the identity provider. */
export function samlSetupUrls({ baseUrl }: { baseUrl: string }): AuthStrategySetupUrl[] {
  const resolved = resolveSamlBaseUrl({ baseUrl });
  return [
    {
      id: "acs",
      label: "ACS URL",
      url: samlAcsUrl({ baseUrl: resolved }),
      description: "Assertion consumer service URL (also called the reply URL or SSO URL).",
    },
    {
      id: "metadata",
      label: "Service provider metadata",
      url: samlSpMetadataUrl({ baseUrl: resolved }),
      description: "Import this in your identity provider instead of entering the values by hand.",
    },
  ];
}

function trimTrailingSlash({ value }: { value: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
