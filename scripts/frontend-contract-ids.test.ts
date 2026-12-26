/**
 * Frontend contract ids (H2/H3 of the 1.0 extensibility audit): slot ids,
 * `FieldKind` ids, `OptionsResolverRef` ids and `defineMessages` keys are
 * baked into every plugin built against them, so a removal, a rename or a move
 * to another package is a silent break (the plugin compiles, nothing renders).
 * Additions are allowed; record them with
 * `bun run scripts/lib/frontend-contract-ids.ts`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CONTRACT_IDS_FIXTURE,
  scanContractIds,
  type ContractIds,
} from "./lib/frontend-contract-ids.ts";

const ROOT = path.join(import.meta.dir, "..");
const committed = JSON.parse(
  readFileSync(path.join(ROOT, CONTRACT_IDS_FIXTURE), "utf8"),
) as ContractIds;
const current = scanContractIds();

const KINDS = [
  "slots",
  "fieldKinds",
  "optionsResolvers",
  "messages",
  "configHints",
] as const;

describe("frontend contract ids are stable", () => {
  for (const kind of KINDS) {
    it(`${kind}: nothing committed was removed, renamed or moved`, () => {
      const problems: string[] = [];
      for (const [id, owner] of Object.entries(committed[kind])) {
        const now = current[kind][id];
        if (now === undefined) {
          problems.push(`${id} (owned by ${owner}) no longer exists`);
        } else if (now !== owner) {
          problems.push(`${id} moved from ${owner} to ${now}`);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it("the fixture is not empty (the scan still finds the contract ids)", () => {
    expect(Object.keys(current.slots).length).toBeGreaterThanOrEqual(60);
    expect(Object.keys(current.fieldKinds).length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(current.optionsResolvers).length).toBeGreaterThanOrEqual(
      8,
    );
    expect(Object.keys(current.messages).length).toBeGreaterThanOrEqual(20);
    // The `x-*` hint vocabulary of ConfigMeta (authors write these into schemas).
    expect(Object.keys(current.configHints).length).toBeGreaterThanOrEqual(30);
    expect(current.configHints["x-secret"]).toBe("@checkstack/common");
  });
});

/**
 * Slot id convention (documented in frontend/extension-points): lowercase
 * kebab-case segments separated by dots, `core.<area>[.<name>]` for a slot the
 * app shell owns and `<pluginId>.<area>[.<name>]` for a plugin's own. Ids are
 * permanent, so a new slot that breaks the convention is rejected here.
 */
const SEGMENT = "[a-z0-9]+(?:-[a-z0-9]+)*";
const SLOT_ID = new RegExp(`^${SEGMENT}(?:\\.${SEGMENT})+$`);

function pluginIdOfPackage({ name }: { name: string }): string | undefined {
  const dir = name.replace("@checkstack/", "");
  for (const root of ["core", "plugins"]) {
    for (const file of ["plugin-metadata.ts", "pluginMetadata.ts"]) {
      try {
        const text = readFileSync(
          path.join(ROOT, root, dir, "src", file),
          "utf8",
        );
        const match = /pluginId:\s*"([^"]+)"/.exec(text);
        if (match) return match[1];
      } catch {
        // try the next location
      }
    }
  }
  return undefined;
}

describe("slot id convention", () => {
  it("every slot id is kebab-case dotted and prefixed with `core` or its owning plugin id", () => {
    const problems: string[] = [];
    for (const [id, owner] of Object.entries(current.slots)) {
      if (!SLOT_ID.test(id)) {
        problems.push(
          `${id}: segments must be lowercase kebab-case separated by dots`,
        );
        continue;
      }
      const prefix = id.split(".")[0];
      if (prefix === "core") {
        if (owner !== "@checkstack/frontend-api") {
          problems.push(
            `${id}: only @checkstack/frontend-api may own a "core." slot (owner ${owner})`,
          );
        }
        continue;
      }
      const pluginId = pluginIdOfPackage({ name: owner });
      if (pluginId === undefined) {
        problems.push(`${id}: cannot resolve the plugin id of ${owner}`);
      } else if (prefix !== pluginId) {
        problems.push(
          `${id}: must start with "${pluginId}." (the plugin id of ${owner})`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it("no slot id keeps the retired `plugin.` prefix", () => {
    expect(
      Object.keys(current.slots).filter((id) => id.startsWith("plugin.")),
    ).toEqual([]);
  });
});
