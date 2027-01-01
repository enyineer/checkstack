import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { libraryOfFile } from "./library-of-file";
import { findThirdPartyTypes } from "./third-party-types";

describe("libraryOfFile", () => {
  it("names the package a declaration file belongs to", () => {
    expect(libraryOfFile({ fileName: "/repo/core/a/src/index.ts" })).toBeUndefined();
    expect(libraryOfFile({ fileName: "/repo/node_modules/ajv/dist/ajv.d.ts" })).toBe("ajv");
    expect(
      libraryOfFile({
        fileName: "/repo/node_modules/.bun/@orpc+client@1/node_modules/@orpc/client/index.d.ts",
      }),
    ).toBe("@orpc/client");
    expect(libraryOfFile({ fileName: "/repo/node_modules/@types/pg/index.d.ts" })).toBe("pg");
    expect(libraryOfFile({ fileName: "/repo/node_modules/@types/scope__lib/index.d.ts" })).toBe(
      "@scope/lib",
    );
  });
});

describe("findThirdPartyTypes", () => {
  let root = "";
  const write = (file: string, content: string) => {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  };
  beforeAll(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "third-party-types-")));
    write(
      "node_modules/leaky/package.json",
      JSON.stringify({ name: "leaky", version: "1.0.0", types: "index.d.ts" }),
    );
    write(
      "node_modules/leaky/index.d.ts",
      "export interface Client { id: string }\nexport declare function createClient(): Client;\nexport interface Unused { x: 1 }\n",
    );
    write(
      "src/index.ts",
      `import { createClient, type Client, type Unused } from "leaky";
import type { Hidden } from "./hidden";

export interface Written { client: Client }
export const inferred = createClient();
export function returnsInferred() { return createClient(); }
export interface Through { hidden: Hidden }
export class Service {
  private client: Client = createClient();
  own(): string { return this.client.id; }
}
export function clean(): number { const local: Unused = { x: 1 }; return local.x; }
`,
    );
    write(
      "src/hidden.ts",
      'import type { Client } from "leaky";\nexport interface Hidden { deep: { client: Client } }\n',
    );
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("follows annotations, inferred types and types the entry does not export", () => {
    const uses = findThirdPartyTypes({
      root,
      packages: [
        { name: "@checkstack/demo", entries: [{ subpath: ".", file: path.join(root, "src/index.ts") }] },
      ],
    });
    expect(uses.map((use) => `${use.library}.${use.typeName} ${use.declaration}`).toSorted()).toEqual([
      "leaky.Client Hidden",
      "leaky.Client Written",
      "leaky.Client inferred",
      "leaky.Client returnsInferred",
    ]);
    expect(uses.find((use) => use.declaration === "Hidden")).toMatchObject({
      file: "src/hidden.ts",
      line: 2,
      exportedBy: "@checkstack/demo: Through",
    });
  }, 30_000);
});
