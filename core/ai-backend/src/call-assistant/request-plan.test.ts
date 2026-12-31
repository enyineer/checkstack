import { describe, expect, it } from "bun:test";
import {
  FIRST_REQUEST_PLAN,
  nextRequestPlan,
  readRequestPlan,
  rememberRequestPlan,
  type RequestPlan,
} from "./request-plan";

/** Every plan asked for until a server with these limits takes one. */
function climb({
  takes,
  message,
}: {
  takes: (plan: RequestPlan) => boolean;
  message: (plan: RequestPlan) => string;
}): RequestPlan[] {
  const asked = [FIRST_REQUEST_PLAN];
  while (!takes(asked.at(-1)!)) {
    const next = nextRequestPlan({
      plan: asked.at(-1)!,
      message: message(asked.at(-1)!),
    });
    if (!next) break;
    asked.push(next);
  }
  return asked;
}

describe("nextRequestPlan", () => {
  const efforts = [["none"], ["minimal"], ["omit"]] as const;
  const choices = [["required", "auto"], ["auto"]] as const;
  const named = ({ effort }: RequestPlan, accepted: readonly string[]) =>
    accepted.includes(effort)
      ? "tool_choice is not supported"
      : "Unsupported value for reasoning_effort";

  for (const [effort] of efforts) {
    for (const toolChoices of choices) {
      const takes = (plan: RequestPlan) =>
        plan.effort === effort &&
        (toolChoices as readonly string[]).includes(plan.toolChoice);

      it(`finds ${effort} with ${toolChoices.join("/")} when the server says what it rejects`, () => {
        const asked = climb({
          takes,
          message: (plan) => named(plan, [effort]),
        });
        expect(takes(asked.at(-1)!)).toBe(true);
        expect(asked.length).toBeLessThanOrEqual(4);
      });
    }
  }

  it("ends at the plainest request when the server says nothing useful", () => {
    const asked = climb({
      takes: (plan) => plan.effort === "omit" && plan.toolChoice === "auto",
      message: () => "invalid request",
    });
    expect(asked).toEqual([
      { effort: "none", toolChoice: "required" },
      { effort: "omit", toolChoice: "required" },
      { effort: "omit", toolChoice: "auto" },
    ]);
    expect(
      nextRequestPlan({ plan: asked.at(-1)!, message: "invalid request" }),
    ).toBeUndefined();
  });
});

describe("remembering a plan", () => {
  const store = new Map<string, unknown>();
  const cache = {
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async <T>({ key, value }: { key: string; value: T }) => {
      store.set(key, value);
    },
  };
  const target = { connectionId: "c", model: "m" };

  it("keeps it per connection and model", async () => {
    expect(await readRequestPlan({ cache, ...target })).toEqual(
      FIRST_REQUEST_PLAN,
    );
    const plan: RequestPlan = { effort: "minimal", toolChoice: "auto" };
    await rememberRequestPlan({ cache, plan, ...target });
    expect(await readRequestPlan({ cache, ...target })).toEqual(plan);
    expect(
      await readRequestPlan({ cache, connectionId: "c", model: "other" }),
    ).toEqual(FIRST_REQUEST_PLAN);
  });

  it("starts over without a cache, with a broken one or with nonsense in it", async () => {
    store.set("call-request-plan:c:m", { effort: "huge" });
    expect(await readRequestPlan({ cache, ...target })).toEqual(
      FIRST_REQUEST_PLAN,
    );
    expect(await readRequestPlan({ cache: undefined, ...target })).toEqual(
      FIRST_REQUEST_PLAN,
    );
    const broken = {
      get: async () => Promise.reject(new Error("down")),
      set: async () => Promise.reject(new Error("down")),
    };
    expect(await readRequestPlan({ cache: broken, ...target })).toEqual(
      FIRST_REQUEST_PLAN,
    );
    await rememberRequestPlan({
      cache: broken,
      plan: FIRST_REQUEST_PLAN,
      ...target,
    });
  });
});
