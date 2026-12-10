import { describe, expect, it } from "bun:test";
import { createLateBound } from "./late-bound";

describe("createLateBound", () => {
  it("throws, naming what is missing, when read before init provided it", () => {
    const service = createLateBound<{ n: number }>({ what: "the widget service" });
    expect(() => service.get()).toThrow(/the widget service is not available yet/);
  });

  it("returns the provided value, including a falsy one", () => {
    const flag = createLateBound<number>({ what: "the counter" });
    flag.provide(0);
    expect(flag.get()).toBe(0);
  });

  it("hands the same reference to every reader", () => {
    const service = createLateBound<{ n: number }>({ what: "the widget service" });
    const value = { n: 1 };
    service.provide(value);
    expect(service.get()).toBe(value);
    expect(service.get()).toBe(service.get());
  });
});
