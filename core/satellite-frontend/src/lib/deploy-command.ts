/** The two satellite images: the standard agent, and the agent plus Chromium. */
export type SatelliteImageVariant = "standard" | "browser";

/** Image repository and tag convention used by the generated commands. */
const SATELLITE_IMAGE_REPOSITORY = "ghcr.io/enyineer/checkstack-satellite";
const SATELLITE_IMAGE_TAG = "latest";

/** The full image reference for a variant, for example `ghcr.io/enyineer/checkstack-satellite-browser:latest`. */
export function satelliteImage({
  variant,
}: {
  variant: SatelliteImageVariant;
}): string {
  const repository =
    variant === "browser"
      ? `${SATELLITE_IMAGE_REPOSITORY}-browser`
      : SATELLITE_IMAGE_REPOSITORY;
  return `${repository}:${SATELLITE_IMAGE_TAG}`;
}

/**
 * The ready-to-run deploy command shown after a satellite is created.
 *
 * A satellite executes script checks in a FAIL-CLOSED sandbox, so its
 * container needs the same two relaxations as the core (`--security-opt`);
 * without them script checks are refused. The tuned seccomp profile is read by
 * the Docker daemon from a host file at start, so it is extracted from the
 * image first (works offline / air-gapped: it ships inside the image).
 */
export function buildSatelliteDeployCommand({
  variant,
  clientId,
  token,
}: {
  variant: SatelliteImageVariant;
  clientId: string;
  token: string;
}): string {
  const image = satelliteImage({ variant });
  return [
    "# 1. Extract the sandbox seccomp profile from the image (one-time, works offline):",
    `docker run --rm ${image} \\`,
    "  print-seccomp > checkstack-userns.json",
    "",
    "# 2. Start the satellite:",
    "docker run -d \\",
    "  --name checkstack-satellite \\",
    "  --restart unless-stopped \\",
    "  --security-opt seccomp=checkstack-userns.json \\",
    "  --security-opt systempaths=unconfined \\",
    "  -e CHECKSTACK_CORE_URL=<your-core-url> \\",
    `  -e CHECKSTACK_SATELLITE_CLIENT_ID=${clientId} \\`,
    `  -e CHECKSTACK_SATELLITE_TOKEN=${token} \\`,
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
      "Runs every check type except Browser checks. Smallest image; pick this unless you need Browser checks from this location.",
  },
  {
    value: "browser",
    label: "With browser",
    description:
      "Adds Chromium so this satellite can run Browser checks from its network. A much larger image.",
  },
];
