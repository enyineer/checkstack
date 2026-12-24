/** What the permission to use a secret in a configuration is called on the role page. */
export const SECRET_USE_PERMISSION_NAME = "Use secrets in configuration";

/**
 * How somebody who may not use a secret gets on: the last sentence of every
 * refusal. It names the permission as the role page does, never its id.
 *
 * `orElse` is the other way, when there is one ("or to change it for you").
 */
export function secretUseHint({ orElse }: { orElse?: string } = {}): string {
  return `Ask an admin for the permission "${SECRET_USE_PERMISSION_NAME}"${orElse ? `, ${orElse}` : ""}.`;
}
