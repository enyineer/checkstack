import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
  Input,
  Label,
  Checkbox,
  FormError,
  FormRow,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import type { RoleDto } from "@checkstack/auth-common";
import { sortRolesForAssignment } from "./access/role-order.logic";
import { initialNewUserRoleIds } from "./access/new-user-roles.logic";
import {
  deriveCreateUserErrors,
  hasCreateUserErrors,
} from "./create-user.logic";

interface CreateUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Assignable roles, surfaced as a multi-select inside the dialog so admins
   * can pick role(s) atomically with user creation. Viewer is preselected:
   * it is the role every new user gets.
   * Roles where `isAssignable === false` (e.g. anonymous) are filtered
   * out by the caller before being passed in.
   */
  assignableRoles: RoleDto[];
  /** Create the user; throw to keep the dialog open with the reason inline. */
  onSubmit: (data: {
    name: string;
    email: string;
    password: string;
    roleIds: string[];
  }) => Promise<void>;
}

export const CreateUserDialog: React.FC<CreateUserDialogProps> = ({
  open,
  onOpenChange,
  assignableRoles,
  onSubmit,
}) => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const defaultRoleIds = initialNewUserRoleIds({
    assignableRoleIds: assignableRoles.map((role) => role.id),
  });
  const [selectedRoleIds, setSelectedRoleIds] =
    useState<string[]>(defaultRoleIds);
  const [loading, setLoading] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();

  // Every open starts from a clean form with the default role (Viewer).
  useSeedFormOnOpen(open, () => {
    setName("");
    setEmail("");
    setPassword("");
    setSelectedRoleIds(defaultRoleIds);
    setSubmitAttempted(false);
    setSaveError(undefined);
  });

  const errors = deriveCreateUserErrors({ name, email, password });
  // Name and email complain after the first submit; the password rules show
  // as soon as you type one, so you can fix it before submitting.
  const nameError = submitAttempted ? errors.name : undefined;
  const emailError = submitAttempted ? errors.email : undefined;
  const passwordErrors =
    submitAttempted || password !== "" ? errors.password : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setSaveError(undefined);
    if (hasCreateUserErrors(errors)) return;

    setLoading(true);
    try {
      await onSubmit({
        name: name.trim(),
        email: email.trim(),
        password,
        roleIds: selectedRoleIds,
      });
      onOpenChange(false);
    } catch (error) {
      setSaveError(extractErrorMessage(error, "Could not create the user."));
    } finally {
      setLoading(false);
    }
  };

  const handleToggleRole = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId)
        ? prev.filter((id) => id !== roleId)
        : [...prev, roleId],
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: the password rules and inline errors appear while the
          dialog is open. */}
      <DialogContent size="default" anchor="top">
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>
            Create an account that signs in with an email and password.
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-4">
            <FormRow
              label="Name"
              htmlFor="create-name"
              required
              error={nameError}
            >
              <Input
                id="create-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                autoComplete="off"
                aria-invalid={nameError ? true : undefined}
                autoFocus
              />
            </FormRow>
            <FormRow
              label="Email"
              htmlFor="create-email"
              required
              error={emailError}
            >
              <Input
                id="create-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jane@example.com"
                autoComplete="off"
                aria-invalid={emailError ? true : undefined}
              />
            </FormRow>
            <FormRow
              label="Password"
              htmlFor="create-password"
              required
              hint="At least 8 characters with an uppercase letter, a lowercase letter and a number."
            >
              <Input
                id="create-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                aria-invalid={passwordErrors.length > 0 ? true : undefined}
                aria-describedby={
                  passwordErrors.length > 0
                    ? "create-password-errors"
                    : undefined
                }
              />
              {passwordErrors.length > 0 && (
                <ul
                  id="create-password-errors"
                  role="alert"
                  className="list-disc space-y-1 pl-5 text-sm text-destructive"
                >
                  {passwordErrors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              )}
            </FormRow>
            {assignableRoles.length > 0 && (
              <fieldset className="grid gap-2">
                <legend className="mb-2 text-sm font-medium leading-none">
                  Roles
                </legend>
                <div className="flex flex-col gap-2 max-h-40 overflow-y-auto">
                  {sortRolesForAssignment({ roles: assignableRoles }).map((role) => (
                    <div
                      key={role.id}
                      className="flex items-center space-x-2"
                    >
                      <Checkbox
                        id={`create-role-${role.id}`}
                        checked={selectedRoleIds.includes(role.id)}
                        onCheckedChange={() => handleToggleRole(role.id)}
                      />
                      <Label
                        htmlFor={`create-role-${role.id}`}
                        className="font-normal"
                      >
                        {role.name}
                      </Label>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  New users get Viewer: they can see everything but change
                  nothing. Choose more or other roles to give them more. With
                  no role ticked they only see what guests see, plus what their
                  teams give them.
                </p>
              </fieldset>
            )}
            <FormError>{saveError}</FormError>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Adding..." : "Add user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
