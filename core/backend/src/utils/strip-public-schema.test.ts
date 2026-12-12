import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  prepareRuntimeMigrationsFolder,
  stripPublicSchemaFromSql,
} from "./strip-public-schema";

const created: string[] = [];

function makeSource(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "strip-src-"));
  created.push(dir);
  fs.mkdirSync(path.join(dir, "meta"));
  fs.writeFileSync(
    path.join(dir, "0001_x.sql"),
    'ALTER TABLE "t" ADD CONSTRAINT "fk" FOREIGN KEY ("u") REFERENCES "public"."user"("id");',
  );
  fs.writeFileSync(path.join(dir, "0000_y.sql"), 'CREATE TABLE "a" ("id" text);');
  fs.writeFileSync(path.join(dir, "meta", "_journal.json"), '{"entries":[]}');
  return dir;
}

afterEach(() => {
  for (const dir of created.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("stripPublicSchemaFromSql", () => {
  it("removes every public schema qualifier and nothing else", () => {
    expect(
      stripPublicSchemaFromSql({
        sql: 'REFERENCES "public"."user"("id"); SELECT "public"."x".y, public_col',
      }),
    ).toBe('REFERENCES "user"("id"); SELECT "x".y, public_col');
  });
});

describe("prepareRuntimeMigrationsFolder", () => {
  it("strips the copy and never writes to the source folder", () => {
    const source = makeSource();
    const before = fs.readFileSync(path.join(source, "0001_x.sql"), "utf8");

    const { folder, cleanup } = prepareRuntimeMigrationsFolder({
      migrationsFolder: source,
    });
    created.push(folder);

    expect(folder).not.toBe(source);
    expect(fs.readFileSync(path.join(source, "0001_x.sql"), "utf8")).toBe(before);
    expect(fs.readFileSync(path.join(folder, "0001_x.sql"), "utf8")).toBe(
      'ALTER TABLE "t" ADD CONSTRAINT "fk" FOREIGN KEY ("u") REFERENCES "user"("id");',
    );
    expect(fs.readFileSync(path.join(folder, "0000_y.sql"), "utf8")).toBe(
      'CREATE TABLE "a" ("id" text);',
    );
    expect(
      fs.readFileSync(path.join(folder, "meta", "_journal.json"), "utf8"),
    ).toBe('{"entries":[]}');

    cleanup();
    expect(fs.existsSync(folder)).toBe(false);
    expect(fs.existsSync(source)).toBe(true);
  });
});
