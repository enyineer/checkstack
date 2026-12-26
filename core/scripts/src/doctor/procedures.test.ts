import { describe, expect, it } from "bun:test";
import path from "node:path";
import {
  definePluginMetadata,
  defineResource,
  proc,
} from "@checkstack/common";
import { z } from "zod";
import type { LoadedModule } from "./contracts";
import { auditTeamScopedDeletes, auditUpdateDefaults } from "./procedures";

const metadata = definePluginMetadata({ pluginId: "acme", title: "Acme" });
const widget = defineResource({
  plugin: metadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: { read: { description: "See widgets" }, manage: { description: "Change widgets" } },
});

const Create = z.object({ name: z.string().max(10), age: z.number().default(5) });

const base = {
  operationType: "mutation" as const,
  userType: "authenticated" as const,
  access: [widget.rules.manage],
  instanceAccess: { by: "id" as const, idParam: "id" },
  docs: { summary: "Test" },
  ai: { exclude: "test" },
};

function contract(procedures: Record<string, unknown>): LoadedModule {
  return { contract: procedures };
}

describe("auditUpdateDefaults", () => {
  const update = (input: z.ZodObject) =>
    auditUpdateDefaults({
      module: contract({ updateWidget: proc(base).input(input).output(z.object({})) }),
    });

  it("finds the default that `.partial()` keeps, flat and in the changes object", () => {
    expect(update(Create.partial().extend({ id: z.string().max(5) }))).toEqual([
      expect.stringContaining("fills in a default for `age`"),
    ]);
    expect(
      update(z.object({ id: z.string().max(5), data: Create.partial() })),
    ).toEqual([expect.stringContaining("`data.age`")]);
  });

  it("accepts optional fields without a default", () => {
    expect(
      update(z.object({ id: z.string().max(5), age: z.number().optional() })),
    ).toEqual([]);
  });
});

describe("auditTeamScopedDeletes", () => {
  const input = z.object({ id: z.string().max(5) });

  it("asks a delete of the team-scoped object to declare it", () => {
    const [message, ...rest] = auditTeamScopedDeletes({
      module: contract({ deleteWidget: proc(base).input(input).output(z.object({})) }),
    });
    expect(rest).toEqual([]);
    expect(message).toContain("`acme.widget`");
    expect(message).toContain("deletes: {");
  });

  const audit = (procedures: Record<string, unknown>) =>
    auditTeamScopedDeletes({ module: contract(procedures) });
  const updateWidget = proc(base).input(input).output(z.object({}));

  it("names the procedure and the id field to declare", () => {
    const [message] = audit({
      removeWidget: proc({ ...base, instanceAccess: { by: "id", idParam: "widgetId" } })
        .input(z.object({ widgetId: z.string().max(5) }))
        .output(z.object({})),
    });
    expect(message).toStartWith("removeWidget: ");
    expect(message).toContain('idParam: "widgetId"');
  });

  it("finds a delete whose name does not repeat the resource's", () => {
    expect(
      audit({ deleteObjective: proc(base).input(input).output(z.object({})) }),
    ).toEqual([expect.stringContaining("deleteObjective: ")]);
  });

  it("finds a bulk delete and asks for its results", () => {
    expect(
      audit({
        bulkDeleteWidgets: proc({ ...base, instanceAccess: { by: "bulk", idsParam: "ids" } })
          .input(z.object({ ids: z.array(z.string().max(5)).max(5) }))
          .output(z.object({})),
      }),
    ).toEqual([expect.stringContaining("resultsKey: ")]);
  });

  it("finds a global delete only when another procedure lets teams in", () => {
    const deleteWidget = proc({ ...base, instanceAccess: { by: "global" } })
      .input(input)
      .output(z.object({}));
    expect(audit({ deleteWidget })).toEqual([]);
    expect(audit({ deleteWidget, updateWidget })).toEqual([
      expect.stringContaining('idParam: "id"'),
    ]);
  });

  it("leaves a delete of something inside the object alone, whatever its id is called", () => {
    expect(
      audit({
        deleteUpdate: proc({ ...base, instanceAccess: { by: "id", idParam: "widgetId" } })
          .input(z.object({ widgetId: z.string().max(5), updateId: z.string().max(5) }))
          .output(z.object({})),
      }),
    ).toEqual([]);
  });

  it("accepts a declared delete, and a delete of something inside the object", () => {
    expect(
      auditTeamScopedDeletes({
        module: contract({
          deleteWidget: proc({
            ...base,
            deletes: { resourceType: widget.type, idParam: "id" },
          })
            .input(input)
            .output(z.object({})),
          deleteWidgetNote: proc(base)
            .input(input.extend({ noteId: z.string().max(5) }))
            .output(z.object({})),
        }),
      }),
    ).toEqual([]);
  });
});

/** The platform's own contracts are held to the same rules. */
describe("the contracts of this repository", () => {
  const root = path.resolve(import.meta.dirname, "../../../..");
  const contracts = [
    ...new Bun.Glob("{core,plugins}/*-common/src/**/*contract.ts").scanSync({ cwd: root }),
  ];

  it("fill in no defaults on update and declare every delete", async () => {
    expect(contracts.length).toBeGreaterThan(35);
    const problems: string[] = [];
    for (const file of contracts) {
      const module = (await import(path.join(root, file))) as LoadedModule;
      for (const problem of [
        ...auditUpdateDefaults({ module }),
        ...auditTeamScopedDeletes({ module }),
      ]) {
        problems.push(`${file}: ${problem}`);
      }
    }
    expect(problems).toEqual([]);
  }, 60_000);
});
