import { describe, expect, it } from "bun:test";
import {
  EMAIL_COLORS,
  EMAIL_IMPORTANCE_BADGES,
  EMAIL_SUBJECT_STATUS,
  renderFooterText,
  wrapInEmailLayout,
} from "./email-layout";

const CHECKSTACK_LINK =
  '<a href="https://checkstack.dev" style="color: inherit; text-decoration: underline;">Checkstack</a>';

describe("renderFooterText", () => {
  it("links the Checkstack wordmark to the public site", () => {
    expect(renderFooterText("This is an automated notification from Checkstack.")).toBe(
      `This is an automated notification from ${CHECKSTACK_LINK}.`,
    );
  });

  it("leaves footer text without the wordmark untouched", () => {
    expect(renderFooterText("Sent by your monitoring platform")).toBe(
      "Sent by your monitoring platform",
    );
  });

  it("still escapes HTML in the surrounding text", () => {
    const rendered = renderFooterText('<script>alert("x")</script> from Checkstack');
    expect(rendered).not.toContain("<script>");
    expect(rendered).toContain("&lt;script&gt;");
    expect(rendered).toContain(CHECKSTACK_LINK);
  });
});

describe("wrapInEmailLayout footer", () => {
  it("renders the default footer with a Checkstack link", () => {
    const html = wrapInEmailLayout({
      title: "Test",
      bodyHtml: "<p>hi</p>",
      importance: "info",
    });
    expect(html).toContain(CHECKSTACK_LINK);
  });
});

describe("wrapInEmailLayout Porcelain chrome", () => {
  const base = {
    title: "Database down",
    bodyHtml: "<p>body</p>",
    importance: "info" as const,
  };

  it("uses an ink header with the Checkstack mark and no grid pattern", () => {
    const html = wrapInEmailLayout(base);
    expect(html).toContain(`background-color: ${EMAIL_COLORS.ink}; padding`);
    expect(html).toContain("&#10003;");
    expect(html).not.toContain("data:image/svg+xml");
    expect(html).not.toContain("box-shadow");
    expect(html).not.toContain("text-transform: uppercase");
  });

  it("puts the card on the Porcelain ground with cobalt links", () => {
    const html = wrapInEmailLayout(base);
    expect(html).toContain(`background-color: ${EMAIL_COLORS.ground}`);
    expect(html).toContain(`a { color: ${EMAIL_COLORS.link}; }`);
  });

  it("renders the CTA in ink by default and honours a brand override", () => {
    const action = { label: "Open", url: "https://example.com/x" };
    const ink = wrapInEmailLayout({ ...base, action });
    expect(ink).toContain(`bgcolor="${EMAIL_COLORS.ink}"`);
    const branded = wrapInEmailLayout({
      ...base,
      action,
      primaryColor: "#123456",
    });
    expect(branded).toContain('bgcolor="#123456"');
    // Links stay cobalt even with a brand CTA colour.
    expect(branded).toContain(`a { color: ${EMAIL_COLORS.link}; }`);
  });

  it("keeps info neutral and maps warning / critical to degraded / down", () => {
    expect(EMAIL_IMPORTANCE_BADGES.info.color).toBe(EMAIL_COLORS.headerMuted);
    expect(EMAIL_IMPORTANCE_BADGES.warning.color).toBe(
      EMAIL_COLORS.headerDegraded,
    );
    expect(EMAIL_IMPORTANCE_BADGES.critical.color).toBe(
      EMAIL_COLORS.headerDown,
    );
    const html = wrapInEmailLayout({ ...base, importance: "critical" });
    expect(html).toContain(`color: ${EMAIL_COLORS.headerDown};`);
    expect(html).toContain("Critical");
  });

  it("shows subject status as glyph shape plus word", () => {
    const html = wrapInEmailLayout({
      ...base,
      subjects: [
        { kind: "system", id: "1", name: "API", status: "unhealthy" },
        {
          kind: "system",
          id: "2",
          name: "Web",
          status: "healthy",
          url: "https://example.com/s/2",
        },
      ],
    });
    expect(html).toContain(EMAIL_SUBJECT_STATUS.unhealthy.glyph);
    expect(html).toContain(">Down</span>");
    expect(html).toContain(">Up</span>");
    expect(html).not.toContain("border-radius:50%");
    expect(html).toContain(
      `href="https://example.com/s/2" style="color:${EMAIL_COLORS.link};`,
    );
  });
});

describe("wrapInEmailLayout rich content", () => {
  const base = { title: "Incident opened", bodyHtml: "<p>body</p>", importance: "critical" as const };

  it("renders fields, the source / time meta line and an image", () => {
    const html = wrapInEmailLayout({
      ...base,
      fields: [
        { name: "Status", value: "Investigating" },
        { name: "Duration", value: "12 min" },
      ],
      source: "Incidents",
      timestamp: new Date("2026-05-01T09:48:00.000Z"),
      imageUrl: "https://app.test/chart.png",
    });
    expect(html).toContain("Status");
    expect(html).toContain("Investigating");
    expect(html).toContain("Incidents · 2026-05-01 09:48 UTC");
    expect(html).toContain('src="https://app.test/chart.png"');
  });

  it("escapes field text and omits the sections when empty", () => {
    const html = wrapInEmailLayout({
      ...base,
      fields: [{ name: "<b>n</b>", value: '"v" & <i>' }],
    });
    expect(html).toContain("&lt;b&gt;n&lt;/b&gt;");
    expect(html).toContain("&quot;v&quot; &amp; &lt;i&gt;");
    const plain = wrapInEmailLayout(base);
    expect(plain).not.toContain("UTC");
    expect(plain).not.toContain("<img src=");
  });

  it("never emits a non-web link as an href (action, subject or image)", () => {
    const html = wrapInEmailLayout({
      ...base,
      action: { label: "Open", url: "javascript:alert(1)" },
      imageUrl: "data:image/svg+xml,<svg/>",
      subjects: [{ kind: "catalog.system", id: "1", name: "S", url: "javascript:alert(2)" }],
    });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:image");
    expect(html).not.toContain('class="button"');
  });
});
