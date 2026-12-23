/**
 * Guard (UX critic M12): every page has exactly one h1, its title.
 *
 * Inside the app shell the title comes from `PageHeader` (via `PageLayout` /
 * `SettingsPageLayout`), so a hand-written `<h1>` in a page would be a second
 * one. Only layouts that render OUTSIDE `PageLayout` (public status pages,
 * wall/kiosk views, the not-found and error screens, the landing page) may
 * render their own h1; they are listed here with the reason.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

/** Files allowed to render an `<h1>`, each the only title of its screen. */
const OWN_TITLE_LAYOUTS: Record<string, string> = {
  "core/ui/src/components/Page.tsx": "PageHeader: the page title of every shell page",
  "core/ui/src/components/NotFound.tsx": "not-found screen, no PageHeader",
  "core/ui/src/components/AccessDenied.tsx":
    "only with `pageTitle`, where it replaces the page and its PageHeader",
  "core/frontend/src/App.tsx": "error boundary screen, no PageHeader",
  "core/frontend/src/public-app.tsx": "public bundle 'no status page' screen",
  "core/dashboards-frontend/src/components/DashboardView.tsx":
    "kiosk variant only (the shell variant uses PageLayout)",
  "core/dashboards-frontend/src/components/DashboardWallView.tsx": "wall view, no shell",
  "core/triage-frontend/src/components/WallView.tsx": "wall view, no shell",
  "core/status-page-frontend/src/pages/PublicStatusPage.tsx": "public status page",
  "core/incident-frontend/src/status-page/IncidentDetailView.tsx":
    "public incident detail page (contributed to the status page, no shell)",
  "core/maintenance-frontend/src/status-page/MaintenanceDetailView.tsx":
    "public maintenance detail page (contributed to the status page, no shell)",
};

function listTsx(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listTsx(full, out);
    else if (entry.endsWith(".tsx") && !entry.includes(".test.") && !entry.includes(".stories.")) {
      out.push(full);
    }
  }
  return out;
}

const files = ["core", "plugins"].flatMap((root) =>
  readdirSync(path.join(ROOT, root))
    .map((name) => path.join(ROOT, root, name, "src"))
    .filter((dir) => {
      try {
        return statSync(dir).isDirectory();
      } catch {
        return false;
      }
    })
    .flatMap((dir) => listTsx(dir)),
);

describe("one h1 per page", () => {
  it("renders <h1> only in the page header and in layouts outside PageLayout", () => {
    const offenders = files
      .map((file) => path.relative(ROOT, file))
      .filter((rel) => !(rel in OWN_TITLE_LAYOUTS))
      .filter((rel) => /<h1[\s>]/.test(readFileSync(path.join(ROOT, rel), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("keeps the allowlist honest (every entry still renders an h1)", () => {
    const stale = Object.keys(OWN_TITLE_LAYOUTS).filter(
      (rel) => !/<h1[\s>]/.test(readFileSync(path.join(ROOT, rel), "utf8")),
    );
    expect(stale).toEqual([]);
  });

  it("gives every minimal-chrome screen (sign-in, onboarding) an h1 title", () => {
    // These cards ARE the screen: no PageHeader renders around them.
    const minimalPages = [
      "LoginPage",
      "RegisterPage",
      "ForgotPasswordPage",
      "ResetPasswordPage",
      "OnboardingPage",
      "OAuthConsentPage",
      "AuthErrorPage",
      "LinkRequestNotMePage",
    ].map((name) => `core/auth-frontend/src/components/${name}.tsx`);
    const offenders = minimalPages.filter((rel) => {
      const source = readFileSync(path.join(ROOT, rel), "utf8");
      return /<CardTitle(?![^>]*as="h1")/.test(source);
    });
    expect(offenders).toEqual([]);
  });
});
