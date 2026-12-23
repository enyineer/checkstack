import { describe, expect, test } from "bun:test";
import { GLOSSARY, forbiddenWordsIn, loadErrorText, requiredMessage } from "./glossary";

const words = (text: string) => forbiddenWordsIn({ text }).map(({ word }) => word);

describe("forbiddenWordsIn", () => {
  test("finds a word in any case and in the plural", () => {
    expect(words("Artifacts of this run")).toEqual(["artifact"]);
    expect(words("Error budget left")).toEqual(["error budget"]);
  });

  test("leaves alone what only contains the word", () => {
    expect(words("Podcasts and signalled objections")).toEqual([]);
  });

  test("leaves alone ids, paths and file names", () => {
    expect(words("Use artifact.id, /signals/x or strategy-id")).toEqual([]);
  });

  test("a word to use is never forbidden itself", () => {
    const clashes = GLOSSARY.flatMap(({ use }) =>
      forbiddenWordsIn({ text: use.replaceAll(/\([^)]*\)|\w+_WORD[.\w]*/g, "") }),
    );
    expect(clashes).toEqual([]);
  });

  test("a word is listed once", () => {
    const all = GLOSSARY.flatMap(({ not }) => [...not]) as string[];
    expect(all.length).toBe(new Set(all).size);
  });
});

describe("requiredMessage", () => {
  test("puts the right article before the field", () => {
    expect(requiredMessage({ field: "name" })).toBe("Enter a name.");
    expect(requiredMessage({ field: "system", verb: "choose" })).toBe("Choose a system.");
    expect(requiredMessage({ field: "environment", verb: "choose" })).toBe("Choose an environment.");
    expect(requiredMessage({ field: "SLO", verb: "choose" })).toBe("Choose an SLO.");
    expect(requiredMessage({ field: "URL" })).toBe("Enter a URL.");
    expect(requiredMessage({ field: "user", verb: "choose" })).toBe("Choose a user.");
    expect(requiredMessage({ field: "hour" })).toBe("Enter an hour.");
  });

  test("keeps the first word a field brings", () => {
    expect(requiredMessage({ field: "at least one system", verb: "choose" })).toBe(
      "Choose at least one system.",
    );
  });
});

test("loadErrorText is one sentence", () => {
  expect(loadErrorText({ thing: "the jobs" })).toBe("Could not load the jobs.");
});
