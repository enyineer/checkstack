import React, { useMemo, useState } from "react";
import { Home, ListChecks, RotateCcw, User, Users } from "lucide-react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi, type HomeDashboard } from "@checkstack/dashboards-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Input,
  MenuCloseContext,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  toastError,
  toastSuccess,
  useToast,
} from "@checkstack/ui";

type Scope = "user" | "global";

/** Writes the home choice for a scope; resolves once saved. */
function useSetHome() {
  const client = usePluginClient(DashboardsApi);
  const toast = useToast();
  const onError = (error: Error) => toastError(toast, "Failed to change the home dashboard", error);
  const setMine = client.setMyHomeDashboard.useMutation({ onError });
  const resetMine = client.resetMyHomeDashboard.useMutation({ onError });
  const setGlobal = client.setGlobalHomeDashboard.useMutation({ onError });
  return {
    pending: setMine.isPending || resetMine.isPending || setGlobal.isPending,
    set: async ({ scope, dashboardId }: { scope: Scope; dashboardId: string | null }) => {
      if (scope === "global") {
        await setGlobal.mutateAsync({ dashboardId });
        toastSuccess(toast, dashboardId ? "Home dashboard set for everyone" : "Everyone's home is back to the built-in layout");
      } else if (dashboardId) {
        await setMine.mutateAsync({ dashboardId });
        toastSuccess(toast, "This is now your home dashboard");
      } else {
        await resetMine.mutateAsync({});
        toastSuccess(toast, "Your home follows the organization default again");
      }
    },
  };
}

/** Pick any viewable dashboard as the home dashboard, for you or everyone. */
const ChooseHomeDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  home: HomeDashboard | undefined;
  canSetGlobal: boolean;
}> = ({ open, onOpenChange, home, canSetGlobal }) => {
  const client = usePluginClient(DashboardsApi);
  const { data } = client.listDashboards.useQuery({}, { enabled: open });
  const { set, pending } = useSetHome();
  const [scope, setScope] = useState<Scope>("user");
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const current = scope === "user" ? home?.userDashboardId : home?.globalDashboardId;
  const choice = selected ?? current ?? null;
  const dashboards = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.dashboards ?? []).filter((d) => !term || d.title.toLowerCase().includes(term));
  }, [data, search]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Choose the home dashboard</DialogTitle>
          <DialogDescription>
            The start page shows this dashboard. Your own choice wins over the organization default.
          </DialogDescription>
        </DialogHeader>
        {canSetGlobal && (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "user", label: "Just for me", icon: User },
                { id: "global", label: "For everyone", icon: Users },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setScope(option.id);
                  setSelected(null);
                }}
                className={cn(
                  "flex items-center gap-2 rounded-md border bg-card p-2 text-sm",
                  scope === option.id ? "border-primary ring-1 ring-primary" : "border-border",
                )}
              >
                <option.icon className="h-4 w-4 text-muted-foreground" />
                {option.label}
              </button>
            ))}
          </div>
        )}
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search dashboards…" />
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {dashboards.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No dashboards to choose from.</p>
          )}
          {dashboards.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelected(d.id)}
              className={cn(
                "flex w-full items-center justify-between rounded-md border bg-card px-3 py-2 text-left text-sm",
                choice === d.id ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50",
              )}
            >
              <span className="truncate font-medium">{d.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {d.panelCount} {d.panelCount === 1 ? "panel" : "panels"}
              </span>
            </button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!choice || choice === current || pending}
            onClick={() => {
              if (!choice) return;
              void set({ scope, dashboardId: choice }).then(() => onOpenChange(false));
            }}
          >
            Use as home
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * The home actions of a dashboard: make it your home or everyone's, pick
 * another one, or go back to the default. `dashboardId` is the dashboard on
 * screen (null for the built-in home layout).
 */
export const HomeMenu: React.FC<{ dashboardId: string | null }> = ({ dashboardId }) => {
  const client = usePluginClient(DashboardsApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canSetGlobal } = accessApi.useProcedureAccess(
    DashboardsApi.contract.setGlobalHomeDashboard,
  );
  const { data: home } = client.getHomeDashboard.useQuery({});
  const { set } = useSetHome();
  const [open, setOpen] = useState(false);
  const [chooseOpen, setChooseOpen] = useState(false);

  const run = (scope: Scope, id: string | null) => {
    setOpen(false);
    void set({ scope, dashboardId: id });
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1.5">
            <Home className="h-4 w-4" />
            Home
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-1">
          <MenuCloseContext.Provider value={{ onClose: () => setOpen(false) }}>
            {dashboardId && home?.userDashboardId !== dashboardId && (
              <DropdownMenuItem icon={<User className="h-4 w-4" />} onClick={() => run("user", dashboardId)}>
                Use as my home
              </DropdownMenuItem>
            )}
            {dashboardId && canSetGlobal && home?.globalDashboardId !== dashboardId && (
              <DropdownMenuItem icon={<Users className="h-4 w-4" />} onClick={() => run("global", dashboardId)}>
                Use as home for everyone
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              icon={<ListChecks className="h-4 w-4" />}
              onClick={() => {
                setOpen(false);
                setChooseOpen(true);
              }}
            >
              Choose home dashboard…
            </DropdownMenuItem>
            {(home?.userDashboardId || (canSetGlobal && home?.globalDashboardId)) && <DropdownMenuSeparator />}
            {home?.userDashboardId && (
              <DropdownMenuItem icon={<RotateCcw className="h-4 w-4" />} onClick={() => run("user", null)}>
                Reset my home
              </DropdownMenuItem>
            )}
            {canSetGlobal && home?.globalDashboardId && (
              <DropdownMenuItem icon={<RotateCcw className="h-4 w-4" />} onClick={() => run("global", null)}>
                Reset everyone to the built-in home
              </DropdownMenuItem>
            )}
          </MenuCloseContext.Provider>
        </PopoverContent>
      </Popover>
      <ChooseHomeDialog
        open={chooseOpen}
        onOpenChange={setChooseOpen}
        home={home}
        canSetGlobal={canSetGlobal}
      />
    </>
  );
};
