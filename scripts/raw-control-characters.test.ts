/**
 * Guard: no raw control character in a tracked text file.
 *
 * One NUL byte makes `grep`, `git diff` and every guard that greps treat the
 * whole file as binary and skip it without a word. Thirteen source files had
 * one inside a key separator. Write the escape instead: `\u0000`, `\u001B`,
 * `\u200B`. The value of the string stays the same.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

/** Files that are not text. Everything else is read. */
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|wav|mp3|mp4|pcm|onnx|pdf|zip|t?gz|bin)$/i;

/** Control characters except tab and line breaks, and characters nobody can see. */
const RAW = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/u;

/** Each offending line as "<line>: U+XXXX". */
export function rawControlCharacters({ text }: { text: string }): string[] {
  return text.split("\n").flatMap((line, index) => {
    const hit = RAW.exec(line);
    return hit
      ? [`${index + 1}: U+${hit[0].codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}`]
      : [];
  });
}

function trackedFiles(): string[] {
  const { stdout, exitCode } = Bun.spawnSync({ cmd: ["git", "ls-files", "-z"], cwd: ROOT });
  expect(exitCode).toBe(0);
  return stdout.toString().split("\u0000").filter(Boolean);
}

describe("raw control characters", () => {
  it("finds a NUL, an escape and a zero-width space, and leaves tabs and escapes alone", () => {
    expect(rawControlCharacters({ text: `a\n${"\u0000"}` })).toEqual(["2: U+0000"]);
    expect(rawControlCharacters({ text: `${"\u001B"}[32m` })).toEqual(["1: U+001B"]);
    expect(rawControlCharacters({ text: `x${"\u200B"}` })).toEqual(["1: U+200B"]);
    expect(rawControlCharacters({ text: "\tkey\r\n" + String.raw`\u0000` })).toEqual([]);
  });

  it("no tracked text file has one", () => {
    const files = trackedFiles().filter((file) => !BINARY.test(file));
    expect(files.length).toBeGreaterThan(5000);
    const offenders = files.flatMap((file) => {
      const full = path.join(ROOT, file);
      // A file deleted in the working tree, or a link to a folder.
      if (!statSync(full, { throwIfNoEntry: false })?.isFile()) return [];
      return rawControlCharacters({ text: readFileSync(full, "utf8") }).map((at) => `${file}:${at}`);
    });
    expect(offenders).toEqual([]);
  });
});
