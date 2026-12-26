import React, { useCallback, useState } from "react";
import { Circle, CircleCheck, CircleX, Lock } from "lucide-react";
import { FormRow, cn } from "@checkstack/ui";
import { PasswordField } from "./PasswordField";
import {
  PASSWORD_AGAIN_ERROR,
  PASSWORDS_DIFFER_ERROR,
  PASSWORD_RULES_ERROR,
  newPasswordProblem,
  passwordRules,
  showsPasswordsDiffer,
  type PasswordRule,
} from "./new-password.logic";

export interface NewPassword {
  /** DOM id of the password input (its label, its rules and the focus use it). */
  id: string;
  /** DOM id of the repeated password; undefined where nobody repeats it. */
  confirmId: string | undefined;
  password: string;
  confirm: string;
  attempted: boolean;
  setPassword: (value: string) => void;
  setConfirm: (value: string) => void;
  /**
   * Call it on submit. `true` when the password can be used; otherwise the
   * reason appears and the field that needs work gets the focus.
   */
  check: () => boolean;
  /**
   * For `onSubmitCapture` of the form: marks the missing rules on every
   * attempt, also when another field stops it and `check` never runs.
   */
  attempt: () => void;
  reset: () => void;
}

/** The state behind `NewPasswordFields`. */
export function useNewPassword({
  id = "password",
  confirmId,
}: {
  id?: string;
  confirmId?: string;
} = {}): NewPassword {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [attempted, setAttempted] = useState(false);
  const reset = useCallback(() => {
    setPassword("");
    setConfirm("");
    setAttempted(false);
  }, []);
  return {
    id,
    confirmId,
    password,
    confirm,
    attempted,
    setPassword,
    setConfirm,
    attempt: () => setAttempted(true),
    check: () => {
      setAttempted(true);
      const problem = newPasswordProblem({
        password,
        ...(confirmId === undefined ? {} : { confirm }),
      });
      if (!problem) return true;
      const field = problem.field === "confirm" ? (confirmId ?? id) : id;
      document.querySelector<HTMLElement>(`#${CSS.escape(field)}`)?.focus();
      return false;
    },
    reset,
  };
}

const RULE_LOOK: Record<
  PasswordRule["state"],
  { icon: typeof Circle; className: string; spoken: string }
> = {
  met: { icon: CircleCheck, className: "text-success", spoken: "done" },
  open: { icon: Circle, className: "text-muted-foreground", spoken: "missing" },
  missing: { icon: CircleX, className: "text-destructive", spoken: "missing" },
};

export interface NewPasswordFieldsProps {
  field: NewPassword;
  label?: string;
  confirmLabel?: string;
  /** Messages of the form's own check (`useFormErrors().errorOf`). */
  errorOf: (id: string) => string | undefined;
  /** Mark the label with a star, in a form that also has optional fields. */
  showRequired?: boolean;
  autoFocus?: boolean;
}

/**
 * Where somebody chooses a new password: the field, its rules as a list that
 * ticks while they type and, with a `confirmId`, the repeated password. The one
 * place that shows the password rules, so setup, sign-up, reset and change
 * explain them the same way.
 *
 * ```tsx
 * const password = useNewPassword({ confirmId: "confirmPassword" });
 * // in `save`: if (!password.check()) return;
 * <form onSubmitCapture={password.attempt} {...formErrors.formProps({ onSubmit: save })}>
 *   <NewPasswordFields field={password} errorOf={formErrors.errorOf} />
 * </form>
 * ```
 */
export const NewPasswordFields: React.FC<NewPasswordFieldsProps> = ({
  field,
  label = "Password",
  confirmLabel = "Confirm password",
  errorOf,
  showRequired = false,
  autoFocus = false,
}) => {
  const { id, confirmId, password, confirm, attempted } = field;
  const rules = passwordRules({ password, attempted });
  const rulesId = `${id}-rules`;
  const errorId = `${id}-error`;
  const error =
    errorOf(id) ??
    (attempted && rules.some((rule) => rule.state !== "met")
      ? PASSWORD_RULES_ERROR
      : undefined);
  const confirmError =
    confirmId === undefined
      ? undefined
      : errorOf(confirmId) === undefined
        ? showsPasswordsDiffer({ password, confirm, attempted })
          ? PASSWORDS_DIFFER_ERROR
          : undefined
        : PASSWORD_AGAIN_ERROR;
  return (
    <>
      <FormRow
        label={label}
        htmlFor={id}
        required={showRequired}
        error={error}
        errorId={errorId}
      >
        <PasswordField
          leadingIcon={<Lock />}
          id={id}
          autoComplete="new-password"
          value={password}
          onChange={(event) => field.setPassword(event.target.value)}
          required
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${rulesId} ${errorId}` : rulesId}
        />
        <ul id={rulesId} className="space-y-1 pt-2">
          {rules.map((rule) => {
            const { icon: Icon, className, spoken } = RULE_LOOK[rule.state];
            return (
              <li
                key={rule.id}
                data-rule={rule.state}
                className={cn("flex items-center gap-2 text-sm", className)}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span>
                  {rule.label}
                  <span className="sr-only">, {spoken}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </FormRow>
      {confirmId !== undefined && (
        <FormRow
          label={confirmLabel}
          htmlFor={confirmId}
          required={showRequired}
          error={confirmError}
          errorId={`${confirmId}-error`}
        >
          <PasswordField
            leadingIcon={<Lock />}
            id={confirmId}
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => field.setConfirm(event.target.value)}
            required
            aria-invalid={confirmError ? true : undefined}
            aria-describedby={confirmError ? `${confirmId}-error` : undefined}
          />
        </FormRow>
      )}
    </>
  );
};
