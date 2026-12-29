import "@checkstack/test-utils-frontend/setup";
import { typeInto } from "@checkstack/test-utils-frontend";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import { PhrasesInput } from "./builtin-editors";

describe("PhrasesInput", () => {
  afterEach(cleanup);

  it("takes several phrases typed one key at a time", () => {
    let stored: string[] = [];
    function Field() {
      const [phrases, setPhrases] = useState<string[]>([]);
      stored = phrases;
      return <PhrasesInput id="p" phrases={phrases} onChange={setPhrases} />;
    }
    const input = render(<Field />).container.querySelector("input")!;
    for (const key of "yes, I'm on it") {
      typeInto({ element: input, value: input.value + key });
    }
    expect(input.value).toBe("yes, I'm on it");
    expect(stored).toEqual(["yes", "I'm on it"]);
  });
});
