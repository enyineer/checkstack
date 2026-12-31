/**
 * Render an `.npmrc` for the managed store from registry config.
 *
 * The auth token is written to the on-disk `.npmrc` at install time only;
 * it is NEVER logged or returned to the client. Callers pass the resolved
 * plaintext token (fetched from the connection-store secret) directly to
 * this pure function and write the result to disk.
 */

export interface NpmrcInput {
  registryUrl: string;
  scopedRegistries: {
    scope: string;
    registryUrl: string;
    /** The token for this registry; the main one is never used in its place. */
    authToken?: string;
  }[];
  /** Resolved plaintext token, or undefined for an anonymous registry. */
  authToken?: string;
}

/**
 * Bun replaces `${NAME}` by an environment variable and a line break starts a
 * new setting. New values are checked when they are saved; this covers those
 * saved before that.
 */
function npmrcValue({ value, what }: { value: string; what: string }): string {
  if (/\s|\$\{/.test(value)) {
    throw new Error(
      `The ${what} contains a space, a line break or a variable. Enter it again in the npm registry settings of the script packages.`,
    );
  }
  return value;
}

/** Strip protocol from a registry URL for the `//host/:_authToken` key. */
function registryAuthKey(registryUrl: string): string {
  // `//registry.example.com/:_authToken=...` - npm keys auth by the
  // protocol-relative registry path.
  return registryUrl.replace(/^https?:/, "");
}

export function renderNpmrc(input: NpmrcInput): string {
  const lines: string[] = [];
  const add = ({
    key,
    registryUrl,
    authToken,
  }: {
    key: string;
    registryUrl: string;
    authToken?: string;
  }) => {
    const url = npmrcValue({ value: registryUrl, what: "registry address" });
    lines.push(`${key}=${url}`);
    if (!authToken) return;
    const token = npmrcValue({ value: authToken, what: "registry token" });
    lines.push(`${registryAuthKey(url)}:_authToken=${token}`);
  };
  add({ key: "registry", ...input });
  for (const { scope, ...scoped } of input.scopedRegistries) {
    add({ key: `${scope}:registry`, ...scoped });
  }
  return lines.join("\n") + "\n";
}
