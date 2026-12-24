import React, { useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  Label,
  useConfirm,
} from "@checkstack/ui";
import { userFacingErrorText } from "@checkstack/common";
import type { RoleDto } from "@checkstack/auth-common";
import { sortRolesForAssignment } from "./access/role-order.logic";
import { addsAdministrator, nextRoleIds } from "./roles-cell.logic";

type AssignableRole = Pick<RoleDto, "id" | "name" | "description"> & {
  kind?: RoleDto["kind"];
};

export interface RolesCellProps {
  /** Whose roles these are: "Alex Doe", "Deploy pipeline". */
  name: string;
  roleIds: readonly string[];
  /** The roles this kind of account can be given. */
  roles: readonly AssignableRole[];
  /** Said instead of badges when there is no role. */
  emptyText: string;
  /** Whether the caller may change these roles. */
  editable: boolean;
  /** Stores the complete new list. Throw to keep the dialog open with the reason. */
  onSave: (roleIds: string[]) => Promise<void>;
}

/**
 * The roles of a person or an application: badges plus "Edit roles". Nothing
 * is sent before "Save changes", and becoming an administrator is asked about.
 */
export const RolesCell: React.FC<RolesCellProps> = ({
  name,
  roleIds,
  roles,
  emptyText,
  editable,
  onSave,
}) => {
  const [open, setOpen] = useState(false);
  const offered = sortRolesForAssignment({ roles });
  const assigned = offered.filter((role) => roleIds.includes(role.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {assigned.length === 0 && (
        <span className="text-xs text-muted-foreground">{emptyText}</span>
      )}
      {assigned.map((role) => (
        <Badge key={role.id} variant="secondary">
          {role.name}
        </Badge>
      ))}
      {editable && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Edit roles of ${name}`}
          onClick={() => setOpen(true)}
        >
          <ActionIcon kind="edit" className="h-3.5 w-3.5" />
          Edit roles
        </Button>
      )}
      {open && (
        <EditRolesDialog
          name={name}
          roleIds={roleIds}
          offered={offered}
          onSave={onSave}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
};

/** Mounted per opening, so every opening starts from what is stored. */
const EditRolesDialog: React.FC<{
  name: string;
  roleIds: readonly string[];
  offered: readonly AssignableRole[];
  onSave: (roleIds: string[]) => Promise<void>;
  onClose: () => void;
}> = ({ name, roleIds, offered, onSave, onClose }) => {
  const confirm = useConfirm();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(roleIds));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const next = nextRoleIds({
    current: roleIds,
    offered: offered.map((role) => role.id),
    ticked,
  });
  const changed =
    next.length !== roleIds.length || next.some((id) => !roleIds.includes(id));

  const save = async () => {
    setError(undefined);
    if (addsAdministrator({ current: roleIds, next })) {
      const confirmed = await confirm.confirmAction({
        action: "makeAdministrator",
        name,
        effect: "Administrators can change everything, including your access.",
      });
      if (!confirmed) return;
    }
    setSaving(true);
    try {
      await onSave(next);
      onClose();
    } catch (error_) {
      setError(userFacingErrorText({ error: error_, fallback: "Could not save the roles." }));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Roles of {name}</DialogTitle>
          <DialogDescription>
            Roles add up: each one allows a little more.
          </DialogDescription>
        </DialogHeader>
        <ul className="-m-1 flex max-h-[50dvh] flex-col gap-3 overflow-y-auto p-1">
          {offered.map((role) => (
            <li key={role.id} className="flex items-start gap-2.5">
              <Checkbox
                id={`edit-role-${role.id}`}
                className="mt-0.5"
                checked={ticked.has(role.id)}
                disabled={saving}
                aria-describedby={
                  role.description ? `edit-role-${role.id}-text` : undefined
                }
                onCheckedChange={(on) =>
                  setTicked((current) => {
                    const copy = new Set(current);
                    if (on) copy.add(role.id);
                    else copy.delete(role.id);
                    return copy;
                  })
                }
              />
              <div className="min-w-0">
                <Label htmlFor={`edit-role-${role.id}`}>{role.name}</Label>
                {role.description && (
                  <p
                    id={`edit-role-${role.id}-text`}
                    className="mt-0.5 text-xs text-muted-foreground"
                  >
                    {role.description}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
        <FormError>{error}</FormError>
        <DialogFooter>
          <DialogCancel onClick={onClose} disabled={saving}>
            Cancel
          </DialogCancel>
          <Button onClick={() => void save()} disabled={saving || !changed}>
            {saving ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
