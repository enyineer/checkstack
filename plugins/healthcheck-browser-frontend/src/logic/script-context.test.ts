import { describe, expect, it } from "bun:test";
import { SCRIPT_HELP, scriptTypeDefinitions } from "./script-context";

describe("scriptTypeDefinitions", () => {
  it("declares the four names a script has in scope", () => {
    const text = scriptTypeDefinitions({ secretNames: [] });
    for (const name of ["page", "expect", "vars", "secrets"]) expect(text).toContain(`const ${name}:`);
  });

  it("types the secrets the check lists, quoted", () => {
    const text = scriptTypeDefinitions({ secretNames: ["PASSWORD", "api key"] });
    expect(text).toContain('"PASSWORD": string;');
    expect(text).toContain('"api key": string;');
    expect(scriptTypeDefinitions({ secretNames: [] })).toContain("[name: string]: string;");
  });

  it("explains how to return a value", () => {
    expect(SCRIPT_HELP).toContain("steps.<id>.result");
  });
});
