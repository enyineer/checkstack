import { requiredMessage } from "@checkstack/common";
import { StatusPageSlugSchema } from "@checkstack/status-page-common";

/**
 * The address visitors type for a status page: the server's origin plus the
 * page's public path (the path alone is not an address anyone can open from
 * outside the app).
 */
export function statusPageAddress({
  origin,
  path,
}: {
  origin: string;
  path: string;
}): string {
  return `${origin.endsWith("/") ? origin.slice(0, -1) : origin}${path}`;
}

/** The problem with a page's address, or nothing. Shared by create and edit. */
export function slugProblem({ slug }: { slug: string }): string | undefined {
  if (slug.trim() === "") return requiredMessage({ field: "address" });
  return StatusPageSlugSchema.safeParse(slug).success
    ? undefined
    : "Use lowercase letters, numbers and dashes in the address.";
}
