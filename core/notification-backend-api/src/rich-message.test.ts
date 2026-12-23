import { describe, expect, it } from "bun:test";
import type { NotificationPayload } from "./strategy";
import {
  escapeHtml,
  omittedSubjectCount,
  safeHttpUrl,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  RICH_MAX_FIELDS,
  RICH_MAX_SUBJECTS,
} from "./rich-message";

const NOW = new Date("2026-05-01T10:00:00.000Z");

const base: NotificationPayload = {
  title: "Incident opened",
  body: "Checkout is **down**",
  importance: "critical",
  type: "notification",
};

describe("toRichNotification", () => {
  it("derives severity label, emoji, default timestamp and empty collections", () => {
    const rich = toRichNotification({ notification: base, now: NOW });
    expect(rich.severity).toBe("critical");
    expect(rich.severityLabel).toBe("Critical");
    expect(rich.emoji).toBe("🚨");
    expect(rich.timestamp).toEqual(NOW);
    expect(rich.subjects).toEqual([]);
    expect(rich.fields).toEqual([]);
    expect(rich.link).toBeUndefined();
  });

  it("uses the payload timestamp when valid and falls back when not", () => {
    const at = toRichNotification({
      notification: { ...base, timestamp: "2026-04-30T08:00:00.000Z" },
      now: NOW,
    });
    expect(at.timestamp.toISOString()).toBe("2026-04-30T08:00:00.000Z");
    const bad = toRichNotification({
      notification: { ...base, timestamp: "not a date" },
      now: NOW,
    });
    expect(bad.timestamp).toEqual(NOW);
  });

  it("drops non-http(s) links from the action, subjects and image", () => {
    const rich = toRichNotification({
      notification: {
        ...base,
        action: { label: "Open", url: "javascript:alert(1)" },
        imageUrl: "data:image/png;base64,AAAA",
        subjects: [
          { kind: "catalog.system", id: "1", name: "A", url: "javascript:x" },
          {
            kind: "catalog.system",
            id: "2",
            name: "B",
            url: "https://x.test/b",
          },
        ],
      },
      now: NOW,
    });
    expect(rich.link).toBeUndefined();
    expect(rich.imageUrl).toBeUndefined();
    expect(rich.subjects[0]!.url).toBeUndefined();
    expect(rich.subjects[1]!.url).toBe("https://x.test/b");
  });

  it("keeps a valid action and bounds fields and subjects", () => {
    const rich = toRichNotification({
      notification: {
        ...base,
        action: { label: "Open", url: "https://app.test/i/1" },
        fields: [
          ...Array.from({ length: 30 }, (_, i) => ({
            name: `f${i}`,
            value: "v",
          })),
          { name: "", value: "ignored" },
        ],
        subjects: Array.from({ length: 40 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `s${i}`,
        })),
      },
      now: NOW,
    });
    expect(rich.link).toEqual({ label: "Open", url: "https://app.test/i/1" });
    expect(rich.fields).toHaveLength(RICH_MAX_FIELDS);
    expect(rich.subjects).toHaveLength(RICH_MAX_SUBJECTS);
    expect(
      omittedSubjectCount({
        notification: {
          ...base,
          subjects: rich.subjects.concat(rich.subjects),
        },
      }),
    ).toBe(RICH_MAX_SUBJECTS * 2 - RICH_MAX_SUBJECTS);
  });
});

describe("safeHttpUrl", () => {
  it("accepts http(s) only", () => {
    expect(safeHttpUrl({ url: "https://a.test" })).toBe("https://a.test");
    expect(safeHttpUrl({ url: "http://a.test" })).toBe("http://a.test");
    expect(safeHttpUrl({ url: "ftp://a.test" })).toBeUndefined();
    expect(safeHttpUrl({ url: "/relative" })).toBeUndefined();
    expect(safeHttpUrl({ url: undefined })).toBeUndefined();
  });
});

describe("truncateText", () => {
  it("leaves short text alone and ends long text with an ellipsis within the limit", () => {
    expect(truncateText({ text: "abc", max: 5 })).toBe("abc");
    const cut = truncateText({ text: "abcdefghij", max: 5 });
    expect(cut).toBe("abcd…");
    expect(cut.length).toBeLessThanOrEqual(5);
  });

  it("never splits a surrogate pair", () => {
    const cut = truncateText({ text: "ab😀cdef", max: 4 });
    expect(cut.length).toBeLessThanOrEqual(4);
    expect(cut).not.toMatch(/[\uD800-\uDBFF]$/);
    expect(cut.endsWith("…")).toBe(true);
  });
});

describe("escaping", () => {
  it("escapes HTML control characters", () => {
    expect(escapeHtml({ text: `<b>"a"&</b>` })).toBe(
      "&lt;b&gt;&quot;a&quot;&amp;&lt;/b&gt;",
    );
  });
});

describe("stripUnsafeMarkdownLinks", () => {
  it("keeps http(s) links and reduces every other scheme to its label", () => {
    const out = stripUnsafeMarkdownLinks({
      markdown:
        "[ok](https://a.test/x) [bad](javascript:alert(1)) [int](checkstack:maintenance/1) [rel](/p)",
    });
    expect(out).toBe("[ok](https://a.test/x) bad int rel");
  });

  it("matches the former regex on generated link-like input", () => {
    // The regex this scanner replaced; kept here as the reference behaviour.
    const reference = (markdown: string): string =>
      markdown.replaceAll(
        /\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))*)[^)]*\)/g,
        (whole, label: string, url: string) =>
          safeHttpUrl({ url }) ? whole : label,
      );
    const pieces = [
      "[",
      "]",
      "(",
      ")",
      " ",
      "a",
      "\\",
      "https://x.test",
      "javascript:x",
      '"t"',
    ];
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed;
    };
    for (let run = 0; run < 20_000; run++) {
      let markdown = "";
      const length = next() % 14;
      for (let part = 0; part < length; part++) {
        markdown += pieces[next() % pieces.length];
      }
      expect(stripUnsafeMarkdownLinks({ markdown })).toBe(reference(markdown));
    }
  });

  it("stays linear on input that made the regex backtrack", () => {
    // Quadratic work on any of these takes minutes, so the limit holds on a busy
    // machine too.
    const count = 400_000;
    const shapes = [
      `[](${"[\\".repeat(count)}`,
      `${"[".repeat(count)}]`,
      `${"[".repeat(count)}](x`,
      `[a](${"(b)".repeat(count)}`,
      "[](".repeat(count),
      "[](x ".repeat(count),
      "[]( ".repeat(count),
      "[](x(b) ".repeat(count),
    ];
    const start = performance.now();
    for (const markdown of shapes) stripUnsafeMarkdownLinks({ markdown });
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
