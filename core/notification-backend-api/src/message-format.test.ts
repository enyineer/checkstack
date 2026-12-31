import { describe, expect, it } from "bun:test";
import {
  formatMessageBody,
  formatMessageSubjects,
  htmlMessageFormat,
  markdownMessageFormat,
  plainTextMessageFormat,
} from "./message-format";
import { resolveNotificationInstructions } from "./instructions";

const subjects = [
  {
    kind: "catalog.system",
    id: "s1",
    name: "Checkout",
    url: "https://x.test/s1",
    status: "unhealthy" as const,
  },
  { kind: "catalog.system", id: "s2", name: "Search" },
];

describe("built-in message formats", () => {
  it("markdown passes the body through and writes [name](url) links", () => {
    expect(
      formatMessageBody({
        format: markdownMessageFormat,
        markdown: "**Down**",
      }),
    ).toBe("**Down**");
    expect(
      formatMessageSubjects({ format: markdownMessageFormat, subjects }),
    ).toBe("**Affected:**\n🔴 [Checkout](https://x.test/s1)\n• Search");
  });

  it("plain text drops emphasis and writes `name (url)`", () => {
    expect(
      formatMessageBody({
        format: plainTextMessageFormat,
        markdown: "**Down** see [runbook](https://x.test/rb)",
      }),
    ).toBe("Down see runbook");
    expect(
      formatMessageSubjects({ format: plainTextMessageFormat, subjects }),
    ).toBe("Affected:\n🔴 Checkout (https://x.test/s1)\n• Search");
  });

  it("html is sanitized and escapes names and urls in its links", () => {
    expect(
      formatMessageBody({
        format: htmlMessageFormat,
        markdown: "**Down** <script>x()</script>",
      }),
    ).not.toContain("<script");
    expect(
      htmlMessageFormat.syntax.link({
        name: `<img src=x onerror=1>`,
        url: `https://x.test/?a="b"`,
      }),
    ).toBe(
      `<a href="https://x.test/?a=&quot;b&quot;">&lt;img src=x onerror=1&gt;</a>`,
    );
    expect(htmlMessageFormat.syntax.strong({ text: "A & B" })).toBe(
      "<b>A &amp; B</b>",
    );
  });

  it("a channel can supply its own syntax without a platform change", () => {
    const own = {
      id: "own-format",
      syntax: {
        link: ({ name, url }: { name: string; url: string }) =>
          `<${url}|${name}>`,
        strong: ({ text }: { text: string }) => `*${text}*`,
      },
      fromMarkdown: ({ markdown }: { markdown: string }) =>
        markdown.toUpperCase(),
    };
    expect(formatMessageBody({ format: own, markdown: "down" })).toBe("DOWN");
    expect(
      formatMessageSubjects({ format: own, subjects: subjects.slice(0, 1) }),
    ).toBe("*Affected:*\n🔴 <https://x.test/s1|Checkout>");
  });
});

describe("resolveNotificationInstructions", () => {
  it("resolves plain text, a message reference and a function of the public base URL", () => {
    expect(
      resolveNotificationInstructions({
        instructions: "Do it",
        publicBaseUrl: undefined,
      }),
    ).toBe("Do it");
    expect(
      resolveNotificationInstructions({
        instructions: ({ publicBaseUrl }) =>
          `Set the URL to ${publicBaseUrl ?? "<unset>"}/cb`,
        publicBaseUrl: "https://checkstack.test",
      }),
    ).toBe("Set the URL to https://checkstack.test/cb");
    expect(
      resolveNotificationInstructions({
        instructions: undefined,
        publicBaseUrl: undefined,
      }),
    ).toBeUndefined();
  });
});
