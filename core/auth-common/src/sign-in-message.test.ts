import { describe, expect, it } from "bun:test";
import { readSignInMessage, signInMessageCookie } from "./sign-in-message";

describe("the sign-in message cookie", () => {
  const cookie = (message: string, secure = false) => signInMessageCookie({ message, secure });
  const pair = (header: string) => header.split(";")[0] ?? "";

  it("lives for a minute, everywhere on this host, and the page can read it", () => {
    expect(cookie("No.")).toBe(
      "checkstack-sign-in-message=No.; Path=/; SameSite=Lax; Max-Age=60",
    );
  });

  it("cannot be set by another site of the domain on https", () => {
    const header = cookie("No.", true);
    expect(header).toStartWith("__Host-");
    expect(header).toEndWith("; Secure");
    expect(header).not.toContain("Domain");
    // The unprotected name is not read on https.
    expect(readSignInMessage({ cookies: pair(cookie("Evil", false)), secure: true })).toBeUndefined();
  });

  it("brings any sentence back, and nothing in it can add an attribute", () => {
    for (const message of ["Ask an administrator; Domain=evil.example, 100% \"sure\"\r\nX: y", "Grüße 👋"]) {
      const header = cookie(message);
      expect(header.split("; ")).toHaveLength(4);
      expect(header).not.toMatch(/[\r\n]/);
      expect(readSignInMessage({ cookies: `a=1; ${pair(header)}; b=2`, secure: false })).toBe(message);
    }
  });

  it("fits into a cookie whatever the message is", () => {
    const header = cookie("👋".repeat(2000));
    expect(header.length).toBeLessThan(4000);
    expect(readSignInMessage({ cookies: pair(header), secure: false })).toBe("👋".repeat(300));
    expect(() => cookie("\uD83D")).not.toThrow();
  });

  it("reads nothing from an empty, missing or broken cookie", () => {
    expect(cookie("")).toContain("Max-Age=0");
    for (const cookies of ["", "a=1", "checkstack-sign-in-message=", "checkstack-sign-in-message=%"]) {
      expect(readSignInMessage({ cookies, secure: false })).toBeUndefined();
    }
  });
});
