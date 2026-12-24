import React from "react";
import { Link, useNavigate } from "react-router";
import { Lock, Plus } from "lucide-react";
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
  ActionIcon,
  type ListColumns,
  QueryErrorState,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute, doneText } from "@checkstack/common";
import {
  AuthApi,
  authRoutes,
  type CapabilityCatalog,
  type RoleDto,
} from "@checkstack/auth-common";
import { useCapabilityCatalog } from "../hooks/useCapabilityCatalog";
import { duplicateRolePath } from "./role-editor-routes";
import { plural } from "../lib/capability-registry";

export interface RolesTabProps {
  roles: RoleDto[];
  userRoleIds: string[];
  canReadRoles: boolean;
}

/**
 * Settings > Teams and access > Roles. Three kinds of role are shown apart:
 * the built-in presets (read-only, duplicate to customize), custom roles (the
 * capability editor) and the Anonymous role, which is the guests' access and
 * has its own section.
 */
export const RolesTab: React.FC<RolesTabProps> = ({
  roles,
  userRoleIds,
  canReadRoles,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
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
    toast: { ok: doneText({ thing: "Role", done: "deleted" }), fail: "Could not delete the role" },
  });
  const confirm = useConfirm();
  const requestDeleteRole = async (id: string) => {
    const confirmed = await confirm.confirmDelete({
      type: "role",
      name: roles.find((role) => role.id === id)?.name ?? "this role",
      loses: "People who hold it lose the access it gives.",
    });
    if (confirmed) deleteRole.mutate({ id });
  };
  const navigate = useNavigate();

  const presets = roles.filter((role) => role.kind === "preset");
  const customRoles = roles.filter((role) => role.kind === "custom");
  const anonymous = roles.find((role) => role.kind === "anonymous");

  // The role editor is a page of its own (create, duplicate, edit).
  const openCreate = () => void navigate(resolveRoute(authRoutes.routes.roleCreate));
  const openDuplicate = (role: RoleDto) =>
    void navigate(duplicateRolePath({ roleId: role.id }));

  /** Why a write is off: the caller may not, or the role editor cannot open yet. */
  const writeBlocker = ({
    allowed,
    denied,
  }: {
    allowed: boolean;
    denied: string;
  }): string | undefined => {
    if (!allowed) return denied;
    if (catalog === undefined) return "The capability catalog is still loading";
    return undefined;
  };
  const deleteBlocker = (role: RoleDto): string | undefined => {
    if (!deleteRole.allowed) return "You are not allowed to delete roles";
    if (role.isSystem === true) return "Built-in roles cannot be deleted";
    if (userRoleIds.includes(role.id)) return "You cannot delete your own role";
    return undefined;
  };
  const editHref = (role: RoleDto) =>
    resolveRoute(authRoutes.routes.roleEdit, { roleId: role.id });
  const columns: ListColumns<RoleDto> = {
    name: {
      id: "role",
      text: (role) => role.name,
      description: (role) => role.description,
      searchValue: (role) => role.description,
      badge: (role) =>
        userRoleIds.includes(role.id) ? (
          <Badge variant="outline">Your role</Badge>
        ) : undefined,
    },
    facts: [
      {
        id: "base",
        header: "Based on",
        priority: "medium",
        card: true,
        width: "8rem",
        sortValue: (role) => role.basePreset,
        cell: (role) => (
          <span className="capitalize">
            {role.basePreset === "none" ? "None" : role.basePreset}
          </span>
        ),
      },
      {
        id: "capabilities",
        header: "Capabilities",
        priority: "high",
        card: true,
        width: "11rem",
        numeric: true,
        sortValue: (role) => role.capabilities.effective.length,
        cell: (role) => (
          <span className="tabular-nums text-foreground">
            {role.capabilities.effective.length}
            {role.extraRules.length > 0 && (
              <span className="ml-1 text-xs text-muted-foreground">
                + {plural({ count: role.extraRules.length, word: "extra rule" })}
              </span>
            )}
          </span>
        ),
      },
    ],
    actions: (role) => ({
      primary: {
        kind: "edit",
        to: editHref(role),
        disabledReason: writeBlocker({
          allowed: canUpdate.allowed,
          denied: "You are not allowed to edit roles",
        }),
      },
      more: [
        {
          kind: "duplicate",
          onClick: () => openDuplicate(role),
          disabledReason: writeBlocker({
            allowed: canCreate.allowed,
            denied: "You are not allowed to create roles",
          }),
        },
        {
          kind: "delete",
          onClick: () => void requestDeleteRole(role.id),
          disabledReason: deleteBlocker(role),
        },
      ],
    }),
  };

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
                    onClick={() => openDuplicate(role)}
                  >
                    <ActionIcon kind="duplicate" className="mr-2 h-3.5 w-3.5" />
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
                onClick={openCreate}
              >
                <Plus className="mr-2 h-4 w-4" />
                New role
              </Button>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          <DataTable
            noun={{ singular: "role", plural: "roles" }}
            data={customRoles}
            columns={columns}
            getRowId={(role) => role.id}
            defaultSort={{ columnId: "role", direction: "asc" }}
            emptyState={
              <p className="text-muted-foreground">
                No custom roles yet. Create one that starts from a preset, for
                example an on-call responder.
              </p>
            }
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
