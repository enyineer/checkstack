import { describe, expect, it } from "bun:test";
import { buildMentionMarkdown } from "@checkstack/common";
import { buildUpdateMessageSuffix } from "@checkstack/notification-common";
import {
  escapeSlackText,
  markdownToSlackMrkdwn,
  slackMessageFormat,
} from "./format";

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

function randomTexts({
  alphabet,
  count,
}: {
  alphabet: string[];
  count: number;
}): string[] {
  const out: string[] = [];
  let state = 29;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state >>> 8;
  };
  for (let n = 0; n < count; n++) {
    let text = "";
    const length = next() % 12;
    for (let i = 0; i < length; i++) text += alphabet[next() % alphabet.length];
    out.push(text);
  }
  return out;
}

describe("markdownToSlackMrkdwn", () => {
  it("converts bold to Slack format", () => {
    const result = markdownToSlackMrkdwn({ markdown: "**bold**" });
    expect(result).toBe("*bold*");
  });

  it("converts double underscore to Slack bold", () => {
    const result = markdownToSlackMrkdwn({ markdown: "__bold__" });
    expect(result).toBe("*bold*");
  });

  it("converts links to Slack format", () => {
    const result = markdownToSlackMrkdwn({
      markdown: "[link](https://example.com)",
    });
    expect(result).toBe("<https://example.com|link>");
  });

  it("converts strikethrough", () => {
    const result = markdownToSlackMrkdwn({ markdown: "~~strikethrough~~" });
    expect(result).toBe("~strikethrough~");
  });

  it("preserves inline code", () => {
    const result = markdownToSlackMrkdwn({ markdown: "`code`" });
    expect(result).toBe("`code`");
  });
});

describe("slack message format", () => {
  it("is declared with its own id and renders links and emphasis in mrkdwn", () => {
    expect(slackMessageFormat.id).toBe("slack-mrkdwn");
    expect(
      slackMessageFormat.syntax.link({
        name: "Checkout",
        url: "https://x.test/c",
      }),
    ).toBe("<https://x.test/c|Checkout>");
    expect(slackMessageFormat.syntax.strong({ text: "Affected:" })).toBe(
      "*Affected:*",
    );
    expect(
      slackMessageFormat.fromMarkdown({
        markdown: "**Down**: see [runbook](https://x.test/rb)",
      }),
    ).toBe("*Down*: see <https://x.test/rb|runbook>");
  });

  it("escapes Slack mentions and links in an untrusted subject name", () => {
    expect(
      slackMessageFormat.syntax.link({
        name: "<!channel>",
        url: "https://x.test",
      }),
    ).toBe("<https://x.test|&lt;!channel&gt;>");
  });
});

describe("escapeSlackText", () => {
  it("turns Slack mentions and links in untrusted text into literal text", () => {
    const out = escapeSlackText({
      text: "<!channel> <@U123> <https://x.test|click> & more",
    });
    expect(out).not.toContain("<");
    expect(out).toBe(
      "&lt;!channel&gt; &lt;@U123&gt; &lt;https://x.test|click&gt; &amp; more",
    );
  });
});

describe("a mention in an update never leaks the internal scheme into Slack mrkdwn", () => {
  it("renders the mentioned name as a plain label or a real link, never checkstack:", () => {
    const mention = buildMentionMarkdown({
      type: "maintenance",
      id: "9f1c-abc",
      label: "Database upgrade",
    });
    const body =
      'Incident **"API outage"** has been updated.' +
      buildUpdateMessageSuffix({ message: `Details in ${mention}` });
    const out = slackMessageFormat.fromMarkdown({ markdown: body });
    expect(out).not.toContain("checkstack:");
    expect(out).toContain("Database upgrade");
  });
});

describe("markdownToSlackMrkdwn links", () => {
  const original = (markdown: string): string =>
    markdown
      .replaceAll(/~~(.+?)~~/g, "~$1~")
      .replaceAll(/\[([^\]]+)\]\(([^)]+)\)/g, "<$2|$1>")
      .replaceAll(/\*\*(.+?)\*\*/g, "*$1*")
      .replaceAll(/__(.+?)__/g, "*$1*");

  it("matches the regex it replaces", () => {
    const inputs = [
      "see [docs](https://x.test)",
      "[a[b](u) and [c](d)",
      ...randomTexts({
        alphabet: ["[", "]", "(", ")", "a", " ", "**"],
        count: 20_000,
      }),
    ];
    for (const markdown of inputs) {
      expect(markdownToSlackMrkdwn({ markdown })).toBe(original(markdown));
    }
  });

  it("is fast on many unclosed brackets", () => {
    expectFast(() => markdownToSlackMrkdwn({ markdown: "[".repeat(100_000) }));
  });
});
