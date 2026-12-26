import { describe, expect, it } from "bun:test";
import {
  DISCORD_NO_MENTIONS,
  discordMessageFormat,
  escapeDiscordText,
} from "./format";

describe("discord message format", () => {
  it("passes the markdown body through and escapes untrusted link labels", () => {
    expect(discordMessageFormat.id).toBe("discord-markdown");
    expect(
      discordMessageFormat.fromMarkdown({
        markdown: "**Down** [runbook](https://x.test)",
      }),
    ).toBe("**Down** [runbook](https://x.test)");
    const link = discordMessageFormat.syntax.link({
      name: "@everyone",
      url: "https://x.test",
    });
    expect(link).not.toContain("@everyone");
    expect(link).toContain("](https://x.test)");
    expect(discordMessageFormat.syntax.strong({ text: "Affected:" })).toBe(
      "**Affected:**",
    );
  });

  it("makes every mention in the content inert", () => {
    expect(DISCORD_NO_MENTIONS).toEqual({ parse: [] });
  });
});

describe("escapeDiscordText", () => {
  it("neutralizes Discord mentions and markdown", () => {
    const out = escapeDiscordText({
      text: "@everyone @here <@123> <@&9> **bold** [x](http://e)",
    });
    expect(out).not.toContain("@everyone");
    expect(out).not.toContain("@here");
    expect(out).not.toContain("<@");
    expect(out).toContain(String.raw`\*\*bold\*\*`);
    expect(out).toContain(String.raw`\[x\]`);
  });
});
