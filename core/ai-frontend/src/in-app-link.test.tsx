import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { inAppQueryLink } from "./in-app-link";

function click({ html, selector }: { html: string; selector: string }) {
  const root = document.createElement("div");
  root.innerHTML = html;
  return inAppQueryLink({ target: root.querySelector(selector) });
}

describe("inAppQueryLink", () => {
  it("returns a query-only link, also from an element inside the anchor", () => {
    const html = `<a href="?panel=tour&chapter=incident.respond"><strong>Incidents</strong></a>`;
    expect(click({ html, selector: "strong" })).toBe(
      "?panel=tour&chapter=incident.respond",
    );
  });

  it("leaves external, absolute and hash links to the browser", () => {
    for (const href of ["https://example.com", "/incidents", "#top"]) {
      expect(click({ html: `<a href="${href}">x</a>`, selector: "a" })).toBeUndefined();
    }
  });

  it("ignores clicks that are not on a link", () => {
    expect(click({ html: "<p>text</p>", selector: "p" })).toBeUndefined();
    expect(inAppQueryLink({ target: null })).toBeUndefined();
  });
});
