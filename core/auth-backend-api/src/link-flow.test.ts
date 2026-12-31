import { describe, expect, it } from "bun:test";
import { LINK_FLOW_COOKIE } from "@checkstack/auth-common";
import {
  clearLinkFlowCookieHeader,
  isSecureBaseUrl,
  linkFlowCookieHeader,
  linkPendingLocation,
  linkPendingResponse,
  readLinkFlowToken,
} from "./link-flow";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789_-AB";

describe("link-flow cookie", () => {
  it("is HttpOnly, scoped to the auth API and Secure on https", () => {
    const header = linkFlowCookieHeader({ token: TOKEN, secure: true });
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Path=/api/auth");
    expect(header).toContain("Secure");
    expect(linkFlowCookieHeader({ token: TOKEN, secure: false })).not.toContain(
      "Secure",
    );
    expect(clearLinkFlowCookieHeader({ secure: true })).toContain("Max-Age=0");
  });

  it("reads the token back from a Cookie header and ignores anything else", () => {
    expect(
      readLinkFlowToken({
        cookieHeader: `a=1; ${LINK_FLOW_COOKIE}=${TOKEN}; b=2`,
      }),
    ).toBe(TOKEN);
    expect(readLinkFlowToken({ cookieHeader: "a=1" })).toBeUndefined();
    expect(
      readLinkFlowToken({ cookieHeader: `${LINK_FLOW_COOKIE}=bad value;'` }),
    ).toBeUndefined();
  });

  it("detects https base URLs", () => {
    expect(isSecureBaseUrl({ baseUrl: "https://x" })).toBe(true);
    expect(isSecureBaseUrl({ baseUrl: undefined })).toBe(false);
  });
});

describe("linkPendingResponse (what a strategy plugin answers with)", () => {
  it("redirects to the waiting page and hands over the cookie, never the token in the URL", () => {
    const res = linkPendingResponse({
      linkFlowToken: TOKEN,
      baseUrl: "https://cs.example",
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    expect(location).toBe(
      linkPendingLocation({ baseUrl: "https://cs.example" }),
    );
    expect(location).not.toContain(TOKEN);
    expect(res.headers.getSetCookie()[0]).toContain(
      `${LINK_FLOW_COOKIE}=${TOKEN}`,
    );
  });
});
