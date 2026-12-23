import { docker } from "./stack";

const VERSION_FILE = "/app/core/backend/src/generated/release-version.ts";
const VERSION = /RELEASE_VERSION = "([^"]+)"/;

/**
 * The image to test, reporting a version newer than the release it upgrades. An
 * image built from a branch still carries the last released version (packages
 * are versioned at release time), so for it a one-layer image with the next
 * version is made; `cleanUp` removes it. A release or candidate image is used
 * as it is.
 */
export async function withNextVersion({
  image,
  runId,
}: {
  image: string;
  runId: string;
}): Promise<{ image: string; cleanUp: () => Promise<void> }> {
  const source = await docker({ args: ["run", "--rm", "--entrypoint", "cat", image, VERSION_FILE] });
  const version = VERSION.exec(source)?.[1];
  if (version === undefined) throw new Error(`${image} has no release version in ${VERSION_FILE}`);
  if (!version.startsWith("0.")) return { image, cleanUp: async () => {} };

  const tag = `checkstack-upgrade-test:${runId}-${new Bun.CryptoHasher("sha256").update(image).digest("hex").slice(0, 8)}`;
  const dockerfile = `FROM ${image}\nUSER root\nRUN sed -i 's/RELEASE_VERSION = "[^"]*"/RELEASE_VERSION = "1.0.0"/' ${VERSION_FILE}\nUSER 65532\n`;
  const build = Bun.spawn(["docker", "build", "-q", "-t", tag, "-"], {
    stdin: new Blob([dockerfile]),
    stdout: "ignore",
    stderr: "pipe",
  });
  const [errors, code] = await Promise.all([new Response(build.stderr).text(), build.exited]);
  if (code !== 0) throw new Error(`stamping ${image} failed: ${errors}`);
  return {
    image: tag,
    cleanUp: async () => {
      await docker({ args: ["rmi", "-f", tag], allowFailure: true });
    },
  };
}
