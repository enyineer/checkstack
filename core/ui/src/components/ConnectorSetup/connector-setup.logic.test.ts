import { describe, expect, it } from "bun:test";
import { connectorSectionDefs, connectorSetupIssues } from "./connector-setup.logic";

const schemaSections = [
  { id: "connection", title: "Connection" },
  { id: "access", title: "Access" },
];

describe("connectorSectionDefs", () => {
  it("orders Type, schema sections, extras, Test, Status", () => {
    const defs = connectorSectionDefs({
      mode: "create",
      schemaSections,
      extraSections: [{ id: "mapping", title: "Mapping" }],
      hasTest: true,
      hasStatus: true,
    });
    expect(defs.map((def) => def.id)).toEqual(["type", "connection", "access", "mapping", "test", "status"]);
  });

  it("places lead sections after Type and before the schema's", () => {
    const defs = connectorSectionDefs({
      mode: "create",
      leadSections: [{ id: "before", title: "Before you start" }],
      schemaSections,
      hasTest: false,
      hasStatus: false,
    });
    expect(defs.map((def) => def.id)).toEqual(["type", "before", "connection", "access"]);
  });

  it("names the first section after what is chosen, when the page says so", () => {
    const defs = connectorSectionDefs({
      mode: "create",
      typeTitle: "Where to keep secrets",
      schemaSections: [],
      hasTest: false,
      hasStatus: false,
    });
    expect(defs).toEqual([{ id: "type", title: "Where to keep secrets" }]);
  });

  it("has no Type section when editing, and only the optional ones that are asked for", () => {
    expect(
      connectorSectionDefs({ mode: "edit", schemaSections, hasTest: false, hasStatus: false }).map((def) => def.id),
    ).toEqual(["connection", "access"]);
  });

  it("never lists a clashing id twice", () => {
    const defs = connectorSectionDefs({
      mode: "edit",
      schemaSections: [{ id: "test", title: "Test (schema)" }],
      hasTest: true,
      hasStatus: false,
    });
    expect(defs).toEqual([{ id: "test", title: "Test (schema)" }]);
  });
});

describe("connectorSetupIssues", () => {
  const schemaIssues = [{ section: "access", anchor: "p-token", message: "Token is required" }];

  it("asks for a type first when creating", () => {
    const issues = connectorSetupIssues({ mode: "create", typeChosen: false, prefix: "ch", schemaIssues });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["type", "ch-type"],
      ["access", "p-token"],
    ]);
  });

  it("does not ask for a type once chosen, or when editing", () => {
    expect(connectorSetupIssues({ mode: "create", typeChosen: true, prefix: "ch", schemaIssues })).toEqual(
      schemaIssues,
    );
    expect(connectorSetupIssues({ mode: "edit", typeChosen: false, prefix: "ch", schemaIssues })).toEqual(
      schemaIssues,
    );
  });

  it("appends the page's own issues last", () => {
    const extra = [{ section: "mapping", anchor: "m", message: "Map a field" }];
    expect(
      connectorSetupIssues({ mode: "edit", typeChosen: true, prefix: "ch", schemaIssues, extraIssues: extra }).at(-1),
    ).toEqual(extra[0]!);
  });
});
