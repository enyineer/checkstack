import { describe, expect, it } from "bun:test";
import {
  mailLinkText,
  readMailLink,
  withoutMailLink,
  type MailLinkState,
} from "./mail-link.logic";

const STATES: readonly MailLinkState[] = ["pending", "ok", "unknown", "closed", "failed"];

describe("mail links", () => {
  it("reads the link and takes its secret out of the address", () => {
    expect(readMailLink({ search: "?verify=abc" })).toEqual({ kind: "verify", token: "abc" });
    expect(readMailLink({ search: "?unsubscribe=x&a=1" })).toEqual({ kind: "unsubscribe", token: "x" });
    expect(readMailLink({ search: "?verify=" })).toBeUndefined();
    expect(withoutMailLink({ href: "https://s.example/p?verify=abc&lang=en#top" })).toBe("/p?lang=en#top");
  });

  it("claims success only when it was one", () => {
    for (const kind of ["verify", "unsubscribe"] as const) {
      const ok = mailLinkText({ kind, state: "ok", canSubscribe: true }).title;
      for (const state of STATES.filter((s) => s !== "ok")) {
        for (const canSubscribe of [true, false]) {
          const { title, text = "" } = mailLinkText({ kind, state, canSubscribe });
          expect(title).not.toBe(ok);
          expect(`${title} ${text}`).not.toMatch(/subscription is confirmed|You are unsubscribed/);
        }
      }
    }
  });

  it("points to the form only when there is one", () => {
    const text = (canSubscribe: boolean) =>
      mailLinkText({ kind: "verify", state: "unknown", canSubscribe }).text;
    expect(text(true)).toContain("end of this page");
    expect(text(false)).not.toContain("end of this page");
  });
});
