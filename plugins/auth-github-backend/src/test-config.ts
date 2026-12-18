import type { ConnectionTestOutcome } from "@checkstack/common";
import {
  oauthCallbackUrl,
  type AuthStrategySetupUrl,
} from "@checkstack/auth-backend-api";

/** The slice of a GitHub config the check reads. */
export interface GithubTestConfig {
  clientId?: string | undefined;
  clientSecret?: string | undefined;
}

/**
 * An OAuth App client id is 20 hex characters; a GitHub App's is `Iv1.` plus 16
 * hex characters, or a 20 character `Iv23...` id. A client secret is 40 hex
 * characters. A value of another shape is still allowed (GitHub has changed
 * these before), but flagged.
 */
const CLIENT_ID_SHAPES = [/^[\da-f]{20}$/i, /^Iv1\.[\da-f]{16}$/, /^Iv23[\dA-Za-z]{16}$/];
const CLIENT_SECRET_SHAPE = /^[\da-f]{40}$/i;

/** The callback URL to enter as the OAuth App's authorization callback URL. */
export function githubCallbackUrl({ baseUrl }: { baseUrl: string }): string {
  return oauthCallbackUrl({ baseUrl, strategyId: "github" });
}

/** The URLs the admin registers on the GitHub OAuth App. */
export function githubSetupUrls({ baseUrl }: { baseUrl: string }): AuthStrategySetupUrl[] {
  return [
    {
      id: "callback",
      label: "Authorization callback URL",
      url: githubCallbackUrl({ baseUrl }),
      description: "Enter it as the callback URL of the GitHub OAuth App.",
    },
    {
      id: "homepage",
      label: "Homepage URL",
      url: trimTrailingSlash({ value: baseUrl }),
      description: "Enter it as the homepage URL of the GitHub OAuth App.",
    },
  ];
}

/**
 * Check the GitHub OAuth App credentials. GitHub cannot verify a client id and
 * secret without a user signing in (the only API that checks them needs a real
 * access token), so this checks the format only and says so. A missing value or
 * one with whitespace is a failure.
 *
 * Entry point for the real-protocol tests: pass the parsed config.
 */
export function testGithubConfig({ config }: { config: GithubTestConfig }): ConnectionTestOutcome {
  const clientId = config.clientId ?? "";
  const clientSecret = config.clientSecret ?? "";
  if (!clientId.trim() || !clientSecret.trim()) {
    const missing = [!clientId.trim() && "client ID", !clientSecret.trim() && "client secret"]
      .filter(Boolean)
      .join(" and ");
    return { ok: false, message: `Enter the ${missing} of your GitHub OAuth App.` };
  }
  if (/\s/.test(clientId) || /\s/.test(clientSecret)) {
    return { ok: false, message: "The client ID and secret must not contain spaces or line breaks. Paste them without any." };
  }
  const odd = [
    !CLIENT_ID_SHAPES.some((shape) => shape.test(clientId)) && "client ID",
    !CLIENT_SECRET_SHAPE.test(clientSecret) && "client secret",
  ].filter(Boolean);
  return {
    ok: true,
    message:
      odd.length === 0
        ? "Checked format only: both values look like a GitHub OAuth App's. GitHub cannot confirm them without a sign-in, so sign in once to be sure."
        : `Checked format only: the ${odd.join(" and ")} ${odd.length === 1 ? "has" : "have"} an unusual shape. GitHub cannot confirm the values without a sign-in, so sign in once to be sure.`,
  };
}

function trimTrailingSlash({ value }: { value: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
