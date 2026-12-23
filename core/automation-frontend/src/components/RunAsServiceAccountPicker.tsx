import React from "react";
import { HelpLabel } from "../editor/HelpLabel";
import { Link } from "react-router";
import { ExternalLink, KeyRound } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute, APP_DOC_SLUGS, docsPath, requiredMessage } from "@checkstack/common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  EmptyState,
  Button,
  QueryErrorState,
  FormError,
} from "@checkstack/ui";

/**
 * Deep-links into the in-app user guide. The backend serves the Astro Starlight
 * docs build same-origin at `/checkstack/*`, so these are same-origin paths
 * opened in a new tab. They are static doc pages, not app routes - hence a plain
 * anchor (below), never a react-router `<Link>`. Slugs are centralised in
 * `APP_DOC_SLUGS` and guarded by `docs-links.test.ts` against renames.
 */
const DOCS_TEAMS_AND_ACCESS = docsPath({ slug: APP_DOC_SLUGS.teamsAndAccess });
const DOCS_SERVICE_ACCOUNTS = docsPath({ slug: APP_DOC_SLUGS.apiKeys });

/** Settings > Teams and access > Applications. */
const APPLICATIONS_ADMIN_ROUTE = resolveRoute(authRoutes.routes.accessSection, {
  section: "applications",
});

export interface RunAsServiceAccountPickerProps {
  /** Selected application id; `null` while nothing is chosen. */
  value: string | null;
  /** Called with the chosen application id. */
  onValueChange: (next: string) => void;
  /** When false, the picker is read-only (matches the page's `canManage`). */
  disabled?: boolean;
  /** Show the inline "required" validation hint. */
  showError?: boolean;
  /** Called when the user opens and leaves the picker (marks it touched). */
  onTouched?: () => void;
}

/**
 * "Run as (service account)" picker for the automation editor.
 *
 * Populated from the auth plugin's `getBindableApplications` query, which
 * server-side filters to exactly the applications THIS user is allowed to
 * bind (their access rules are a subset of the caller's). The automation
 * then runs with the chosen application's permissions, so picking one is
 * required.
 *
 * Teaching UX:
 *   - An info banner explains what a service account is and why it is
 *     required.
 *   - When no applications are bindable, an `EmptyState` points the user to
 *     the Applications admin and the docs instead of leaving them stuck.
 *   - A FAILED read shows the error with a retry, never the "no service
 *     accounts" empty state; a caller who may not list them sees a note.
 */
export const RunAsServiceAccountPicker: React.FC<
  RunAsServiceAccountPickerProps
> = ({ value, onValueChange, disabled, showError, onTouched }) => {
  const authClient = usePluginClient(AuthApi);
  const read = authClient.getBindableApplications.useGatedQuery({});
  const applications = read.state === "ready" ? read.data : [];
  const isLoading = read.state === "loading";
  const unavailable = read.state === "error" || read.state === "denied";
  const hasNoApplications = read.state === "ready" && applications.length === 0;

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <HelpLabel helpId="automation.runAs" htmlFor="runAs" className="text-sm" subject="Run as">Run as (service account)</HelpLabel>
        <Select
          value={value ?? null}
          onValueChange={onValueChange}
          onOpenChange={(open) => {
            if (!open) onTouched?.();
          }}
          disabled={disabled || hasNoApplications || isLoading || unavailable}
        >
          <SelectTrigger
            id="runAs"
            aria-invalid={showError ? true : undefined}
            className={showError ? "border-destructive" : undefined}
          >
            <SelectValue
              placeholder={
                isLoading ? "Loading service accounts..." : "Select a service account"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {applications.map((app) => (
              <SelectItem key={app.id} value={app.id}>
                <span className="flex flex-col text-left">
                  <span className="truncate">{app.name}</span>
                  {app.description ? (
                    <span className="text-xs text-muted-foreground truncate">
                      {app.description}
                    </span>
                  ) : null}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {showError && !hasNoApplications && !unavailable && (
          <FormError className="text-xs">{requiredMessage({ field: "service account", verb: "choose" })}</FormError>
        )}
      </div>

      {read.state === "error" ? (
        <QueryErrorState
          error={read.error}
          resource="service accounts"
          onRetry={() => void read.refetch()}
        />
      ) : read.state === "denied" ? (
        <p className="text-xs text-muted-foreground">
          You are not allowed to list service accounts, so you cannot choose
          one here.
        </p>
      ) : hasNoApplications ? (
        <EmptyState
          icon={<KeyRound className="h-7 w-7" />}
          title="No service accounts available"
          description={
            <>
              An automation runs with a service account's permissions, but you
              do not have any to bind yet. Create or get access to one in the
              Applications admin, then come back here.
            </>
          }
          actions={
            <>
              <Link to={APPLICATIONS_ADMIN_ROUTE}>
                <Button size="sm" variant="secondary">
                  Open Applications admin
                </Button>
              </Link>
              <a
                href={DOCS_SERVICE_ACCOUNTS}
                target="_blank"
                rel="noreferrer"
              >
                <Button size="sm" variant="ghost">
                  Learn more
                  <ExternalLink className="ml-1 h-3.5 w-3.5" />
                </Button>
              </a>
            </>
          }
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          Runs with this account's permissions.{" "}
          <a
            href={DOCS_TEAMS_AND_ACCESS}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:no-underline"
          >
            Learn more
            <ExternalLink className="h-3 w-3" />
          </a>
        </p>
      )}
    </div>
  );
};
