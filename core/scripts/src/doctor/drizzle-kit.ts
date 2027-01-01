import { z } from "zod";

const drizzleKitSchema = z.looseObject({
  generateDrizzleJson: z.custom<(schema: Record<string, unknown>) => Record<string, unknown>>(
    (value) => typeof value === "function",
  ),
});

/** Hide what was added to a built-in type from `for...in`; it stays callable. */
function hideAdditions({ prototype }: { prototype: object }): void {
  for (const key of Object.keys(prototype)) {
    Object.defineProperty(prototype, key, { enumerable: false });
  }
}

/**
 * Load `drizzle-kit/api`, seen from the package in `dir`. It adds functions to
 * every array and string of the process, and a library that walks an array with
 * `for...in` then finds one element too many (the XML reader behind SAML drops
 * nodes). So they are hidden right after loading.
 */
export async function loadDrizzleKit({ dir }: { dir: string }) {
  const kit: unknown = await import(Bun.resolveSync("drizzle-kit/api", dir));
  hideAdditions({ prototype: Array.prototype });
  hideAdditions({ prototype: String.prototype });
  return drizzleKitSchema.parse(kit);
}
