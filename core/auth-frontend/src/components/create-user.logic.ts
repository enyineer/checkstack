import { requiredMessage } from "@checkstack/common";
import { z } from "zod";

export interface CreateUserErrors {
  name?: string;
  email?: string;
}

/**
 * The inline errors of the "New user" dialog: a name and a well-formed email.
 * The password has its own check (`useNewPassword`).
 */
export function deriveCreateUserErrors({
  name,
  email,
}: {
  name: string;
  email: string;
}): CreateUserErrors {
  const trimmedEmail = email.trim();
  let emailError: string | undefined;
  if (trimmedEmail === "") emailError = requiredMessage({ field: "email address" });
  else if (!z.email().safeParse(trimmedEmail).success) {
    emailError = "Enter a valid email address, e.g. jane@example.com.";
  }
  return {
    name: name.trim() === "" ? requiredMessage({ field: "name" }) : undefined,
    email: emailError,
  };
}

export function hasCreateUserErrors(errors: CreateUserErrors): boolean {
  return errors.name !== undefined || errors.email !== undefined;
}
