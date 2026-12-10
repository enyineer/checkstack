import { ORPCError } from "@orpc/server";

/**
 * The error a handler throws when the thing the caller asked for does not
 * exist. One helper instead of a hand-written `new ORPCError("NOT_FOUND", ...)`
 * per site, so the status and the wording stay the same everywhere.
 *
 * The message is `<what> not found`, or `<what> <id> not found` when an `id`
 * is given. Pass `message` for a sentence that cannot be built from those
 * (it replaces the generated one).
 *
 * @example
 * throw notFound("Incident");
 * throw notFound("Role", { id });          // "Role 42 not found"
 */
export function notFound(
  what: string,
  options: { id?: string; message?: string } = {},
): ORPCError<"NOT_FOUND", undefined> {
  const message =
    options.message ??
    (options.id === undefined
      ? `${what} not found`
      : `${what} ${options.id} not found`);
  return new ORPCError("NOT_FOUND", { message });
}

/**
 * Return `value` when the lookup found something, else throw
 * {@link notFound}. Narrows `T | undefined | null` to `T`, so a lookup and its
 * existence check are one expression.
 *
 * @example
 * const incident = orThrow(await service.get(input.id), "Incident");
 */
export function orThrow<T>(
  value: T | undefined | null,
  what: string,
  options: { id?: string; message?: string } = {},
): T {
  if (value === undefined || value === null) {
    throw notFound(what, options);
  }
  return value;
}
