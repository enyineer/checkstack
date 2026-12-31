/**
 * Between BCP-47 language tags and the codes the models take.
 */

/** Model codes that are not a BCP-47 tag as they stand. `undefined`: a dialect or script variant no tag asks for. */
const SPECIAL_TAGS: Record<string, string | undefined> = {
  sr_latn: undefined,
  "no-Bokmål": "nb",
  "no-Nynorsk": "nn",
  "ku-Kurmanji": "ku",
  "ku-Sorani": "ckb",
};

/** The languages a model with these codes speaks, as base tags, in the model's order. */
export function languageTagsOf({
  codes,
}: {
  codes: readonly string[];
}): string[] {
  const tags = codes
    .map((code) =>
      code in SPECIAL_TAGS ? SPECIAL_TAGS[code] : code.split("-")[0],
    )
    .filter((tag): tag is string => tag !== undefined);
  return [...new Set(tags)];
}

/**
 * The code of a model to ask for a language, or undefined when the model does
 * not have it. An exact code wins, then the usual regional one, then the base
 * language (Arabic dialects, Chinese scripts, Norwegian).
 */
export function modelCodeFor({
  locale,
  codes,
}: {
  locale: string;
  codes: readonly string[];
}): string | undefined {
  const tag = locale.toLowerCase().replaceAll("_", "-");
  const [base = "", ...rest] = tag.split("-");
  const region = rest.at(-1);
  const find = (wanted: string) =>
    codes.find((code) => code.toLowerCase() === wanted.toLowerCase());
  const exact = find(tag);
  if (exact) return exact;
  const special = (() => {
    switch (base) {
      case "no":
      case "nb": {
        return find("no-Bokmål");
      }
      case "nn": {
        return find("no-Nynorsk");
      }
      case "zh": {
        return find(
          ["tw", "hk", "mo", "hant"].some((part) => rest.includes(part))
            ? "zh-Hant"
            : "zh-Hans",
        );
      }
      case "sr": {
        return rest.includes("latn") ? find("sr_latn") : undefined;
      }
      case "ku": {
        return find("ku-Kurmanji");
      }
      case "ckb": {
        return find("ku-Sorani");
      }
      default: {
        return;
      }
    }
  })();
  if (special) return special;
  return (
    (region ? find(`${base}-${region}`) : undefined) ??
    find(base) ??
    codes.find((code) => code.toLowerCase().startsWith(`${base}-`))
  );
}
