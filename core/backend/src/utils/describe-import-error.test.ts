import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describeImportError } from "./describe-import-error";

/** Import a real broken module, so the test follows what Bun actually throws. */
async function importFailure({ source }: { source: string }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "import-error-"));
  const file = path.join(fs.realpathSync(dir), "plugin.ts");
  fs.writeFileSync(file, source);
  try {
    await import(file);
    throw new Error("the import was expected to fail");
  } catch (error) {
    return { file, text: describeImportError({ error }) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("describeImportError", () => {
  it("gives file, line, column and the source line of a syntax error", async () => {
    const { file, text } = await importFailure({
      source: "export const a = 1;\nconst b = = 2;\n",
    });
    expect(text).toContain(`${file}:2:`);
    expect(text).toContain("const b = = 2;");
    expect(text).toContain("^");
  });

  it("names a missing module and the file that imports it", async () => {
    const { file, text } = await importFailure({
      source: 'import { x } from "./not-there";\nexport default x;\n',
    });
    expect(text).toContain("./not-there");
    expect(text).toContain(file);
  });

  it("keeps the stack of an error the module throws itself", async () => {
    const { text } = await importFailure({
      source: 'throw new Error("no such setting");\n',
    });
    expect(text).toContain("no such setting");
    expect(text).toContain("plugin.ts");
  });

  it("describes anything else as text, and caps a long list", () => {
    expect(describeImportError({ error: "boom" })).toBe("  boom");
    const text = describeImportError({
      error: {
        errors: Array.from({ length: 12 }, (_, index) => new Error(`e${index}`)),
      },
    });
    expect(text).toContain("... and 2 more");
  });
});
