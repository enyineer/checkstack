import React, { useState } from "react";
import { Link } from "react-router";
import { Copy, Edit, Lock, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  useConfirm,
  DataTable,
  RowAction,
  RowActions,
  type DataTableColumn,
  QueryErrorState,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  AuthApi,
  authRoutes,
  type CapabilityCatalog,
  type RoleDto,
} from "@checkstack/auth-common";
import type { AccessRuleEntry } from "../api";
import { useAccessRules } from "../hooks/useAccessRules";
import { useCapabilityCatalog } from "../hooks/useCapabilityCatalog";
import { RoleDialog, type RoleDialogMode } from "./RoleDialog";
import { plural } from "../lib/capability-registry";

export interface RolesTabProps {
  roles: RoleDto[];
  accessRulesList: AccessRuleEntry[];
  userRoleIds: string[];
  canReadRoles: boolean;
}

/**
 * Settings > Teams and access > Roles. Three kinds of role are shown apart:
 * the built-in presets (read-only, duplicate to customise), custom roles (the
 * capability editor) and the Anonymous role, which is the guests' access and
 * has its own section.
 */
export const RolesTab: React.FC<RolesTabProps> = ({
  roles,
  accessRulesList,
  userRoleIds,
  canReadRoles,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const { accessRules, loading: rulesLoading } = useAccessRules();
  const catalogRead = useCapabilityCatalog({ enabled: canReadRoles });
  // Without the catalog the role editors stay disabled; a failure is shown
  // above the roles.
  const catalog = readyData(catalogRead);

  // One verdict per write, derived from the procedure the control calls.
  const canCreate = accessApi.useProcedureAccess(
    AuthApi.contract.createCustomRole,
  );
  const canUpdate = accessApi.useProcedureAccess(
    AuthApi.contract.updateCustomRole,
  );
  const deleteRole = authClient.deleteRole.useGatedMutation({
    toast: { ok: "Role deleted", fail: "Failed to delete role" },
  });
  const confirm = useConfirm();
  const requestDeleteRole = async (id: string) => {
    const confirmed = await confirm({
      title: "Delete role",
      description:
        "Are you sure you want to delete this role? People who hold it lose the access it gives. This cannot be undone.",
    });
    if (confirmed) deleteRole.mutate({ id });
  };
  const [dialog, setDialog] = useState<{
    open: boolean;
    role?: RoleDto;
    mode: RoleDialogMode;
  }>({ open: false, mode: "create" });

  const presets = roles.filter((role) => role.kind === "preset");
  const customRoles = roles.filter((role) => role.kind === "custom");
  const anonymous = roles.find((role) => role.kind === "anonymous");

  const open = (mode: RoleDialogMode, role?: RoleDto) =>
    setDialog({ open: true, mode, role });

  const columns: DataTableColumn<RoleDto>[] = [
    {
      id: "role",
      header: "Role",
      sortValue: (role) => role.name,
      searchValue: (role) => `${role.name} ${role.description ?? ""}`,
      cell: (role) => (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
            {role.name}
            {userRoleIds.includes(role.id) && (
              <Badge variant="outline">Your role</Badge>
            )}
          </div>
          {role.description && (
            <span className="text-xs text-muted-foreground">
              {role.description}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "base",
      header: "Starts from",
      sortValue: (role) => role.basePreset,
      cell: (role) => (
        <span className="text-sm capitalize text-foreground">
          {role.basePreset === "none" ? "Nothing" : role.basePreset}
        </span>
      ),
    },
    {
      id: "capabilities",
      header: "Capabilities",
      headClassName: "text-right",
      cellClassName: "text-right",
      sortValue: (role) => role.capabilities.effective.length,
      cell: (role) => (
        <span className="text-sm tabular-nums text-foreground">
          {role.capabilities.effective.length}
          {role.extraRules.length > 0 && (
            <span className="ml-1 text-xs text-muted-foreground">
              + {plural({ count: role.extraRules.length, word: "extra rule" })}
            </span>
          )}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (role) => (
        <RowActions>
          <RowAction
            icon={Edit}
            label={`Edit ${role.name}`}
            disabled={!canUpdate.allowed || catalog === undefined}
            onClick={() => open("edit", role)}
          />
          <RowAction
            icon={Copy}
            label={`Duplicate ${role.name}`}
            disabled={!canCreate.allowed || catalog === undefined}
            onClick={() => open("clone", role)}
          />
          <RowAction
            icon={Trash2}
            label={`Delete ${role.name}`}
            tone="destructive"
            disabled={
              !deleteRole.allowed ||
              role.isSystem === true ||
              userRoleIds.includes(role.id)
            }
            onClick={() => void requestDeleteRole(role.id)}
          />
        </RowActions>
      ),
    },
  ];

  if (!canReadRoles) {
    return (
      <p className="text-muted-foreground">
        You don't have access to view roles.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {catalogRead.state === "error" && (
        <QueryErrorState
          error={catalogRead.error}
          onRetry={() => void catalogRead.refetch()}
          resource="the capability catalog"
        />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Built-in roles</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">
            Presets cannot be changed. Duplicate one as a custom role to adjust
            it. New people get Viewer.
          </p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {presets.map((role) => (
              <li
                key={role.id}
                className="flex flex-col gap-2 rounded-lg border border-border bg-card p-[var(--d-pad)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                      {role.name}
                      <Badge variant="outline">
                        <Lock className="mr-1 h-3 w-3" aria-hidden />
                        Built-in
                      </Badge>
                      {userRoleIds.includes(role.id) && (
                        <Badge variant="outline">Your role</Badge>
                      )}
                    </div>
                    {role.description && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {role.description}
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {presetSummary({ role, catalog })}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!canCreate.allowed || catalog === undefined}
                    onClick={() => open("clone", role)}
                  >
                    <Copy className="mr-2 h-3.5 w-3.5" />
                    Duplicate as custom
                    <span className="sr-only"> {role.name}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardHeaderRow>
            <CardTitle>Custom roles</CardTitle>
            {canCreate.allowed && (
              <Button
                size="sm"
                disabled={catalog === undefined}
                onClick={() => open("create")}
              >
                <Plus className="mr-2 h-4 w-4" />
                New role
              </Button>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          <DataTable
            data={customRoles}
            columns={columns}
            getRowId={(role) => role.id}
            searchPlaceholder="Search roles..."
            defaultSort={{ columnId: "role", direction: "asc" }}
            getRowProps={() => ({
              className: "hover:bg-surface-inset transition-colors",
            })}
            emptyState={
              <p className="text-muted-foreground">
                No custom roles yet. Create one that starts from a preset, for
                example an on-call responder.
              </p>
            }
            noResultsState={
              <p className="text-muted-foreground">
                No roles match your search.
              </p>
            }
            renderMobileCard={(role) => (
              <div className="rounded-lg border border-border bg-card p-[var(--d-pad)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {role.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {plural({
                        count: role.capabilities.effective.length,
                        word: "capability",
                        pluralWord: "capabilities",
                      })}
                    </p>
                  </div>
                  <RowActions>
                    <RowAction
                      icon={Edit}
                      label={`Edit ${role.name}`}
                      disabled={!canUpdate.allowed || catalog === undefined}
                      onClick={() => open("edit", role)}
                    />
                    <RowAction
                      icon={Trash2}
                      label={`Delete ${role.name}`}
                      tone="destructive"
                      disabled={
                        !deleteRole.allowed || userRoleIds.includes(role.id)
                      }
                      onClick={() => void requestDeleteRole(role.id)}
                    />
                  </RowActions>
                </div>
              </div>
            )}
          />
        </CardContent>
      </Card>

      {anonymous && (
        <Card>
          <CardHeader>
            <CardTitle>Guests</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-prose text-sm text-muted-foreground">
                Guests are people who are not signed in. Right now they can use{" "}
                <span className="font-medium text-foreground">
                  {plural({
                    count: anonymous.capabilities.effective.length,
                    word: "capability",
                    pluralWord: "capabilities",
                  })}
                </span>
                . Choose what they see in Guest access.
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link
                  to={resolveRoute(authRoutes.routes.accessSection, {
                    section: "guests",
                  })}
                >
                  Manage guest access
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {catalog && (
        <RoleDialog
          open={dialog.open}
          onOpenChange={(next) => setDialog((d) => ({ ...d, open: next }))}
          role={dialog.role}
          mode={dialog.mode}
          catalog={catalog}
          accessRulesList={accessRulesList}
          heldRules={rulesLoading ? undefined : accessRules}
          isUserRole={
            dialog.mode === "edit" && dialog.role
              ? userRoleIds.includes(dialog.role.id)
              : false
          }
        />
      )}
    </div>
  );
};

function presetSummary({
  role,
  catalog,
}: {
  role: RoleDto;
  catalog: CapabilityCatalog | undefined;
}): string {
  if (role.id === "admin") return "Everything";
  const count =
    role.capabilities.effective.length > 0
      ? role.capabilities.effective.length
      : (catalog?.presets.find((preset) => preset.id === role.id)
          ?.capabilityIds.length ?? 0);
  return plural({ count, word: "capability", pluralWord: "capabilities" });
}
