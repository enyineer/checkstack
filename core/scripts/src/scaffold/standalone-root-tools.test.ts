import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { STANDALONE_ROOT_TEMPLATE_DIR, TEMPLATES_DIR } from "./scaffold-plugin";

/**
 * A standalone scaffold installs its tools only through the root
 * `package.json`, so every CLI a package template's scripts call must come
 * from a root devDependency. (`plugin-pack --bundle` runs `typecheck` and
 * `lint` of each package, so a missing tool fails the pack.)
 */
const TOOL_PACKAGES: Record<string, string> = {
  tsgo: "@typescript/native-preview",
  eslint: "eslint",
};

/** The text of a template (Handlebars blocks make it invalid JSON). */
function readTemplate({ file }: { file: string }): string {
  return fs.readFileSync(file, "utf8");
}

/** The command strings of the `"scripts"` block of a package.json template. */
function scriptCommands({ text }: { text: string }): string[] {
  const block = /"scripts":\s*\{([^}]*)\}/.exec(text)?.[1] ?? "";
  return [...block.matchAll(/"[^"]+":\s*"([^"]*)"/g)].map((match) => match[1] ?? "");
}

describe("standalone root template", () => {
  const root = readTemplate({
    file: path.join(STANDALONE_ROOT_TEMPLATE_DIR, "package.json.hbs"),
  });
  const packageTemplates = ["common", "backend", "frontend"].map((type) =>
    path.join(TEMPLATES_DIR, type, "package.json.hbs"),
  );

  it.each(packageTemplates)("installs every tool the scripts of %s call", (file) => {
    const scripts = scriptCommands({ text: readTemplate({ file }) });
    expect(scripts.length).toBeGreaterThan(0);
    for (const [tool, pkg] of Object.entries(TOOL_PACKAGES)) {
      const used = scripts.some((script) =>
        new RegExp(String.raw`(^|[\s&|;])${tool}(\s|$)`).test(script),
      );
      if (used) expect(root).toContain(`"${pkg}":`);
    }
  });
});
