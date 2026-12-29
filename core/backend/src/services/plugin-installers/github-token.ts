import { PluginInstallError } from "./plugin-install-error";

const DEFAULT_TOKEN_ENV_VAR = "GITHUB_TOKEN";
const PUBLIC_GITHUB_API = "https://api.github.com";
/** `<token variable>_HOST` names the one host that token is for. */
const HOST_SUFFIX = "_HOST";

/** The origin an operator wrote as `github.example.com` or as a full URL. */
function configuredOrigin({
  name,
  value,
}: {
  name: string;
  value: string;
}): string {
  const url = value.includes("://") ? value : `https://${value}`;
  if (!URL.canParse(url)) {
    throw new PluginInstallError(
      "BAD_REQUEST",
      `The environment variable '${name}' must hold a host such as github.example.com.`,
    );
  }
  return new URL(url).origin;
}

/**
 * The GitHub token for a request, if the operator allows it to go there.
 *
 * An install source is input: whoever previews an install chooses both the API
 * address and the variable that holds the token. The operator therefore decides
 * outside of it which host a token belongs to: public GitHub, unless
 * `<token variable>_HOST` names another one.
 *
 * `withheld` explains why no token is used although one is set.
 */
export function resolveGithubToken({
  tokenEnvVar: requested,
  apiUrl,
  env,
}: {
  /** The variable the source names; absent means the default one. */
  tokenEnvVar: string | undefined;
  apiUrl: string;
  env: Readonly<Record<string, string | undefined>>;
}): { tokenEnvVar: string; token?: string; withheld?: string } {
  const tokenEnvVar = requested ?? DEFAULT_TOKEN_ENV_VAR;
  if (tokenEnvVar.endsWith(HOST_SUFFIX)) {
    throw new PluginInstallError(
      "BAD_REQUEST",
      `'${tokenEnvVar}' names the host of a token, not a token.`,
    );
  }
  const token = env[tokenEnvVar];
  if (!token) return { tokenEnvVar };

  const hostEnvVar = `${tokenEnvVar}${HOST_SUFFIX}`;
  const configured = env[hostEnvVar]?.trim();
  const allowed = configured
    ? configuredOrigin({ name: hostEnvVar, value: configured })
    : PUBLIC_GITHUB_API;
  const target = new URL(apiUrl);
  if (target.origin === allowed) return { tokenEnvVar, token };

  const withheld = `The token in '${tokenEnvVar}' is only sent to ${allowed}. To use it for ${target.host}, set the environment variable ${hostEnvVar}=${target.host}.`;
  // Asked for by name: going on without it would fail with a misleading reason.
  if (requested !== undefined) {
    throw new PluginInstallError("BAD_REQUEST", withheld);
  }
  return { tokenEnvVar, withheld };
}
