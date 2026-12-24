import { evaluatePasswordCriteria } from "@checkstack/auth-common";

/** One rule of a new password, and how it is drawn while somebody types. */
export interface PasswordRule {
  id: string;
  label: string;
  /** `open`: not met yet. `missing`: still not met after they tried to go on. */
  state: "met" | "open" | "missing";
}

export function passwordRules({
  password,
  attempted,
}: {
  password: string;
  attempted: boolean;
}): PasswordRule[] {
  return evaluatePasswordCriteria(password).map(({ id, label, met }) => ({
    id,
    label,
    state: met ? "met" : attempted ? "missing" : "open",
  }));
}

export const PASSWORD_RULES_ERROR = "This password does not meet every rule.";
/** The form's own "Enter a ..." would name the label: "a confirm password". */
export const PASSWORD_AGAIN_ERROR = "Enter the password again.";
export const PASSWORDS_DIFFER_ERROR = "The passwords do not match.";

/**
 * What keeps a new password from being used. `confirm` is the repeated
 * password; leave it out where nobody repeats it.
 */
export function newPasswordProblem({
  password,
  confirm,
}: {
  password: string;
  confirm?: string;
}): { field: "password" | "confirm"; message: string } | undefined {
  if (evaluatePasswordCriteria(password).some((rule) => !rule.met)) {
    return { field: "password", message: PASSWORD_RULES_ERROR };
  }
  if (confirm !== undefined && confirm !== password) {
    return { field: "confirm", message: PASSWORDS_DIFFER_ERROR };
  }
  return undefined;
}

/**
 * Whether to say that the repeated password differs. Not while somebody is
 * still typing the beginning of the same password.
 */
export function showsPasswordsDiffer({
  password,
  confirm,
  attempted,
}: {
  password: string;
  confirm: string;
  attempted: boolean;
}): boolean {
  if (confirm === "" || confirm === password) return false;
  return attempted || !password.startsWith(confirm);
}
