import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  Input,
  Label,
  Select,
  SegmentedControl,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import { holdsCapability, type CapabilityCatalog, type RoleDto } from "@checkstack/auth-common";
import type { AccessRuleEntry } from "../api";
import { catalogToRegistry } from "../lib/capability-registry";
import { CapabilityMatrix } from "./access/CapabilityMatrix";
import { RoleChangeDiffDialog } from "./access/RoleChangeDiffDialog";
import { useRoleReviewFlow } from "./access/useRoleReviewFlow";
import {
  buildCapabilityMatrix,
  effectiveOf,
  setSectionSelection,
  toggleCapability,
} from "./access/capability-matrix.logic";
import {
  applyBasePreset,
  basePresetIds,
  seedRoleEditorState,
  toCapabilityDraft,
  validateRoleName,
  type RoleEditorMode,
  type RoleEditorState,
} from "./access/role-draft.logic";

export type RoleDialogMode = RoleEditorMode;

export interface RoleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The role being edited, or the role a duplicate is seeded from. */
  role?: RoleDto;
  mode: RoleDialogMode;
  catalog: CapabilityCatalog;
  /** Every access rule, for the Advanced section. */
  accessRulesList: AccessRuleEntry[];
  /** The signed-in admin's effective rules; `undefined` while they load. */
  heldRules: readonly string[] | undefined;
  /** The admin holds this role themselves: a non-wildcard admin may not change it. */
  isUserRole: boolean;
}

const PRESET_OPTIONS = [
  { value: "none", label: "Nothing" },
  { value: "viewer", label: "Viewer" },
  { value: "responder", label: "Responder" },
  { value: "editor", label: "Editor" },
] as const;

/**
 * The custom role editor: a name, a base preset to start from, and the
 * capability matrix. Saving never writes directly: it opens the diff review
 * (`previewRoleChange`) first.
 */
export const RoleDialog: React.FC<RoleDialogProps> = ({
  open,
  onOpenChange,
  role,
  mode,
  catalog,
  accessRulesList,
  heldRules,
  isUserRole,
}) => {
  const [state, setState] = useState<RoleEditorState>(() =>
    seedRoleEditorState({ role, catalog, mode }),
  );
  const [initialEffective, setInitialEffective] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [search, setSearch] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showNameError, setShowNameError] = useState(false);

  const flow = useRoleReviewFlow({ catalog });

  // Seed once per open so a background refetch cannot wipe edits in progress.
  useSeedFormOnOpen(open, () => {
    const seeded = seedRoleEditorState({ role, catalog, mode });
    setState(seeded);
    // Editing keeps what the role already holds (never blocked by the
    // escalation guard); a new or duplicated role starts from nothing held.
    setInitialEffective(
      mode === "edit" && role
        ? new Set(role.capabilities.effective)
        : new Set(),
    );
    setSearch("");
    setAdvancedOpen(false);
    setShowNameError(false);
  });

  const isWildcardAdmin = heldRules?.includes("*") ?? false;
  const lockedByOwnRole = mode === "edit" && isUserRole && !isWildcardAdmin;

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
  const presetBlockedReason = (presetId: string): string | undefined => {
    if (heldRules === undefined || presetId === "none") return undefined;
    if (state.basePreset === presetId) return undefined;
    const missing = basePresetIds({
      catalog,
      basePreset: presetId as RoleEditorState["basePreset"],
    }).some(
      (capabilityId) =>
        !initialEffective.has(capabilityId) &&
        !holdsCapability({ held: heldRules, capabilityId, registry }),
    );
    return missing
      ? "You do not hold everything this preset includes, so you cannot hand it out."
      : undefined;
  };

  const nameError = validateRoleName({ name: state.name });
  const effectiveIds = useMemo(
    () => effectiveOf({ selected: state.selected, catalog }),
    [state.selected, catalog],
  );
  const adminLevelCount = catalog.groups
    .flatMap((group) => group.capabilities)
    .filter((c) => c.level === "admin" && effectiveIds.has(c.id)).length;

  const handleReview = () => {
    if (nameError) {
      setShowNameError(true);
      return;
    }
    void flow.review({
      roleId: mode === "edit" ? role?.id : undefined,
      name: state.name.trim(),
      description: state.description.trim(),
      draft: toCapabilityDraft({ state, catalog }),
      title:
        mode === "edit"
          ? `Save changes to "${state.name.trim()}"?`
          : `Create "${state.name.trim()}"?`,
      confirmLabel: mode === "edit" ? "Save changes" : "Create role",
      onSaved: () => onOpenChange(false),
    });
  };

  const title =
    mode === "edit" ? "Edit role" : mode === "clone" ? "Duplicate as custom role" : "Create role";

  const availableRules = accessRulesList
    .filter((rule) => !state.extraRules.includes(rule.id))
    .toSorted((a, b) => a.id.localeCompare(b.id));

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              Start from a preset, then tick what this role may do. Anything a
              capability needs is included for you.
            </DialogDescription>
          </DialogHeader>

          {lockedByOwnRole && (
            <Alert variant="info">
              <AlertContent>
                <AlertDescription>
                  You hold this role yourself, so you cannot change it. This
                  prevents you from raising your own access.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="role-name" required>
                Name
              </Label>
              <Input
                id="role-name"
                value={state.name}
                disabled={lockedByOwnRole}
                aria-invalid={showNameError && nameError !== undefined}
                aria-describedby={
                  showNameError && nameError ? "role-name-error" : undefined
                }
                onChange={(e) =>
                  setState((s) => ({ ...s, name: e.target.value }))
                }
                placeholder="On-call responder"
              />
              <FormError id="role-name-error" className="text-xs">
                {showNameError ? nameError : undefined}
              </FormError>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="role-description">Description</Label>
              <Input
                id="role-description"
                value={state.description}
                disabled={lockedByOwnRole}
                onChange={(e) =>
                  setState((s) => ({ ...s, description: e.target.value }))
                }
                placeholder="What is this role for?"
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label>Start from</Label>
            <SegmentedControl
              ariaLabel="Base preset"
              value={state.basePreset}
              options={PRESET_OPTIONS.map((option) => ({
                ...option,
                disabled:
                  lockedByOwnRole ||
                  presetBlockedReason(option.value) !== undefined,
                title: presetBlockedReason(option.value),
              }))}
              onValueChange={(basePreset) =>
                setState((s) => applyBasePreset({ state: s, basePreset, catalog }))
              }
            />
            <p className="text-xs text-muted-foreground">
              A preset gives the role a starting set of capabilities. Changing
              it keeps anything you added on top.
            </p>
          </div>

          <div className="grid gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <Label htmlFor="role-capability-search">Capabilities</Label>
                <p className="text-xs text-muted-foreground">
                  {effectiveIds.size} held
                  {adminLevelCount > 0
                    ? `, ${adminLevelCount} of them admin-level`
                    : ""}
                </p>
              </div>
              <Input
                id="role-capability-search"
                className="w-full sm:w-64"
                placeholder="Search by task, e.g. acknowledge"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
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
                  selected: setSectionSelection({
                    selected: s.selected,
                    section,
                    on,
                  }),
                }))
              }
            />
          </div>

          <div className="rounded-[var(--d-card-r)] border border-border bg-card">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              {advancedOpen ? (
                <ChevronDown className="h-4 w-4" aria-hidden />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden />
              )}
              Advanced: extra access rules
              {state.extraRules.length > 0 && (
                <span className="text-xs font-normal text-muted-foreground">
                  ({state.extraRules.length})
                </span>
              )}
            </button>
            {advancedOpen && (
              <div className="grid gap-3 border-t border-border px-4 py-3">
                <p className="text-xs text-muted-foreground">
                  Raw access rules are kept next to the capabilities for access
                  that no capability covers. They do not pull in what they
                  depend on, so prefer a capability when one exists.
                </p>
                {state.extraRules.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No extra rules.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {state.extraRules.map((ruleId) => (
                      <li
                        key={ruleId}
                        className="flex items-center justify-between gap-2 font-mono text-xs"
                      >
                        {ruleId}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={lockedByOwnRole}
                          aria-label={`Remove rule ${ruleId}`}
                          onClick={() =>
                            setState((s) => ({
                              ...s,
                              extraRules: s.extraRules.filter(
                                (id) => id !== ruleId,
                              ),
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
                      setState((s) => ({
                        ...s,
                        extraRules: [...s.extraRules, ruleId],
                      }))
                    }
                  >
                    <SelectTrigger id="role-extra-rule">
                      <SelectValue placeholder="Choose a rule..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableRules.map((rule) => (
                        <SelectItem key={rule.id} value={rule.id}>
                          {rule.id}
                          {rule.description ? ` - ${rule.description}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleReview}
              disabled={lockedByOwnRole || !flow.allowed}
            >
              Review changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RoleChangeDiffDialog {...flow.dialogProps} />
    </>
  );
};
