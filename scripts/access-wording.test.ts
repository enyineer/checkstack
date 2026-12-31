import { describe, expect, test } from "bun:test";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";
import { uiTextsIn } from "./ui-text.logic";

/**
 * Guard: the app says who can see or change something in plain words. "Global
 * permission" and "this kind of item" describe how the platform works inside;
 * a person wants to read "everyone whose role allows it" and the name of the
 * thing itself.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const BANNED = [
  /global (read )?permission/i,
  /this kind of item/i,
  /view this resource/i,
  // One name for the topic: "Who can manage this", "Owning team", "Give a team access".
  /who can change this/i,
  /\bscope (\S+ ){1,3}to (a |the )?team/i,
];

const MANAGE_PERMISSION = /manage permission/i;
/** Demo data and developer tools: nobody reads them in the app. */
const NOT_FOR_USERS = /^core\/(e2e|screenshots|sdk|test-utils-[a-z]+)\//;

/**
 * A sentence that says a secret, token or key is rotated: people read "replace".
 * Two words at most are a search word, a class name has "rotate-", and an
 * on-call rotation is another thing.
 */
function isRotatedSecret(text: string): boolean {
  return (
    /\b(rotate|rotated|rotates|rotating)\b(?!-)/i.test(text) &&
    text.trim().split(/\s+/).length > 2 &&
    !/on.call|schedule|handoff/i.test(text)
  );
}

describe("access wording", () => {
  test("no page speaks of global permissions or kinds of items", async () => {
    const hits: string[] = [];
    for await (const file of new Glob("{core,plugins}/{ui,*-frontend}/src/**/*.{ts,tsx}").scan({ cwd: ROOT })) {
      if (file.includes(".test.")) continue;
      // Joined, so that a phrase around a <strong> is still found.
      const source = await Bun.file(path.join(ROOT, file)).text();
      if (!BANNED.some((word) => word.test(source.replaceAll(/\s+/g, " ")))) continue;
      const text = uiTextsIn({ file, source }).map((item) => item.text).join(" ");
      if (BANNED.some((word) => word.test(text))) hits.push(file);
    }
    expect(hits).toEqual([]);
  });

  // Also what `uiTextsIn` leaves out: the API reference and the descriptions an
  // AI tool answers with.
  test("no text of the access engine speaks of global permissions", async () => {
    const hits: string[] = [];
    for await (const file of new Glob("core/auth-{backend,common}/src/**/*.ts").scan({ cwd: ROOT })) {
      if (file.includes(".test.")) continue;
      const source = await Bun.file(path.join(ROOT, file)).text();
      for (const text of stringsIn({ file, source })) {
        if (BANNED.some((word) => word.test(text))) hits.push(`${file}: ${text}`);
      }
    }
    expect(hits).toEqual([]);
  });

  // Refusals, API reference and AI texts of every package, server side included.
  test("no text asks for a manage permission or says that a secret is rotated", async () => {
    const hits: string[] = [];
    let scanned = 0;
    for await (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scan({ cwd: ROOT })) {
      if (/\.(test|stories)\.|\/generated\//.test(file) || NOT_FOR_USERS.test(file)) continue;
      const source = await Bun.file(path.join(ROOT, file)).text();
      if (!/manage permission|rotat/i.test(source)) continue;
      scanned++;
      for (const text of stringsIn({ file, source })) {
        if (MANAGE_PERMISSION.test(text.replaceAll(/\s+/g, " ")) || isRotatedSecret(text)) {
          hits.push(`${file}: ${text}`);
        }
      }
    }
    expect(scanned).toBeGreaterThan(10);
    expect(hits).toEqual([]);
  });

  test("tells a replaced secret from a rota, a search word and a CSS class", () => {
    expect(isRotatedSecret("Rotate the token in the UI")).toBe(true);
    expect(isRotatedSecret("created, rotated or deleted")).toBe(true);
    expect(isRotatedSecret("rotate token")).toBe(false);
    expect(isRotatedSecret("size-4 rotate-90 transition")).toBe(false);
    expect(isRotatedSecret("Weekly rotation of the on-call schedule")).toBe(false);
  });

  test("every sign-in method with a form says how people sign in", async () => {
    const texts: Record<string, string> = {
      credential: "People sign in with their email and a password.",
      github: "People sign in with their GitHub account.",
      saml: "People sign in with their company account (SAML).",
      ldap: "People sign in with their company directory account.",
    };
    for (const [id, text] of Object.entries(texts)) {
      const file = `plugins/auth-${id}-backend/src/index.ts`;
      const source = await Bun.file(path.join(ROOT, file)).text();
      expect(stringsIn({ file, source })).toContain(text);
    }
  });

  test("reads strings and templates, not comments", () => {
    const source = "// a global permission\nconst a = 'one'; const b = `two ${a} three`;";
    expect(stringsIn({ file: "x.ts", source })).toEqual(["one", "two … three"]);
  });
});

/** Every string literal and template of a file, a template with "…" for its values. */
function stringsIn({ file, source }: { file: string; source: string }): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) found.push(node.text);
    else if (ts.isTemplateExpression(node)) {
      found.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join("…"));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return found;
}
