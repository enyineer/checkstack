/**
 * Guard: no hand-rolled searchable checkbox list outside `@checkstack/ui`.
 *
 * Picking several items from a list with a text filter is what
 * `ResourcePicker` (`mode="multiple"`) does, with `useLocalResourceSource` for a list
 * the caller already holds. A hand-rolled copy (a search `Input` plus a mapped
 * `Checkbox` list) drifts from it: no keyboard navigation, no paging, a
 * selection that silently disappears when filtered, its own empty states.
 * `PinDashboardsDialog` and the health check `SettingEditors` were such copies.
 *
 * Flagged: a `.tsx` component outside `core/ui` that renders a `Checkbox`
 * inside a `.map(...)` callback AND has a search field (`placeholder` /
 * `aria-label` starting with "Search", `type="search"`) or filters by a
 * case-insensitive substring (`.toLowerCase().includes(`).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

const SEARCH_FIELD =
  /placeholder=["{`][^"\n]*\bSearch|(?:aria-label|ariaLabel)=["{`][^"\n]*\bSearch|type="search"|\.toLowerCase\(\)\.includes\(/;
const MAPPED_CHECKBOX = /\.map\(\s*\([^)]*\)\s*=>[\s\S]{0,600}?<Checkbox\b/;

/** Whether a component source hand-rolls a searchable checkbox list. */
export function isHandRolledSearchableCheckboxList({ source }: { source: string }): boolean {
  if (!source.includes("<Checkbox")) return false;
  return SEARCH_FIELD.test(source) && MAPPED_CHECKBOX.test(source);
}

describe("no hand-rolled searchable checkbox list", () => {
  it("finds none in core or plugin sources outside @checkstack/ui", () => {
    const offenders: string[] = [];
    for (const file of new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT })) {
      if (file.startsWith("core/ui/") || /\.(test|stories)\.tsx$/.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      if (isHandRolledSearchableCheckboxList({ source })) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it("recognizes a search input over a mapped checkbox list", () => {
    const source = `
      <Input placeholder="Search satellites" value={query} onChange={(e) => setQuery(e.target.value)} />
      {shown.map((satellite) => (
        <label key={satellite.id}>
          <Checkbox checked={selected.has(satellite.id)} onCheckedChange={() => toggle(satellite.id)} />
          {satellite.name}
        </label>
      ))}`;
    expect(isHandRolledSearchableCheckboxList({ source })).toBe(true);
    const filtered = `
      const shown = items.filter((d) => d.title.toLowerCase().includes(term));
      {shown.map((d) => <Checkbox key={d.id} checked={picked.includes(d.id)} />)}`;
    expect(isHandRolledSearchableCheckboxList({ source: filtered })).toBe(true);
  });

  it("leaves a plain checkbox list and a lone search field alone", () => {
    expect(
      isHandRolledSearchableCheckboxList({
        source: "{options.map((o) => <Checkbox key={o.id} checked={o.on} />)}",
      }),
    ).toBe(false);
    expect(
      isHandRolledSearchableCheckboxList({
        source: '<Input placeholder="Search systems" /> <Checkbox checked={all} />',
      }),
    ).toBe(false);
  });
});
