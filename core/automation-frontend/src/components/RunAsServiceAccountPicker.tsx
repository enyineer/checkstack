import React from "react";
import { AUTOMATION_FIELD_HELP } from "@checkstack/automation-common";
import { Link } from "react-router";
import { ExternalLink, KeyRound } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import {
  resolveRoute,
  APP_DOC_SLUGS,
  docsPath,
  requiredMessage,
} from "@checkstack/common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  EmptyState,
  Button,
  QueryErrorState,
  FormRow,
} from "@checkstack/ui";

/**
 * Deep-links into the in-app user guide. The backend serves the Astro Starlight
 * docs build same-origin at `/checkstack/*`, so these are same-origin paths
 * opened in a new tab. They are static doc pages, not app routes - hence a plain
 * anchor (below), never a react-router `<Link>`. Slugs are centralized in
 * `APP_DOC_SLUGS` and guarded by `docs-links.test.ts` against renames.
 */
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
 * "Runs as" picker for the automation editor.
 *
 * Populated from the auth plugin's `getBindableApplications` query, which
 * server-side filters to exactly the applications THIS user is allowed to
 * bind (their access rules are a subset of the caller's). The automation
 * then runs with the chosen application's permissions, so picking one is
 * required.
 *
 * Teaching UX:
 *   - One line says what a service account is for, "Learn more" the rest.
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
    <FormRow
      label="Runs as"
      htmlFor="runAs"
      hint="The service account whose permissions it uses."
      more={AUTOMATION_FIELD_HELP["automation.runAs"]}
      error={
        showError && !hasNoApplications && !unavailable
          ? requiredMessage({ field: "service account", verb: "choose" })
          : undefined
      }
    >
      <div className="space-y-2">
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
                isLoading
                  ? "Loading service accounts..."
                  : "Select a service account"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {applications.map((app) => (
              <SelectItem
                key={app.id}
                value={app.id}
                description={app.description ?? undefined}
              >
                {app.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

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
                An automation runs with the permissions of a service account,
                and there is none you may use yet. Create one under
                Applications, or ask an admin for one, then come back here.
              </>
            }
            actions={
              <>
                <Button size="sm" variant="secondary" asChild>
                  <Link to={APPLICATIONS_ADMIN_ROUTE}>Open Applications</Link>
                </Button>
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
        ) : null}
      </div>
    </FormRow>
  );
};
