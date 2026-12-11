/**
 * Guard (UX critic M12): the app shell starts with a "Skip to content" link
 * whose target is the shell's `<main>`, so keyboard users do not tab through
 * the whole sidebar and top bar on every page.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const source = readFileSync(path.join(import.meta.dir, "App.tsx"), "utf8");

describe("skip link", () => {
  it("is the first element of the app chrome and points at the focusable main", () => {
    const chrome = source.slice(source.indexOf("function AppChrome"));
    const firstLink = chrome.indexOf("Skip to content");
    expect(firstLink).toBeGreaterThan(0);
    // Nothing focusable renders before it in the chrome.
    expect(chrome.indexOf("<RightPanelShortcuts")).toBeGreaterThan(firstLink);
    expect(chrome.indexOf("<Sidebar")).toBeGreaterThan(firstLink);
    expect(chrome).toContain("href={`#${MAIN_CONTENT_ID}`}");
    const main = /<main\s+([^>]*)>/.exec(chrome)?.[1] ?? "";
    expect(main).toContain("id={MAIN_CONTENT_ID}");
    expect(main).toContain("tabIndex={-1}");
  });
});
