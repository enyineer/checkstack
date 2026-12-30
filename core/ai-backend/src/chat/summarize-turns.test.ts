import { describe, test, expect } from "bun:test";
import {
  batchRowsForSummary,
  foldRowsIntoSummary,
  type SummaryInputRow,
} from "./summarize-turns";

describe("batchRowsForSummary", () => {
  test("renders role-prefixed lines and flags tool usage", () => {
    const rows: SummaryInputRow[] = [
      { role: "user", content: { text: "What is failing?" } },
      {
        role: "assistant",
        content: { text: "Checked health." },
        modelMessages: [{ role: "assistant", content: [] }],
      },
    ];
    const out = batchRowsForSummary({ rows })[0]?.transcript;
    expect(out).toBe(
      "USER: What is failing?\nASSISTANT: Checked health. [used tools]",
    );
  });

  test("skips empty rows with no tool activity", () => {
    const rows: SummaryInputRow[] = [
      { role: "user", content: { text: "" } },
      { role: "assistant", content: { text: "Reply." } },
    ];
    expect(batchRowsForSummary({ rows })[0]?.transcript).toBe("ASSISTANT: Reply.");
  });

  test("cuts between rows, so every row is read", () => {
    const rows: SummaryInputRow[] = ["a", "b", "c"].map((letter) => ({
      role: "user",
      content: { text: letter.repeat(60) },
    }));
    const batches = batchRowsForSummary({ rows, maxChars: 100 });
    expect(batches.map((batch) => batch.through)).toEqual([1, 2, 3]);
    expect(batches.at(-1)?.transcript).toBe(`USER: ${"c".repeat(60)}`);
  });

  test("cuts only a single row longer than the cap", () => {
    const rows: SummaryInputRow[] = [
      { role: "user", content: { text: "x".repeat(1000) } },
    ];
    const [batch] = batchRowsForSummary({ rows, maxChars: 100 });
    expect(batch?.transcript).toContain("[rest of this message truncated]");
    expect(batch?.through).toBe(1);
  });
});

describe("foldRowsIntoSummary", () => {
  const rows = ["a", "b", "c"].map((id) => ({
    id,
    role: "user",
    content: { text: id.repeat(60) },
  }));
  const fold = async (answers: Array<string | undefined | Error>) => {
    const persisted: Array<{ summary: string; throughMessageId: string }> = [];
    let call = 0;
    const result = await foldRowsIntoSummary({
      rows,
      priorSummary: "before",
      maxChars: 100,
      summarize: async () => {
        const answer = answers[call++];
        if (answer instanceof Error) throw answer;
        return answer;
      },
      persist: async (args) => persisted.push(args),
    });
    return { result, persisted };
  };

  test("keeps the history and the old summary when nothing usable is written", async () => {
    for (const answer of [undefined, new Error("model down")]) {
      const { result, persisted } = await fold([answer]);
      expect(result).toEqual({ summary: "before", covered: 0 });
      expect(persisted).toEqual([]);
    }
  });

  test("covers only the rows a written summary has read", async () => {
    const { result, persisted } = await fold(["one", undefined]);
    expect(result).toEqual({ summary: "one", covered: 1 });
    expect(persisted).toEqual([{ summary: "one", throughMessageId: "a" }]);
  });
});
