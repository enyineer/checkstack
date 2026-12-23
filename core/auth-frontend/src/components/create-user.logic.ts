import { requiredMessage } from "@checkstack/common";
import { z } from "zod";
import { passwordSchema } from "@checkstack/auth-common";

export interface CreateUserErrors {
  name?: string;
  email?: string;
  /** Every password rule the current value breaks (empty when it is fine). */
  password: string[];
}

/**
 * The inline errors of the "New user" dialog: a name, a well-formed email and a
 * password that satisfies the same `passwordSchema` the server enforces.
 */
export function deriveCreateUserErrors({
  name,
  email,
  password,
}: {
  name: string;
  email: string;
  password: string;
}): CreateUserErrors {
  const trimmedEmail = email.trim();
  let emailError: string | undefined;
  if (trimmedEmail === "") emailError = requiredMessage({ field: "email address" });
  else if (!z.email().safeParse(trimmedEmail).success) {
    emailError = "Enter a valid email address, e.g. jane@example.com.";
  }
  let passwordErrors: string[] = [];
  if (password === "") passwordErrors = [requiredMessage({ field: "password" })];
  else {
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) passwordErrors = parsed.error.issues.map((issue) => issue.message);
  }
  return {
    name: name.trim() === "" ? requiredMessage({ field: "name" }) : undefined,
    email: emailError,
    password: passwordErrors,
  };
}

export function hasCreateUserErrors(errors: CreateUserErrors): boolean {
  return (
    errors.name !== undefined ||
    errors.email !== undefined ||
    errors.password.length > 0
  );
}
