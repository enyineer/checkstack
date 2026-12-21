/**
 * The address visitors type for a status page: the instance origin plus the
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
