import { noLongerExistsText } from "@checkstack/common";
import { ORPCError } from "@orpc/server";

/**
 * The error a handler throws when the thing the caller asked for does not
 * exist. One helper instead of a hand-written `new ORPCError("NOT_FOUND", ...)`
 * per site, so the status and the wording stay the same everywhere.
 *
 * The message is `<what> not found`, or "This <what> no longer exists." when an
 * `id` is given. The id is never part of the sentence: it travels in the
 * error's `data`. Pass `message` for a sentence that cannot be built from those
 * (it replaces the generated one).
 *
 * @example
 * throw notFound({ what: "Incident" });
 * throw notFound({ what: "Role", id });    // "This role no longer exists.", data: { id }
 */
export function notFound({
  what,
  id,
  message: customMessage,
}: {
  what: string;
  id?: string;
  message?: string;
}): ORPCError<"NOT_FOUND", { id: string } | undefined> {
  if (id === undefined) {
    return new ORPCError("NOT_FOUND", { message: customMessage ?? `${what} not found` });
  }
  const thing = what.charAt(0).toLowerCase() + what.slice(1);
  return new ORPCError("NOT_FOUND", {
    message: customMessage ?? noLongerExistsText({ thing }),
    data: { id },
  });
}

/**
 * Return `value` when the lookup found something, else throw
 * {@link notFound}. Narrows `T | undefined | null` to `T`, so a lookup and its
 * existence check are one expression.
 *
 * @example
 * const station = orThrow({ value: await loadStation(input.id), what: "Station" });
 */
export function orThrow<T>({
  value,
  what,
  id,
  message,
}: {
  value: T | undefined | null;
  what: string;
  id?: string;
  message?: string;
}): T {
  if (value === undefined || value === null) {
    throw notFound({ what, id, message });
  }
  return value;
}

/** One field-scoped problem of a rejected config, as the form maps it. */
export interface ConfigValidationIssue {
  path: (string | number)[];
  message: string;
}

/**
 * The error a handler throws when a submitted config fails its schema. The
 * `data` payload (`{ code: "CONFIG_VALIDATION", issues }`) is what the
 * frontend's `parseServerValidationData` / `deriveServerFieldErrors` map onto
 * the form, so every issue shows next to its field. Symbol path segments are
 * dropped (they cannot cross JSON).
 *
 * @example
 * const providerConfigSchema = z.object({ url: z.string() });
 * const result = providerConfigSchema.safeParse(input.config);
 * if (!result.success) throw configValidationError({ what: "provider config", issues: result.error.issues });
 */
export function configValidationError({
  what,
  issues,
}: {
  what: string;
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): ORPCError<"BAD_REQUEST", { code: "CONFIG_VALIDATION"; issues: ConfigValidationIssue[] }> {
  const mapped = issues.map((issue) => ({
    path: issue.path.filter(
      (segment): segment is string | number =>
        typeof segment === "string" || typeof segment === "number",
    ),
    message: issue.message,
  }));
  const summary = mapped
    .map((issue) =>
      issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
    )
    .join("; ");
  return new ORPCError("BAD_REQUEST", {
    message: `Invalid ${what}: ${summary}`,
    data: { code: "CONFIG_VALIDATION", issues: mapped },
  });
}
