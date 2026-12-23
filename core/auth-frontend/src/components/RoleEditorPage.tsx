import React, { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { X } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  Button,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormError,
  Input,
  Label,
  LoadingSpinner,
  QueryErrorState,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  DefinitionName,
  Panel,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  authAccess,
  AuthApi,
  authRoutes,
  holdsCapability,
  type CapabilityCatalog,
  type RoleDto,
} from "@checkstack/auth-common";
import { authApiRef, type AccessRuleEntry } from "../api";
import { useAccessRules } from "../hooks/useAccessRules";
import { useCapabilityCatalog } from "../hooks/useCapabilityCatalog";
import { catalogToRegistry, plural } from "../lib/capability-registry";
import {
  DUPLICATE_ROLE_PARAM,
  duplicateRolePath,
  rolesListPath,
} from "./role-editor-routes";
import { CapabilityMatrix } from "./access/CapabilityMatrix";
import { RoleChangeDiffDialog } from "./access/RoleChangeDiffDialog";
import { useRoleReviewFlow } from "./access/useRoleReviewFlow";
import {
  buildCapabilityMatrix,
  setSectionSelection,
  toggleCapability,
} from "./access/capability-matrix.logic";
import {
  applyBasePreset,
  basePresetIds,
  seedRoleEditorState,
  toCapabilityDraft,
  type RoleEditorMode,
  type RoleEditorState,
} from "./access/role-draft.logic";
import {
  isRoleDraftDirty,
  resolveRoleEditorTarget,
  roleCapabilityCounts,
  roleEditorIssues,
  roleEditorSummary,
  ROLE_EDITOR_SECTIONS,
  ROLE_NAME_FIELD_ID,
  type RoleSectionId,
} from "./access/role-editor.logic";


const PRESET_OPTIONS = [
  { value: "none", label: "No starting point" },
  { value: "viewer", label: "Viewer" },
  { value: "responder", label: "Responder" },
  { value: "editor", label: "Editor" },
] as const;

/**
 * Settings > Teams and access > Roles > New role / Edit role
 * (`/settings/access/role/new`, `?from=<roleId>` to duplicate, and
 * `/settings/access/role/:roleId`). Loads the roles, the capability catalog
 * and the access rules, resolves which role the URL opens, then mounts the
 * editor once everything is ready (never an empty form for a failed read).
 */
export const RoleEditorPage: React.FC = () => {
  const { roleId } = useParams<{ roleId?: string }>();
  const [searchParams] = useSearchParams();
  const fromRoleId = searchParams.get(DUPLICATE_ROLE_PARAM);
  const authClient = usePluginClient(AuthApi);
  const authApi = useApi(authApiRef);
  const accessApi = useApi(accessApiRef);
  const session = authApi.useSession();
  const { accessRules, loading: rulesLoading } = useAccessRules();
  const canReadUsers = accessApi.useAccess(authAccess.users.read);
  const isEdit = roleId !== undefined;

  // The editor seeds its draft once from this read: no stale cache entry may
  // race that seed after a save (gcTime 0).
  const rolesRead = authClient.getRoles.useGatedQuery({}, { gcTime: 0 });
  const catalogRead = useCapabilityCatalog();
  const accessRulesRead = authClient.getAccessRules.useGatedQuery({});
  // The admin's own roles lock editing one of them (no self-escalation).
  const usersRead = authClient.getUsers.useGatedQuery(
    {},
    { enabled: canReadUsers.allowed && isEdit },
  );

  const reads: GatedRead<unknown>[] = [
    rolesRead,
    catalogRead,
    accessRulesRead,
    ...(isEdit && canReadUsers.allowed ? [usersRead] : []),
  ];
  const failed = reads.find((read) => read.state === "error");
  const loading = reads.some((read) => read.state === "loading");

  const roles = readyData(rolesRead);
  const catalog = readyData(catalogRead);
  const accessRulesList = (readyData(accessRulesRead) ?? []) as AccessRuleEntry[];
  const users = (readyData(usersRead) ?? []) as { id: string; roles: string[] }[];
  const myRoleIds =
    users.find((user) => user.id === session.data?.user?.id)?.roles ?? [];

  const title = isEdit ? "Edit role" : fromRoleId ? "Duplicate role" : "New role";

  if (failed?.state === "error") {
    return (
      <SettingsPageLayout title={title}>
        <QueryErrorState
          error={failed.error}
          onRetry={() => void failed.refetch()}
          resource="role"
        />
      </SettingsPageLayout>
    );
  }
  if (loading || !roles || !catalog) {
    return (
      <SettingsPageLayout title={title}>
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      </SettingsPageLayout>
    );
  }

  const target = resolveRoleEditorTarget({ roleId, fromRoleId, roles });
  if (target.kind !== "ready") {
    return (
      <SettingsPageLayout title={title}>
        <RoleNotEditable target={target} />
      </SettingsPageLayout>
    );
  }

  return (
    <RoleEditor
      // A new URL (another role, or create after edit) opens a fresh draft.
      key={`${target.mode}:${target.role?.id ?? ""}`}
      mode={target.mode}
      role={target.role}
      catalog={catalog}
      accessRulesList={accessRulesList}
      heldRules={rulesLoading ? undefined : accessRules}
      isUserRole={
        target.mode === "edit" && target.role !== undefined && myRoleIds.includes(target.role.id)
      }
    />
  );
};

/** A role the URL names but this page does not edit, with where to go instead. */
function RoleNotEditable({
  target,
}: {
  target: Exclude<ReturnType<typeof resolveRoleEditorTarget>, { kind: "ready" }>;
}): React.ReactElement {
  if (target.kind === "not-found") {
    return (
      <Panel padding="lg" className="flex flex-col items-start gap-3">
        <p className="text-sm text-foreground">This role does not exist. It may have been deleted.</p>
        <Button asChild variant="secondary" size="sm">
          <Link to={rolesListPath()}>Back to roles</Link>
        </Button>
      </Panel>
    );
  }
  const guest = target.role.kind === "anonymous";
  return (
    <Panel padding="lg" className="flex flex-col items-start gap-3">
      <p className="text-sm text-foreground">
        {guest
          ? "Guests' access is set in Guest access, where you pick what people see without signing in."
          : `"${target.role.name}" is a built-in role and cannot be changed. Duplicate it as a custom role to adjust it.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {guest ? (
          <Button asChild size="sm">
            <Link to={resolveRoute(authRoutes.routes.accessSection, { section: "guests" })}>
              Open guest access
            </Link>
          </Button>
        ) : (
          <Button asChild size="sm">
            <Link to={duplicateRolePath({ roleId: target.role.id })}>
              Duplicate as custom role
            </Link>
          </Button>
        )}
        <Button asChild variant="secondary" size="sm">
          <Link to={rolesListPath()}>Back to roles</Link>
        </Button>
      </div>
    </Panel>
  );
}

export interface RoleEditorProps {
  mode: RoleEditorMode;
  /** The role being edited, or the role a duplicate is seeded from. */
  role?: RoleDto;
  catalog: CapabilityCatalog;
  /** Every access rule, for the extra rules section. */
  accessRulesList: AccessRuleEntry[];
  /** The signed-in admin's effective rules; `undefined` while they load. */
  heldRules: readonly string[] | undefined;
  /** The admin holds this role themselves: a non-wildcard admin may not change it. */
  isUserRole: boolean;
}

/**
 * The custom role editor: what the role is called, where it starts from, the
 * capability matrix and (rarely) raw access rules. Saving never writes
 * directly: it opens the diff review (`previewRoleChange`) first, and the
 * page returns to the roles list once the reviewed change is saved.
 */
export const RoleEditor: React.FC<RoleEditorProps> = ({
  mode,
  role,
  catalog,
  accessRulesList,
  heldRules,
  isUserRole,
}) => {
  const navigate = useNavigate();
  const [initial] = useState<RoleEditorState>(() => seedRoleEditorState({ role, catalog, mode }));
  const [state, setState] = useState<RoleEditorState>(initial);
  // Editing keeps what the role already holds (never blocked by the
  // escalation guard); a new or duplicated role starts from nothing held.
  const [initialEffective] = useState<ReadonlySet<string>>(() =>
    mode === "edit" && role ? new Set(role.capabilities.effective) : new Set(),
  );
  const [search, setSearch] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const flow = useRoleReviewFlow({ catalog });

  const isWildcardAdmin = heldRules?.includes("*") ?? false;
  const lockedByOwnRole = mode === "edit" && isUserRole && !isWildcardAdmin;

  const issues = roleEditorIssues({ state });
  const dirty = isRoleDraftDirty({ state, initial });
  const editor = useEditorSections<RoleSectionId>({
    prefix: "role",
    sections: ROLE_EDITOR_SECTIONS,
    issues,
    // Extra rules are the rare escape hatch: open only when the role has some.
    initialExpanded: [
      "basics",
      "start",
      "capabilities",
      ...(initial.extraRules.length > 0 ? (["advanced"] as const) : []),
    ],
  });
  const guard = useUnsavedChangesGuard({
    dirty: dirty && !lockedByOwnRole,
    prompt: {
      title: "Discard unsaved changes?",
      description: "You have unsaved changes to this role. Leaving now discards them.",
      confirmLabel: "Discard changes",
    },
  });

  const sections = useMemo(
    () =>
      buildCapabilityMatrix({
        catalog,
        selected: state.selected,
        initialEffective,
        held: heldRules,
        readOnly: lockedByOwnRole,
        search,
      }),
    [catalog, state.selected, initialEffective, heldRules, lockedByOwnRole, search],
  );
  const registry = useMemo(() => catalogToRegistry({ catalog }), [catalog]);
  const counts = roleCapabilityCounts({ state, catalog });

  const presetBlockedReason = (presetId: RoleEditorState["basePreset"]): string | undefined => {
    if (heldRules === undefined || presetId === "none") return undefined;
    if (state.basePreset === presetId) return undefined;
    const missing = basePresetIds({ catalog, basePreset: presetId }).some(
      (capabilityId) =>
        !initialEffective.has(capabilityId) &&
        !holdsCapability({ held: heldRules, capabilityId, registry }),
    );
    return missing
      ? "You do not hold everything this preset includes, so you cannot hand it out."
      : undefined;
  };
  const basePreset = catalog.presets.find((preset) => preset.id === state.basePreset);

  const leave = () => void navigate(rolesListPath());
  const save = () => {
    if (lockedByOwnRole || !flow.allowed) return;
    if (issues.length > 0) {
      setShowErrors(true);
      editor.jumpTo(issues[0]!.anchor);
      return;
    }
    const name = state.name.trim();
    void flow.review({
      roleId: mode === "edit" ? role?.id : undefined,
      name,
      description: state.description.trim(),
      draft: toCapabilityDraft({ state, catalog }),
      title: mode === "edit" ? `Save changes to "${name}"?` : `Create "${name}"?`,
      confirmLabel: mode === "edit" ? "Save changes" : "Create role",
      onSaved: () => {
        guard.markSaved();
        leave();
      },
    });
  };
  useSaveShortcut({ onSave: save });

  const nameError = showErrors ? issues.find((issue) => issue.anchor === ROLE_NAME_FIELD_ID) : undefined;
  const availableRules = accessRulesList
    .filter((rule) => !state.extraRules.includes(rule.id))
    .toSorted((a, b) =>
      (a.description ?? "").localeCompare(b.description ?? ""),
    );

  const title =
    mode === "edit"
      ? `Edit ${role?.name ?? "role"}`
      : mode === "clone"
        ? `Duplicate ${role?.name ?? "role"}`
        : "New role";
  const subtitle =
    mode === "clone"
      ? "A custom copy you can change freely. The original stays as it is."
      : "A custom role is a named set of capabilities you give to people, teams and applications.";

  return (
    <SettingsPageLayout
      title={title}
      description={subtitle}
      loading={flow.accessLoading}
      allowed={flow.allowed}
    >
      {lockedByOwnRole && (
        <Alert variant="info" className="mb-4">
          <AlertContent>
            <AlertDescription>
              You hold this role yourself, so you cannot change it. This prevents
              you from raising your own access.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          description="How the role appears in role pickers and on people's access."
          summary={state.name.trim() || "No name yet"}
        >
          <div className="grid gap-2">
            <Label htmlFor={ROLE_NAME_FIELD_ID} required>
              Name
            </Label>
            <Input
              id={ROLE_NAME_FIELD_ID}
              value={state.name}
              disabled={lockedByOwnRole}
              aria-invalid={nameError !== undefined}
              aria-describedby={nameError ? "role-name-error" : undefined}
              onChange={(event) => setState((s) => ({ ...s, name: event.target.value }))}
              placeholder="On-call responder"
            />
            <FormError id="role-name-error" className="text-xs">
              {nameError?.message}
            </FormError>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="role-description">Description</Label>
            <Input
              id="role-description"
              value={state.description}
              disabled={lockedByOwnRole}
              onChange={(event) => setState((s) => ({ ...s, description: event.target.value }))}
              placeholder="What is this role for?"
            />
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("start")}
          description="A preset gives the role a starting set of capabilities. Switching keeps anything you added on top."
          summary={
            basePreset
              ? `${basePreset.title}, ${plural({ count: basePreset.capabilityIds.length, word: "capability", pluralWord: "capabilities" })}`
              : "No starting point, every capability ticked by hand"
          }
        >
          <div className="grid gap-2">
            <Label>Start from</Label>
            <SegmentedControl
              ariaLabel="Base preset"
              value={state.basePreset}
              options={PRESET_OPTIONS.map((option) => ({
                ...option,
                disabled: lockedByOwnRole || presetBlockedReason(option.value) !== undefined,
                title: presetBlockedReason(option.value),
              }))}
              onValueChange={(next) =>
                setState((s) => applyBasePreset({ state: s, basePreset: next, catalog }))
              }
            />
            <p className="text-sm text-muted-foreground">
              {basePreset
                ? `${basePreset.title}: ${basePreset.description} Includes ${plural({ count: basePreset.capabilityIds.length, word: "capability", pluralWord: "capabilities" })}.`
                : "No starting point: the role starts empty and you tick each capability below."}
            </p>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("capabilities")}
          description="Tick what this role may do. Anything a capability needs is included for you."
          summary={`${counts.held} held${counts.adminLevel > 0 ? `, ${counts.adminLevel} admin-level` : ""}`}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {counts.held} held
              {counts.adminLevel > 0 ? `, ${counts.adminLevel} of them admin-level` : ""}
            </p>
            <div className="grid w-full gap-1 sm:w-72">
              <Label htmlFor="role-capability-search" className="sr-only">
                Search capabilities
              </Label>
              <Input
                id="role-capability-search"
                placeholder="Search by task, e.g. acknowledge"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <CapabilityMatrix
            idPrefix="role-cap"
            sections={sections}
            onToggle={({ row, on }) =>
              setState((s) => ({
                ...s,
                selected: toggleCapability({ selected: s.selected, row, on }),
              }))
            }
            onToggleSection={({ section, on }) =>
              setState((s) => ({
                ...s,
                selected: setSectionSelection({ selected: s.selected, section, on }),
              }))
            }
          />
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("advanced")}
          description="Raw access rules for access no capability covers. They do not pull in what they depend on, so prefer a capability when one exists."
          summary={
            state.extraRules.length === 0
              ? "None"
              : plural({ count: state.extraRules.length, word: "rule" })
          }
        >
          {state.extraRules.length === 0 ? (
            <p className="text-sm text-muted-foreground">No extra rules.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {state.extraRules.map((ruleId) => (
                <li
                  key={ruleId}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <DefinitionName namespace="accessRule" id={ruleId} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={lockedByOwnRole}
                    aria-label="Remove rule"
                    onClick={() =>
                      setState((s) => ({
                        ...s,
                        extraRules: s.extraRules.filter((id) => id !== ruleId),
                      }))
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-1">
            <Label htmlFor="role-extra-rule">Add a rule</Label>
            <Select
              value=""
              disabled={lockedByOwnRole}
              onValueChange={(ruleId) =>
                setState((s) => ({ ...s, extraRules: [...s.extraRules, ruleId] }))
              }
            >
              <SelectTrigger id="role-extra-rule">
                <SelectValue placeholder="Choose a rule..." />
              </SelectTrigger>
              <SelectContent>
                {availableRules.map((rule) => (
                  <SelectItem key={rule.id} value={rule.id}>
                    <DefinitionName namespace="accessRule" id={rule.id} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </EditorSection>

        <EditorSaveBar
          mode={mode === "edit" ? "edit" : "create"}
          createLabel="Review and create"
          saveLabel="Review changes"
          summary={roleEditorSummary({ mode, state, catalog })}
          issues={issues}
          dirty={dirty}
          saving={flow.saving}
          readOnlyReason={lockedByOwnRole ? "You hold this role, so it is read-only for you." : undefined}
          onSave={save}
          onDiscard={() => {
            setState(initial);
            setShowErrors(false);
          }}
          onCancel={() =>
            void guard.confirmDiscard().then((confirmed) => {
              if (!confirmed) return;
              // Already confirmed: the navigation must not ask again.
              guard.markSaved();
              leave();
            })
          }
          onJump={editor.jumpTo}
        />
      </EditorBody>
      <RoleChangeDiffDialog {...flow.dialogProps} />
    </SettingsPageLayout>
  );
};
