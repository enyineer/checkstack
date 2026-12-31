/** The two satellite images: the standard agent, and the agent plus Chromium. */
export type SatelliteImageVariant = "standard" | "browser";

/** Image repository used by the generated commands. The server names the tag. */
const SATELLITE_IMAGE_REPOSITORY = "ghcr.io/enyineer/checkstack-satellite";
const CONTAINER_NAME = "checkstack-satellite";

/** The full image reference for a variant, for example `ghcr.io/enyineer/checkstack-satellite-browser:1.0.0`. */
export function satelliteImage({
  variant,
  tag,
}: {
  variant: SatelliteImageVariant;
  /** The version of this server, so that both run the same release. */
  tag: string;
}): string {
  const repository =
    variant === "browser"
      ? `${SATELLITE_IMAGE_REPOSITORY}-browser`
      : SATELLITE_IMAGE_REPOSITORY;
  return `${repository}:${tag}`;
}

/** `text` as one shell word: in single quotes nothing is expanded or redirected. */
function shellQuote({ text }: { text: string }): string {
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

function parseUrl({ url }: { url: string }): URL | undefined {
  const text = url.trim();
  return URL.canParse(text) ? new URL(text) : undefined;
}

/** An address as the satellite needs it: no spaces around it, no slash at the end. */
export function normalizeCoreUrl({ url }: { url: string }): string {
  const text = url.trim();
  return text.endsWith("/") ? text.slice(0, -1) : text;
}

/** Why the satellite cannot use this address, or `undefined` when it can. */
export function coreUrlProblem({ url }: { url: string }): string | undefined {
  const parsed = parseUrl({ url });
  return parsed && /^https?:$/.test(parsed.protocol)
    ? undefined
    : "Enter an address that starts with https:// or http://.";
}

/** Whether the address means "this machine", so another machine cannot use it. */
export function isLoopbackUrl({ url }: { url: string }): boolean {
  const host = parseUrl({ url })?.hostname ?? "";
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host.startsWith("127.");
}

/**
 * The command that starts a satellite, ready to paste: every value is filled
 * in and quoted, and there are no `#` comments (an interactive zsh, the default
 * on a Mac, runs them as commands).
 *
 * A satellite runs script checks only inside a closed sandbox, so its container
 * needs the same two `--security-opt` settings as the core; without them script
 * checks are refused. The Docker daemon reads the seccomp profile from a file on
 * the host, so the first line writes it out of the image, which works offline.
 *
 * `replacesContainer` is for a replaced token: the container with the old token
 * still holds the name, so it is removed first.
 */
export function buildSatelliteDeployCommand({
  variant,
  imageTag,
  coreUrl,
  clientId,
  token,
  replacesContainer = false,
}: {
  variant: SatelliteImageVariant;
  /** `imageTag` of the answer that carried the token. */
  imageTag: string;
  /** Where the satellite reaches Checkstack. */
  coreUrl: string;
  clientId: string;
  token: string;
  replacesContainer?: boolean;
}): string {
  const image = satelliteImage({ variant, tag: imageTag });
  const env = {
    CHECKSTACK_CORE_URL: normalizeCoreUrl({ url: coreUrl }),
    CHECKSTACK_SATELLITE_CLIENT_ID: clientId,
    CHECKSTACK_SATELLITE_TOKEN: token,
  };
  return [
    `docker run --rm ${image} \\`,
    "  print-seccomp > checkstack-userns.json",
    ...(replacesContainer ? [`docker rm -fv ${CONTAINER_NAME}`] : []),
    "docker run -d \\",
    `  --name ${CONTAINER_NAME} \\`,
    "  --restart unless-stopped \\",
    "  --security-opt seccomp=checkstack-userns.json \\",
    "  --security-opt systempaths=unconfined \\",
    "  --security-opt apparmor=unconfined \\",
    ...Object.entries(env).map(([name, value]) => `  -e ${name}=${shellQuote({ text: value })} \\`),
    `  ${image}`,
  ].join("\n");
}

/** The two choices offered above the command, with the one line that says when each fits. */
export const SATELLITE_IMAGE_CHOICES: ReadonlyArray<{
  value: SatelliteImageVariant;
  label: string;
  description: string;
}> = [
  {
    value: "standard",
    label: "Standard",
    description:
      "Runs every check type except Browser checks. It is the smaller download.",
  },
  {
    value: "browser",
    label: "With browser",
    description:
      "Adds a browser (Chromium), so this satellite can run Browser checks too. It is a much larger download.",
  },
];
