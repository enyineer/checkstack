import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** One package version the stub registry offers. */
export interface StubPackage {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  os?: string[];
}

export interface StubRegistry {
  url: string;
  /** Every request: its path and the credential it carried. */
  requests: { path: string; authorization: string | null }[];
  stop(): Promise<void>;
}

async function packTarball(pkg: StubPackage): Promise<Uint8Array> {
  const dir = await mkdtemp(path.join(tmpdir(), "stub-registry-"));
  try {
    await mkdir(path.join(dir, "package"));
    await writeFile(
      path.join(dir, "package", "package.json"),
      JSON.stringify({ ...pkg, main: "index.js" }),
    );
    await writeFile(
      path.join(dir, "package", "index.js"),
      `module.exports = ${JSON.stringify(`${pkg.name}@${pkg.version}`)};\n`,
    );
    const tar = Bun.spawn({
      cmd: ["tar", "-czf", "-", "-C", dir, "package"],
      stdout: "pipe",
    });
    const bytes = new Uint8Array(await new Response(tar.stdout).arrayBuffer());
    if ((await tar.exited) !== 0) throw new Error("tar failed");
    return bytes;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A small npm registry on localhost, so installs run for real without network. */
export async function startStubRegistry({
  packages,
}: {
  packages: StubPackage[];
}): Promise<StubRegistry> {
  const tarballs = new Map<string, Uint8Array>();
  for (const pkg of packages) {
    tarballs.set(`${pkg.name}@${pkg.version}`, await packTarball(pkg));
  }
  const requests: StubRegistry["requests"] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "localhost",
    fetch(request) {
      const url = new URL(request.url);
      const pathname = decodeURIComponent(url.pathname).slice(1);
      requests.push({
        path: pathname,
        authorization: request.headers.get("authorization"),
      });
      const tarball = pathname.startsWith("tarball/")
        ? tarballs.get(pathname.slice("tarball/".length))
        : undefined;
      if (tarball) return new Response(new Blob([Buffer.from(tarball)]));
      const versions = packages.filter((pkg) => pkg.name === pathname);
      const latest = versions.at(-1);
      if (!latest) return new Response("{}", { status: 404 });
      return Response.json({
        name: pathname,
        "dist-tags": { latest: latest.version },
        versions: Object.fromEntries(
          versions.map((pkg) => {
            const id = `${pkg.name}@${pkg.version}`;
            const integrity = createHash("sha512")
              .update(tarballs.get(id) ?? new Uint8Array())
              .digest("base64");
            return [
              pkg.version,
              {
                ...pkg,
                dist: {
                  tarball: `${url.origin}/tarball/${encodeURIComponent(id)}`,
                  integrity: `sha512-${integrity}`,
                },
              },
            ];
          }),
        ),
      });
    },
  });
  return {
    url: `http://localhost:${server.port}/`,
    requests,
    stop: () => server.stop(true),
  };
}
