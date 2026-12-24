/**
 * The line under a field's label has to add something (DEF-54). "GoAlert
 * username" under "Username" only repeats it: the person who does not know
 * what to enter still does not know.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

function walk({ dir, out }: { dir: string; out: string[] }): string[] {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "dist", "generated"].includes(name) || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk({ dir: full, out });
    else if (/\.ts$/.test(name) && !/\.(test|d)\.ts$/.test(name)) out.push(full);
  }
  return out;
}

/** Words that say nothing about the value. */
const FILLER = new Set(["a", "an", "the", "your", "of", "for", "to", "in", "from"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "" && !FILLER.has(word));
}

/** Whether the description only says the label again, perhaps with the product's name. */
export function repeatsLabel({
  label,
  description,
  product,
}: {
  label: string;
  description: string;
  /** The words of the package's name: "integration-jira-backend". */
  product: readonly string[];
}): boolean {
  const known = new Set([...words(label), ...product]);
  const said = words(description);
  return said.length > 0 && said.every((word) => known.has(word));
}

const PAIR = /label:\s*"((?:[^"\\]|\\.)*)",\s*description:\s*"((?:[^"\\]|\\.)*)"/g;

describe("a field's description helps", () => {
  it("knows a repeated label from a help", () => {
    const product = ["jira"];
    expect(repeatsLabel({ label: "Email", description: "Your Jira email", product })).toBe(true);
    expect(
      repeatsLabel({ label: "Email", description: "The account the token belongs to", product }),
    ).toBe(false);
  });

  it("never only repeats the label", () => {
    const files = ["core", "plugins"].flatMap((group) =>
      readdirSync(path.join(ROOT, group)).flatMap((name) => {
        const src = path.join(ROOT, group, name, "src");
        try {
          return walk({ dir: src, out: [] }).map((file) => ({ file, product: name.split("-") }));
        } catch {
          return [];
        }
      }),
    );
    expect(files.length).toBeGreaterThan(1000);
    const offenders = files.flatMap(({ file, product }) =>
      [...readFileSync(file, "utf8").matchAll(PAIR)]
        .filter(([, label = "", description = ""]) => repeatsLabel({ label, description, product }))
        .map(([, label, description]) => `${path.relative(ROOT, file)}: ${label} / ${description}`),
    );
    expect(offenders).toEqual([]);
  });
});
