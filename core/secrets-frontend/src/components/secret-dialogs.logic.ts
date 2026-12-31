import { requiredMessage } from "@checkstack/common";
import { SECRET_NAME_REGEX } from "@checkstack/secrets-common";
import { parseRotateEveryDays } from "./secrets.logic";

export interface AddSecretErrors {
  name?: string;
  value?: string;
  rotateEveryDays?: string;
}

/**
 * The inline errors of the "New secret" dialog. The name follows the same
 * `SECRET_NAME_REGEX` that `${{ secrets.NAME }}` references resolve with, so a
 * name the dialog accepts is always referenceable.
 */
export function deriveAddSecretErrors({
  name,
  value,
  rotateText,
}: {
  name: string;
  value: string;
  rotateText: string;
}): AddSecretErrors {
  const trimmed = name.trim();
  let nameError: string | undefined;
  if (trimmed === "") nameError = requiredMessage({ field: "name" });
  else if (!SECRET_NAME_REGEX.test(trimmed)) {
    nameError =
      "Start with a letter and use only letters, digits, underscores and hyphens.";
  }
  const rotate = parseRotateEveryDays({ text: rotateText });
  return {
    name: nameError,
    value: value === "" ? requiredMessage({ field: "the secret value" }) : undefined,
    rotateEveryDays: rotate.ok ? undefined : rotate.message,
  };
}

export function hasAddSecretErrors(errors: AddSecretErrors): boolean {
  return (
    errors.name !== undefined ||
    errors.value !== undefined ||
    errors.rotateEveryDays !== undefined
  );
}
