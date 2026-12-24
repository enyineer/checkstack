import { describe, expect, test } from "bun:test";
import path from "node:path";
import { Glob } from "bun";
import { uiTextsIn } from "./ui-text.logic";

/**
 * Guard: the app says who can see or change something in plain words. "Global
 * permission" and "this kind of item" describe how the platform works inside;
 * a person wants to read "everyone whose role allows it" and the name of the
 * thing itself.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const BANNED = [/global (read )?permission/i, /this kind of item/i, /view this resource/i];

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
});
