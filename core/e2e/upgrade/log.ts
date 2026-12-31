/** Lanes print at the same time, so every line says which one it is from. */
import { AsyncLocalStorage } from "node:async_hooks";
import { format } from "node:util";

const lane = new AsyncLocalStorage<string>();

export const inLane = <T>({ name, run }: { name: string; run: () => Promise<T> }): Promise<T> => lane.run(name, run);

export const currentLane = (): string => lane.getStore() ?? "all";

/** Prefix what a lane prints. Call once, at the start. */
export function prefixLaneOutput(): void {
  for (const method of ["log", "error"] as const) {
    const print = console[method].bind(console);
    console[method] = (...values: unknown[]): void => {
      const name = lane.getStore();
      if (name === undefined) {
        print(...values);
        return;
      }
      print(
        format(...values)
          .split("\n")
          .map((line) => `[${name}] ${line}`)
          .join("\n"),
      );
    };
  }
}
