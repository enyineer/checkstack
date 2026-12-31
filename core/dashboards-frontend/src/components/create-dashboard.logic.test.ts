import { describe, expect, it } from "bun:test";
import {
  deriveCreateDashboardErrors,
  hasCreateDashboardErrors,
} from "./create-dashboard.logic";

const base = {
  systemId: "sys-1",
  allowGlobal: true,
  effectiveTitle: "API overview",
  importing: false,
  importText: "",
  importOk: false,
};

describe("deriveCreateDashboardErrors", () => {
  it("passes a template dashboard with a system and a title", () => {
    expect(hasCreateDashboardErrors(deriveCreateDashboardErrors(base))).toBe(false);
  });

  it("asks for a system and a title", () => {
    const errors = deriveCreateDashboardErrors({ ...base, systemId: "", effectiveTitle: "" });
    expect(errors.system).toBe("Choose a system, or a global dashboard.");
    expect(errors.title).toBe("Enter a title.");
    const own = deriveCreateDashboardErrors({ ...base, systemId: "", allowGlobal: false });
    expect(own.system).toBe("Choose a system.");
  });

  it("asks for the JSON when importing nothing", () => {
    const errors = deriveCreateDashboardErrors({ ...base, importing: true });
    expect(errors.import).toBe("Paste a dashboard exported as JSON.");
  });

  it("blocks an import that does not parse", () => {
    const errors = deriveCreateDashboardErrors({ ...base, importing: true, importText: "{" });
    expect(errors.import).toBe("Fix the pasted JSON first.");
    expect(hasCreateDashboardErrors(errors)).toBe(true);
  });

  it("accepts a parsed import", () => {
    const errors = deriveCreateDashboardErrors({
      ...base,
      importing: true,
      importText: "{}",
      importOk: true,
    });
    expect(hasCreateDashboardErrors(errors)).toBe(false);
  });
});
