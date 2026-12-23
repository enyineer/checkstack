import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dirname, "..");
const sources = [...new Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: ROOT })]
  .filter((file) => !/\.test\.ts$|\/generated\/|\/templates\/|^core\/common\//.test(file))
  .map((file) => ({ file, text: readFileSync(path.join(ROOT, file), "utf8") }));

it("registers every declared set of capabilities", () => {
  // Regression: embed declared its capabilities and never registered them.
  // Roles silently got the derived defaults, one level too low for its settings.
  const declared = sources.flatMap(({ file, text }) =>
    [...text.matchAll(/export const (\w+) = defineCapabilities\(/g)].map(([, name]) => ({
      file,
      name: name ?? "",
    })),
  );
  const missing = declared.filter(
    ({ name }) =>
      !sources.some(({ text }) => new RegExp(`Object\\.values\\(\\s*${name}\\s*\\)`).test(text)),
  );
  expect(declared.length).toBeGreaterThan(35);
  expect(missing.map(({ file, name }) => `${file}: ${name}`)).toEqual([]);
});
