import { describe, expect, it } from "bun:test";
import {
  PERSONA_SWITCH_PATH,
  SESSION_PATH,
  handlePersonaShellRequest,
  renderPersonaSwitcherScript,
  safeReturnPath,
} from "./dev-persona-shell";

const NOW = new Date("2026-12-10T10:00:00.000Z");

describe("handlePersonaShellRequest: switching", () => {
  it("sets the persona cookie and redirects back to a local path", () => {
    const response = handlePersonaShellRequest({
      method: "GET",
      url: `${PERSONA_SWITCH_PATH}?as=viewer&return=${encodeURIComponent("/systems?x=1")}`,
      cookieHeader: undefined,
      defaultPersona: "admin",
    });
    expect(response?.status).toBe(302);
    expect(response?.headers.location).toBe("/systems?x=1");
    expect(response?.headers["set-cookie"]).toContain(
      "checkstack_dev_persona=viewer",
    );
  });

  it("rejects an unknown persona without setting a cookie", () => {
    const response = handlePersonaShellRequest({
      method: "GET",
      url: `${PERSONA_SWITCH_PATH}?as=root`,
      cookieHeader: undefined,
      defaultPersona: "admin",
    });
    expect(response?.status).toBe(400);
    expect(response?.headers["set-cookie"]).toBeUndefined();
  });

  it("does not redirect off-site", () => {
    expect(safeReturnPath({ value: "//evil.example" })).toBe("/");
    expect(safeReturnPath({ value: "https://evil.example" })).toBe("/");
    expect(safeReturnPath({ value: "/a\\b" })).toBe("/");
    expect(safeReturnPath({ value: undefined })).toBe("/");
    expect(safeReturnPath({ value: "/ok" })).toBe("/ok");
  });

  it("ignores other methods and paths", () => {
    expect(
      handlePersonaShellRequest({
        method: "POST",
        url: PERSONA_SWITCH_PATH,
        cookieHeader: undefined,
        defaultPersona: "admin",
      }),
    ).toBeUndefined();
    expect(
      handlePersonaShellRequest({
        method: "GET",
        url: "/api/catalog/getSystems",
        cookieHeader: undefined,
        defaultPersona: "admin",
      }),
    ).toBeUndefined();
  });
});

describe("handlePersonaShellRequest: session probe", () => {
  const session = ({
    cookieHeader,
    defaultPersona,
  }: {
    cookieHeader?: string;
    defaultPersona: "admin" | "editor" | "viewer" | "guest";
  }) => {
    const response = handlePersonaShellRequest({
      method: "GET",
      url: SESSION_PATH,
      cookieHeader,
      defaultPersona,
      now: NOW,
    });
    return JSON.parse(response?.body ?? "undefined") as {
      user: { id: string; email: string };
      session: { userId: string; expiresAt: string };
    } | null;
  };

  it("signs the admin persona in as the dev user", () => {
    const body = session({ defaultPersona: "admin" });
    expect(body?.user.id).toBe("dev-user");
    expect(body?.session.userId).toBe("dev-user");
    expect(new Date(body?.session.expiresAt ?? "").getTime()).toBeGreaterThan(
      NOW.getTime(),
    );
  });

  it("signs editor and viewer in as their seeded users", () => {
    expect(session({ defaultPersona: "editor" })?.user.id).toBe("dev-editor");
    expect(session({ defaultPersona: "viewer" })?.user.email).toBe(
      "viewer@checkstack.local",
    );
  });

  it("answers null (signed out) for the guest", () => {
    expect(session({ defaultPersona: "guest" })).toBeNull();
  });

  it("follows the switcher cookie over the default", () => {
    expect(
      session({
        cookieHeader: "checkstack_dev_persona=guest",
        defaultPersona: "admin",
      }),
    ).toBeNull();
    expect(
      session({
        cookieHeader: "checkstack_dev_persona=editor",
        defaultPersona: "admin",
      })?.user.id,
    ).toBe("dev-editor");
  });
});

describe("renderPersonaSwitcherScript", () => {
  it("embeds the config as JSON and lists every persona", () => {
    const script = renderPersonaSwitcherScript({ defaultPersona: "viewer" });
    expect(script).toContain('"fallback":"viewer"');
    for (const persona of ["admin", "editor", "viewer", "guest"]) {
      expect(script).toContain(`"id":"${persona}"`);
    }
    expect(script).toContain(PERSONA_SWITCH_PATH);
  });
});
