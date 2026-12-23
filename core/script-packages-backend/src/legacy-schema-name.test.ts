import { expect, test } from "bun:test";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { LEGACY_PG_SCHEMA } from "./legacy-blob-import";

test("the archive import reads the schema the removed store plugin really had", () => {
  // Its id has hyphens. An underscored spelling finds no table, and the upgrade
  // then silently loses every stored archive.
  expect(LEGACY_PG_SCHEMA).toBe(getPluginSchemaName("script-packages-store-postgres"));
});
