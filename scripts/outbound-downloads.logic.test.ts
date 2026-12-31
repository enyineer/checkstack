import { describe, expect, test } from "bun:test";
import {
  findRawArtifactDownloads,
  isRawArtifactDownload,
} from "./outbound-downloads.logic";

const speechModelStyle = `
  const response = await fetchFn(definition.url);
  const hash = createHash("sha256");
  const out = createWriteStream(partial);
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    hash.update(chunk);
    out.write(chunk);
  }
`;

const tarballStyle = `
  const tarResp = await fetch(url);
  const bytes = new Uint8Array(await tarResp.arrayBuffer());
  return { tarball: bytes };
`;

const apiClient = `
  const response = await fetch("https://api.example.com/v1/things");
  const data = await response.json();
  return data.items;
`;

describe("raw artifact download detector (the guard proves it fails when broken)", () => {
  test("flags a streamed download written to disk with a checksum", () => {
    expect(isRawArtifactDownload({ source: speechModelStyle })).toBe(true);
  });

  test("flags a tarball downloaded into memory", () => {
    expect(isRawArtifactDownload({ source: tarballStyle })).toBe(true);
  });

  test("flags a download through createExternalFetch or the guarded fetch too", () => {
    const external = `
      const get = createExternalFetch({ timeoutMs: 1 });
      const r = await get(url);
      await Bun.write("/tmp/x", await r.arrayBuffer());
    `;
    expect(isRawArtifactDownload({ source: external })).toBe(true);
  });

  test("does not flag an API client that reads JSON or text", () => {
    expect(isRawArtifactDownload({ source: apiClient })).toBe(false);
    expect(
      isRawArtifactDownload({
        source: `const r = await fetch(u); const t = await r.text(); await writeFile("log", t);`,
      }),
    ).toBe(false);
  });

  test("ignores a download described only in a comment", () => {
    expect(
      isRawArtifactDownload({
        source: `// const response = await fetch(url); response.body; createWriteStream(x)\nexport const x = 1;`,
      }),
    ).toBe(false);
  });

  test("a file that goes through outboundNetworkRef is covered", () => {
    const covered = `
      import { outboundNetworkRef } from "@checkstack/outbound-proxy-backend-api";
      ${speechModelStyle}
    `;
    expect(
      findRawArtifactDownloads({
        files: [
          { file: "a.ts", source: covered },
          { file: "b.ts", source: speechModelStyle },
          { file: "c.ts", source: apiClient },
        ],
      }),
    ).toEqual(["b.ts"]);
  });
});
