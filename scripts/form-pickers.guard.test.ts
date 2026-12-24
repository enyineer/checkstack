import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guards for choosing something in a form.
 *
 * 1. (GH-3) A field that holds the id of something in Checkstack is a picker by
 *    name (`field.resource(...)`, or an own editor with `field.custom(...)`),
 *    never a text field that asks for an id nobody knows. An id of ANOTHER
 *    product (a chat, a client id) is typed, because Checkstack cannot list it.
 * 2. (LATE-29) An option with a second line uses `SelectItem description`. A
 *    column built inside the option also appears in the closed field, where it
 *    breaks out of the box.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const filesOf = (globs: readonly string[]) =>
  globs
    .flatMap((pattern) => [...new Glob(pattern).scanSync(ROOT)])
    .filter((file) => !/\.(?:test|stories)\.tsx?$|\/generated\//.test(file));

const OWN_ID =
  /\b((?:\w*[a-z])?(?:[Tt]eam|[Ss]ystem|[Gg]roup|[Ee]nvironment|[Uu]ser|[Ss]tream|[Ss]chedule|[Pp]olicy|[Hh]ealthCheckConfiguration)Ids?)\s*:\s*field\s*\.(\w+)/g;
const PICKERS = new Set(["resource", "custom", "options"]);

const typedIds = (source: string) =>
  [...source.matchAll(OWN_ID)]
    .filter(([, , kind = ""]) => !PICKERS.has(kind))
    .map(([, name]) => name);

const columnsInOptions = (source: string) =>
  [...source.matchAll(/<SelectItem\b[\s\S]*?<\/SelectItem>/g)].filter(([item]) =>
    /\bflex-col\b/.test(item),
  );

/** Outside of this batch; its owner moves the summary into `description`. */
const COLUMN_REMAINING = new Set(["core/auth-frontend/src/components/TeamRolePicker.tsx"]);

describe("form pickers", () => {
  test("the guard sees a typed id and a column in an option", () => {
    expect(typedIds("fallbackTeamId: field.text({})")).toEqual(["fallbackTeamId"]);
    expect(typedIds("systemIds: field\n  .resource({})")).toEqual([]);
    expect(columnsInOptions('<SelectItem value="a"><span className="flex flex-col" /></SelectItem>')).toHaveLength(1);
  });

  test("nobody types the id of something in Checkstack", () => {
    const offenders = filesOf(["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]).flatMap((file) =>
      typedIds(read(file)).map((name) => `${file}: ${name}`),
    );
    expect(offenders).toEqual([]);
  });

  test("an option with a second line uses description", () => {
    const found = filesOf(["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"]).filter(
      (file) => columnsInOptions(read(file)).length > 0,
    );
    expect(found.filter((file) => !COLUMN_REMAINING.has(file))).toEqual([]);
  });
});
