import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import {
  foreignResourceType,
  type ProcedureMetadataBase,
  type ProcedureWithMeta, testPluginMetadata } from "@checkstack/common";
import { createSignal } from "@checkstack/signal-common";
import { runDeclaredProcedureEffects } from "./declared-effects";
import type { Logger } from "./types";

const signal = createSignal({
  pluginMetadata: testPluginMetadata({ pluginId: "widget" }),
  event: "changed",
  scope: "plugin",
  payloadSchema: z.object({ id: z.string() }),
});

const logger = (): Logger => ({
  debug: mock(),
  info: mock(),
  warn: mock(),
  error: mock(),
  child: mock(),
});

const procedure = (
  meta: Pick<ProcedureMetadataBase, "deletes" | "emits">,
): ProcedureWithMeta =>
  ({ "~orpc": { meta } }) as unknown as ProcedureWithMeta;

describe("runDeclaredProcedureEffects", () => {
  it("broadcasts the declared signal and releases the deleted object's grants", async () => {
    const broadcast = mock(async () => {});
    const deleteObjectRelations = mock(async () => {});
    await runDeclaredProcedureEffects({
      procedure: procedure({
        emits: signal,
        deletes: {
          resourceType: foreignResourceType({ qualified: "widget.widget" }),
          idParam: "id",
        },
      }),
      input: { id: "w1" },
      output: undefined,
      broadcast,
      auth: { deleteObjectRelations },
      logger: logger(),
    });
    expect(broadcast).toHaveBeenCalledWith({ signal, payload: { id: "w1" } });
    expect(deleteObjectRelations).toHaveBeenCalledWith({
      objectType: "widget.widget",
      objectId: "w1",
    });
  });

  it("does nothing for a procedure that declares no effects", async () => {
    const broadcast = mock(async () => {});
    await runDeclaredProcedureEffects({
      procedure: procedure({}),
      input: { id: "w1" },
      output: undefined,
      broadcast,
      auth: undefined,
      logger: logger(),
    });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("warns instead of throwing when deletes is declared but no auth is given", async () => {
    const log = logger();
    await runDeclaredProcedureEffects({
      procedure: procedure({
        deletes: {
          resourceType: foreignResourceType({ qualified: "widget.widget" }),
          idParam: "id",
        },
      }),
      input: { id: "w1" },
      output: undefined,
      broadcast: undefined,
      auth: undefined,
      logger: log,
    });
    expect(log.warn).toHaveBeenCalled();
  });
});
