import "@checkstack/test-utils-frontend/setup";
import { typeInto } from "@checkstack/test-utils-frontend";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { RuleValueInput } from "./RuleControls";
import type { AnyRuleInput } from "./rule-tree.logic";

const field = { field: "errorRate", label: "Error rate", symptom: "was too high", kind: "number" } as const;

describe("RuleValueInput", () => {
  afterEach(cleanup);

  for (const [text, stored] of [["99.9", 99.9], ["0.05", 0.05], ["-1.5", -1.5], ["500", 500]] as const) {
    it(`stores ${text} when it is typed key by key`, () => {
      let value: AnyRuleInput["value"];
      function Row() {
        const [rule, setRule] = useState<AnyRuleInput>({ id: "a", field: "errorRate", operator: "lessThan" });
        value = rule.value;
        return (
          <RuleValueInput
            rule={rule}
            field={field}
            onChange={(next) => setRule({ ...rule, value: next })}
            a11y={{ id: "v", invalid: false, onBlur: () => {}, controlRef: () => {} }}
          />
        );
      }
      const input = render(<Row />).container.querySelector("input")!;
      for (const key of text) typeInto({ element: input, value: input.value + key });
      expect(input.value).toBe(text);
      expect(value).toBe(stored);
    });
  }
});
