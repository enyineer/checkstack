/**
 * The dev-only persona switcher of the Vite shell.
 *
 * Authorization itself is the backend's job (see `dev-auth.ts` in
 * `@checkstack/backend`: the persona rides in the `checkstack_dev_persona`
 * cookie and is evaluated through the real auth path). The shell only needs
 * two small things, both implemented here as pure request handlers so they are
 * unit-testable, then mounted by a Vite plugin:
 *
 * 1. `GET /__checkstack-dev/persona?as=<persona>&return=<path>` sets the cookie
 *    and redirects back, so a persona can be switched without a restart.
 * 2. `GET /api/auth/get-session` answers the browser's session probe. The dev
 *    auth bypasses better-auth entirely, so without this the browser would
 *    always look signed out and `{ signedIn }` gates would hide pages that the
 *    persona may open. A signed-in persona gets a session for its identity, the
 *    guest gets `null` (exactly what better-auth returns when signed out).
 *
 * Plus a tiny floating badge that shows the current persona and switches it.
 */
import type { Plugin } from "vite";
import { DEV_PERSONAS, devPersonaSchema, type DevPersona } from "@checkstack/common";
import {
  DEV_PERSONA_COOKIE,
  DEV_PERSONA_DESCRIPTIONS,
  identityOfPersona,
  personaFromCookieHeader,
} from "@checkstack/common/host";

export const PERSONA_SWITCH_PATH = "/__checkstack-dev/persona";
export const SESSION_PATH = "/api/auth/get-session";

export interface ShellResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** A same-origin path to return to; anything else is replaced by `/`. */
export function safeReturnPath({
  value,
}: {
  value: string | null | undefined;
}): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || /[\r\n]/.test(value)) return "/";
  return value;
}

/**
 * Handle a request the persona shell owns, or return `undefined` so the
 * request falls through to the proxy and the rest of the dev server.
 */
export function handlePersonaShellRequest({
  method,
  url,
  cookieHeader,
  defaultPersona,
  now = new Date(),
}: {
  method: string;
  /** Path and query, e.g. `/__checkstack-dev/persona?as=viewer`. */
  url: string;
  cookieHeader: string | null | undefined;
  defaultPersona: DevPersona;
  now?: Date;
}): ShellResponse | undefined {
  if (method !== "GET") return undefined;
  const parsed = new URL(url, "http://dev.local");

  if (parsed.pathname === PERSONA_SWITCH_PATH) {
    const requested = devPersonaSchema.safeParse(parsed.searchParams.get("as"));
    if (!requested.success) {
      return {
        status: 400,
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: `Unknown persona. Use one of: ${DEV_PERSONAS.join(", ")}.`,
      };
    }
    return {
      status: 302,
      headers: {
        location: safeReturnPath({ value: parsed.searchParams.get("return") }),
        "set-cookie": `${DEV_PERSONA_COOKIE}=${requested.data}; Path=/; SameSite=Lax`,
        "cache-control": "no-store",
      },
      body: "",
    };
  }

  if (parsed.pathname === SESSION_PATH) {
    const persona = personaFromCookieHeader({
      cookieHeader,
      fallback: defaultPersona,
    });
    const identity = identityOfPersona({ persona });
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const body = identity
      ? {
          session: {
            id: `dev-session-${identity.id}`,
            userId: identity.id,
            token: "checkstack-dev",
            expiresAt: expires.toISOString(),
          },
          user: {
            id: identity.id,
            name: identity.name,
            email: identity.email,
            emailVerified: true,
          },
        }
      : null;
    return {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      body: JSON.stringify(body),
    };
  }
  return undefined;
}

/**
 * The badge script. Plain DOM (no React) so it works for every plugin and
 * cannot be affected by the plugin's own components. Values are embedded as
 * JSON, never concatenated into markup.
 */
export function renderPersonaSwitcherScript({
  defaultPersona,
}: {
  defaultPersona: DevPersona;
}): string {
  const config = JSON.stringify({
    cookie: DEV_PERSONA_COOKIE,
    fallback: defaultPersona,
    path: PERSONA_SWITCH_PATH,
    personas: DEV_PERSONAS.map((id) => ({
      id,
      title: DEV_PERSONA_DESCRIPTIONS[id],
    })),
  });
  return String.raw`(() => {
  const config = ${config};
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(config.cookie + "="));
  const stored = match ? match.slice(config.cookie.length + 1) : "";
  const current = config.personas.some((p) => p.id === stored) ? stored : config.fallback;
  const wrap = document.createElement("div");
  wrap.setAttribute("data-checkstack-dev-persona", current);
  // A small tab on the top edge, over the empty middle of the top bar: the
  // bottom holds the sidebar's own controls and the save bar of every editor.
  wrap.style.cssText =
    "position:fixed;left:57%;top:0;z-index:2147483647;display:flex;gap:4px;align-items:center;padding:1px 6px;border-radius:0 0 6px 6px;background:#111;color:#eee;font:11px/16px system-ui,sans-serif;opacity:.9";
  const label = document.createElement("label");
  label.textContent = "Dev:";
  label.title = "Who the dev server signs you in as";
  label.htmlFor = "checkstack-dev-persona";
  const select = document.createElement("select");
  select.id = "checkstack-dev-persona";
  select.setAttribute("aria-label", "Dev persona");
  select.title = config.personas.map((p) => p.id + ": " + p.title).join("\n");
  select.style.cssText = "padding:0;background:#222;color:#eee;border:1px solid #555;border-radius:4px;font:inherit";
  for (const persona of config.personas) {
    const option = document.createElement("option");
    option.value = persona.id;
    option.textContent = persona.id;
    option.title = persona.title;
    option.selected = persona.id === current;
    select.append(option);
  }
  select.addEventListener("change", () => {
    const back = location.pathname + location.search + location.hash;
    location.href = config.path + "?as=" + encodeURIComponent(select.value) + "&return=" + encodeURIComponent(back);
  });
  wrap.append(label, select);
  document.body.append(wrap);
})();`;
}

/** The Vite plugin that mounts the persona shell on the dev server. */
export function createPersonaShellPlugin({
  defaultPersona,
}: {
  defaultPersona: DevPersona;
}): Plugin {
  return {
    name: "checkstack-dev-persona-shell",
    configureServer(server) {
      // Registered directly (not in a returned callback) so it runs BEFORE
      // Vite's proxy, which would otherwise forward the session probe.
      server.middlewares.use((req, res, next) => {
        const response = handlePersonaShellRequest({
          method: req.method ?? "GET",
          url: req.url ?? "/",
          cookieHeader: req.headers.cookie,
          defaultPersona,
        });
        if (!response) return next();
        res.statusCode = response.status;
        for (const [name, value] of Object.entries(response.headers)) {
          res.setHeader(name, value);
        }
        res.end(response.body);
      });
    },
    transformIndexHtml() {
      return [
        {
          tag: "script",
          children: renderPersonaSwitcherScript({ defaultPersona }),
          injectTo: "body",
        },
      ];
    },
  };
}
