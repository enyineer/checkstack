import { STEP_ID_REGEX } from "./steps";

/** Lowercases and reduces `text` to a slug fragment (`a-z0-9_`). */
export function slugify({ text }: { text: string }): string {
  return text
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "_")
    .replaceAll(/^_+/g, "")
    .replace(/_$/, "");
}

/**
 * Builds a valid, unique step id from a base like `click_sign_in`. Appends
 * `_2`, `_3`, ... on collision with `taken`. The chosen id is added to `taken`.
 */
export function generateStepId({
  base,
  taken,
}: {
  base: string;
  taken: Set<string>;
}): string {
  let slug = slugify({ text: base });
  if (slug.length === 0 || !/^[a-z]/.test(slug)) slug = `step_${slug}`.replace(/_$/, "");
  slug = slug.slice(0, 40).replace(/_$/, "") || "step";
  let candidate = slug;
  let counter = 2;
  while (taken.has(candidate) || !STEP_ID_REGEX.test(candidate)) {
    candidate = `${slug}_${counter}`;
    counter += 1;
  }
  taken.add(candidate);
  return candidate;
}
