/**
 * Pure logic of the Chromium pin check. The browser images (`Dockerfile.browser`,
 * `Dockerfile.satellite.browser`) pin the Debian `chromium` package with
 * `ARG CHROMIUM_VERSION=...`. Debian drops superseded builds from its archive,
 * so a stale pin fails the image build, and until it does it ships an unpatched
 * browser. Renovate's `deb` datasource cannot track this: it reads only
 * `Packages.gz`, and `trixie-security` publishes `Packages.xz` only. So a
 * scheduled workflow (`.github/workflows/chromium-pin.yml`) runs this logic
 * against the live archive indexes and opens a PR with the new pin.
 */

/** The browser image Dockerfiles that carry the pin, repo-relative. */
export const CHROMIUM_DOCKERFILES = [
  "Dockerfile.browser",
  "Dockerfile.satellite.browser",
] as const;

/** The Debian suites apt draws `chromium` from in the images (see the base image's sources). */
export const CHROMIUM_INDEXES = [
  { base: "https://deb.debian.org/debian", suite: "trixie" },
  { base: "https://deb.debian.org/debian", suite: "trixie-updates" },
  { base: "https://deb.debian.org/debian-security", suite: "trixie-security" },
] as const;

/** The CPU architectures the images are built for. */
export const CHROMIUM_ARCHES = ["amd64", "arm64"] as const;

const PIN_PATTERN = /^ARG CHROMIUM_VERSION=(\S+)$/m;

/** The `CHROMIUM_VERSION` a Dockerfile pins, or undefined when it has none. */
export function readPinnedChromium({
  dockerfile,
}: {
  dockerfile: string;
}): string | undefined {
  return PIN_PATTERN.exec(dockerfile)?.[1];
}

/** The Dockerfile with its `CHROMIUM_VERSION` replaced; throws when it has no pin. */
export function writePinnedChromium({
  dockerfile,
  version,
}: {
  dockerfile: string;
  version: string;
}): string {
  if (!PIN_PATTERN.test(dockerfile)) {
    throw new Error("The Dockerfile has no `ARG CHROMIUM_VERSION=` line to update");
  }
  return dockerfile.replace(PIN_PATTERN, `ARG CHROMIUM_VERSION=${version}`);
}

/** The versions of the binary package `chromium` in one Debian `Packages` index. */
export function chromiumVersionsIn({ index }: { index: string }): string[] {
  const versions: string[] = [];
  for (const stanza of index.split(/\n\s*\n/)) {
    const fields = new Map<string, string>();
    for (const line of stanza.split("\n")) {
      const match = /^(Package|Version): (.+)$/.exec(line);
      if (match?.[1] && match[2]) fields.set(match[1], match[2].trim());
    }
    const version = fields.get("Version");
    if (fields.get("Package") === "chromium" && version) versions.push(version);
  }
  return versions;
}

function orderOf({ char }: { char: string | undefined }): number {
  if (char === undefined) return 0;
  if (char === "~") return -1;
  if (/[A-Za-z]/.test(char)) return char.codePointAt(0) ?? 0;
  return (char.codePointAt(0) ?? 0) + 256;
}

/** dpkg's comparison of two upstream-version / revision strings. */
function comparePart({ a, b }: { a: string; b: string }): number {
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    // Non-digit prefix, compared by dpkg's character order.
    while ((i < a.length && !/\d/.test(a[i] ?? "")) || (j < b.length && !/\d/.test(b[j] ?? ""))) {
      const ao = orderOf({ char: i < a.length && !/\d/.test(a[i] ?? "") ? a[i] : undefined });
      const bo = orderOf({ char: j < b.length && !/\d/.test(b[j] ?? "") ? b[j] : undefined });
      if (ao !== bo) return ao < bo ? -1 : 1;
      if (i < a.length && !/\d/.test(a[i] ?? "")) i += 1;
      if (j < b.length && !/\d/.test(b[j] ?? "")) j += 1;
    }
    // Digit run, compared numerically.
    let ai = i;
    while (ai < a.length && /\d/.test(a[ai] ?? "")) ai += 1;
    let bj = j;
    while (bj < b.length && /\d/.test(b[bj] ?? "")) bj += 1;
    const an = BigInt(a.slice(i, ai) || "0");
    const bn = BigInt(b.slice(j, bj) || "0");
    if (an !== bn) return an < bn ? -1 : 1;
    i = ai;
    j = bj;
  }
  return 0;
}

/** A Debian version split into epoch, upstream version and revision. */
function splitDebianVersion({ version }: { version: string }): {
  epoch: number;
  upstream: string;
  revision: string;
} {
  const epochMatch = /^(\d+):(.*)$/.exec(version);
  const epoch = epochMatch ? Number(epochMatch[1]) : 0;
  const rest = epochMatch ? (epochMatch[2] ?? "") : version;
  const dash = rest.lastIndexOf("-");
  return {
    epoch,
    upstream: dash === -1 ? rest : rest.slice(0, dash),
    revision: dash === -1 ? "" : rest.slice(dash + 1),
  };
}

/** dpkg version comparison (epoch, upstream, revision): negative, 0 or positive. */
export function compareDebianVersions({ a, b }: { a: string; b: string }): number {
  const left = splitDebianVersion({ version: a });
  const right = splitDebianVersion({ version: b });
  if (left.epoch !== right.epoch) return left.epoch < right.epoch ? -1 : 1;
  return (
    comparePart({ a: left.upstream, b: right.upstream }) ||
    comparePart({ a: left.revision, b: right.revision })
  );
}

/**
 * The newest `chromium` version apt can install on EVERY architecture the
 * images are built for: per architecture the highest version across the suites,
 * then the highest version both architectures offer (a build one architecture
 * has not received yet cannot be pinned, the other build would fail).
 */
export function newestInstallableChromium({
  versionsByArch,
}: {
  versionsByArch: Readonly<Record<string, readonly string[]>>;
}): string | undefined {
  const lists = Object.values(versionsByArch);
  const [first, ...rest] = lists;
  if (!first) return undefined;
  const common = first.filter((version) =>
    rest.every((other) => other.includes(version)),
  );
  return common.toSorted((a, b) => compareDebianVersions({ a: b, b: a }))[0];
}

/** The text of the changeset a pin update ships with. */
export function chromiumChangeset({ version }: { version: string }): string {
  return `---
"@checkstack/healthcheck-browser-backend": patch
---

Update the Chromium pinned in the \`-browser\` image variants to Debian build ${version}.
`;
}
