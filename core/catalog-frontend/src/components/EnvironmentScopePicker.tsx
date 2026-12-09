import { useMemo, useState } from "react";
import { Check, ChevronDown, Layers } from "lucide-react";
import {
  accessApiRef,
  useApi,
  useGlobalScope,
  usePluginClient,
  useQueryClient,
} from "@checkstack/frontend-api";
import { CatalogApi, catalogAccess } from "@checkstack/catalog-common";
import {
  NavigationApi,
  pluginMetadata as navigationMetadata,
} from "@checkstack/navigation-common";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { extractErrorMessage } from "@checkstack/common";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  focusRing,
  useToast,
} from "@checkstack/ui";
import { environmentPickerLabel } from "./environment-scope.logic";

/**
 * The top bar's environment picker (TopBarScopeSlot). Writes the global
 * scope's `env` URL param. (The organization's default environment is reported
 * by `OrganizationDefaultEnvironmentReporter`, which also runs in kiosk mode.)
 * Signed-in users can make the
 * current environment their own default (navigation preferences).
 * Renders nothing while the instance has no environments.
 */
export function EnvironmentScopePicker() {
  const scope = useGlobalScope();
  const catalogClient = usePluginClient(CatalogApi);
  const navigationClient = usePluginClient(NavigationApi);
  const queryClient = useQueryClient();
  const toast = useToast();
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const [open, setOpen] = useState(false);

  // Hidden (and no 403) for visitors who may not read environments, e.g.
  // guests while the Anonymous role holds no catalog rules.
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadEnvironments } = accessApi.useAccess(
    catalogAccess.environment.read,
  );
  const { data } = catalogClient.listEnvironments.useQuery(
    {},
    { enabled: canReadEnvironments },
  );
  const environments = useMemo(
    () => (data ?? []).toSorted((a, b) => a.name.localeCompare(b.name)),
    [data],
  );

  const setPreferences = navigationClient.setPreferences.useMutation({
    onSuccess: () => {
      // The navigation plugin owns the preference query; this mutation lives
      // in catalog-frontend, so invalidate the other plugin's queries.
      void queryClient.invalidateQueries({
        queryKey: [[navigationMetadata.pluginId]],
      });
      toast.success("Default environment saved");
    },
    onError: (error) =>
      toast.error(extractErrorMessage(error, "Could not save the default")),
  });

  if (environments.length === 0) return null;

  const label = environmentPickerLabel({
    environments,
    environmentId: scope.environmentId,
  });
  const select = (environmentId: string | undefined) => {
    scope.setEnvironment({ environmentId });
    setOpen(false);
  };
  const canSetDefault =
    session?.user !== undefined &&
    scope.environmentId !== undefined &&
    scope.environmentId !== scope.defaultEnvironmentId;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Environment: ${label}`}
          className={cn(
            "inline-flex h-8 max-w-[12rem] shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-sm text-foreground hover:bg-muted",
            focusRing,
          )}
        >
          <Layers
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span className="hidden truncate sm:inline">{label}</span>
          <ChevronDown
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <div className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">
          Environment
        </div>
        <ul role="listbox" aria-label="Environment" className="space-y-0.5">
          {[{ id: undefined, name: "All environments" }, ...environments].map(
            (env) => {
              const selected = env.id === scope.environmentId;
              return (
                <li key={env.id ?? "all"}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => select(env.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted",
                      selected && "bg-inset font-bold text-link",
                      focusRing,
                    )}
                  >
                    <span className="flex-1 truncate">{env.name}</span>
                    {env.id !== undefined &&
                      env.id === scope.defaultEnvironmentId && (
                        <span className="text-xs font-normal text-muted-foreground">
                          default
                        </span>
                      )}
                    {selected && <Check className="h-3.5 w-3.5" aria-hidden />}
                  </button>
                </li>
              );
            },
          )}
        </ul>
        {canSetDefault && (
          <div className="mt-2 border-t border-border pt-2">
            <button
              type="button"
              disabled={setPreferences.isPending}
              onClick={() =>
                setPreferences.mutate({
                  defaultEnvironmentId: scope.environmentId ?? null,
                })
              }
              className={cn(
                "w-full rounded px-2 py-1.5 text-left text-sm text-link hover:bg-muted disabled:opacity-60",
                focusRing,
              )}
            >
              Make this my default
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
