import { describe, expect, it } from "bun:test";
import type { BrowserContext, Page } from "@playwright/test";
import { DEV_PERSONA_COOKIE } from "@checkstack/common";
import { asPersona, setPersonaCookie } from "./playwright";

interface Cookie {
  name: string;
  value: string;
  url?: string;
}

function fakePage({ url }: { url: string }) {
  const cookies: Cookie[] = [];
  const reloads: number[] = [];
  const context = {
    addCookies: async (added: Cookie[]) => {
      cookies.push(...added);
    },
  } as unknown as BrowserContext;
  const page = {
    context: () => context,
    url: () => url,
    reload: async () => {
      reloads.push(1);
    },
  } as unknown as Page;
  return { page, context, cookies, reloads };
}

describe("setPersonaCookie", () => {
  it("sets the dev persona cookie the dev server's switcher sets", async () => {
    const { context, cookies } = fakePage({ url: "about:blank" });
    await setPersonaCookie({
      context,
      persona: "viewer",
      baseURL: "http://127.0.0.1:5173",
    });
    expect(cookies).toEqual([
      {
        name: DEV_PERSONA_COOKIE,
        value: "viewer",
        url: "http://127.0.0.1:5173",
      },
    ]);
  });

  it("rejects an unknown persona before touching the browser", async () => {
    const { context, cookies } = fakePage({ url: "about:blank" });
    await expect(
      setPersonaCookie({
        context,
        persona: "root" as never,
        baseURL: "http://127.0.0.1:5173",
      }),
    ).rejects.toThrow(/Unknown persona "root"\. Use one of: admin, editor, viewer, guest/);
    expect(cookies).toEqual([]);
  });

  it("needs a base URL to scope the cookie", async () => {
    const { context } = fakePage({ url: "about:blank" });
    await expect(
      setPersonaCookie({ context, persona: "admin", baseURL: undefined }),
    ).rejects.toThrow(/baseURL/);
  });
});

describe("asPersona", () => {
  it("switches the cookie and reloads the page it is on", async () => {
    const { page, cookies, reloads } = fakePage({
      url: "http://127.0.0.1:5173/widgets",
    });
    await asPersona({ page, persona: "guest" });
    expect(cookies[0]).toMatchObject({ value: "guest", url: "http://127.0.0.1:5173" });
    expect(reloads).toHaveLength(1);
  });

  it("applies to the next navigation only when asked not to reload", async () => {
    const { page, reloads } = fakePage({ url: "http://127.0.0.1:5173/" });
    await asPersona({ page, persona: "editor", reload: false });
    expect(reloads).toHaveLength(0);
  });

  it("does not reload a blank page", async () => {
    const { page, reloads } = fakePage({ url: "about:blank" });
    await expect(asPersona({ page, persona: "admin" })).rejects.toThrow(/baseURL/);
    expect(reloads).toHaveLength(0);
  });
});
