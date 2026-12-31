import { describe, expect, it } from "bun:test";
import {
  DEFAULT_TRACE_STREAM_CONFIG,
  tracestreamContract,
} from "@checkstack/tracestream-common";
import { createStreamStore } from "./storage/postgres/streams";

/**
 * `updateStream` through the contract's own input: naming one setting leaves
 * the others at their stored values instead of resetting them to defaults.
 */
describe("tracestream updateStream keeps the settings it leaves out", () => {
  it("changing one numeric setting keeps the stored value of every other", async () => {
    const defaults = DEFAULT_TRACE_STREAM_CONFIG as Record<string, unknown>;
    const numeric = Object.entries(defaults).filter(([, v]) => typeof v === "number");
    const [keptKey, keptValue] = numeric[0]!;
    const [changedKey, changedValue] = numeric[1]!;
    const stored = { ...DEFAULT_TRACE_STREAM_CONFIG, [keptKey]: (keptValue as number) + 3 };
    const row = {
      id: "stream-1",
      name: "Payments",
      description: null,
      environmentId: null,
      config: stored,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
    const written: Array<Record<string, unknown>> = [];
    const chain = (value: unknown[]) => {
      const c: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(value).then(resolve),
        limit: () => Promise.resolve(value),
        returning: () => Promise.resolve(value),
        where: () => c,
      };
      return c;
    };
    const runner = {
      select: () => ({ from: () => chain([row]) }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          written.push(values);
          return chain([{ ...row, config: values.config }]);
        },
      }),
    };
    const input = tracestreamContract.updateStream["~orpc"].inputSchema!.parse({
      id: "stream-1",
      body: { config: { [changedKey]: (changedValue as number) + 1 } },
    }) as { body: { config: Record<string, unknown> } };

    await createStreamStore({ runner: runner as never }).update({
      id: "stream-1",
      ...input.body,
    } as never);

    expect(written[0]!.config).toEqual({ ...stored, [changedKey]: (changedValue as number) + 1 });
  });
});
