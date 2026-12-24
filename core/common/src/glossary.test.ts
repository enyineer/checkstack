import { describe, expect, test } from "bun:test";
import {
  resourceThing,
  GLOSSARY,
  doneText,
  editorTitle,
  forbiddenWordsIn,
  issueText,
  loadErrorText,
  midSentence,
  rangeMessage,
  requiredMessage,
  withoutFullStop,
} from "./glossary";

const words = (text: string) => forbiddenWordsIn({ text }).map(({ word }) => word);

describe("forbiddenWordsIn", () => {
  test("finds a word in any case and in the plural", () => {
    expect(words("Artifacts of this run")).toEqual(["artifact"]);
    expect(words("Error budget left")).toEqual(["error budget"]);
  });

  test("leaves alone what only contains the word", () => {
    expect(words("Podcasts and signaled objections")).toEqual([]);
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

describe("rangeMessage", () => {
  test("names both limits, or the one there is", () => {
    expect(rangeMessage({ min: "0", max: "100", unit: "%" })).toBe("Enter a number from 0 to 100%.");
    expect(rangeMessage({ min: "1 second", max: "5 minutes", thing: "a time" })).toBe(
      "Enter a time from 1 second to 5 minutes.",
    );
    expect(rangeMessage({ min: "1", unit: "MB" })).toBe("Enter 1 MB or more.");
    expect(rangeMessage({ max: "90 days" })).toBe("Enter 90 days or less.");
    expect(rangeMessage({})).toBeUndefined();
  });
});

describe("issueText", () => {
  test("joins the place and the message into one line", () => {
    expect(issueText({ place: "Step 2, URL", message: "Enter a full URL." })).toBe(
      "Step 2, URL: enter a full URL",
    );
  });

  test("leaves a message without a place alone and keeps a second sentence", () => {
    expect(issueText({ message: "Enter a name." })).toBe("Enter a name.");
    expect(issueText({ place: "Name", message: "Already taken. Choose another one." })).toBe(
      "Name: already taken. Choose another one.",
    );
  });

  test("keeps acronyms and product names capitalized", () => {
    expect(midSentence({ text: "URL of the page" })).toBe("URL of the page");
    expect(midSentence({ text: "Slack channel" })).toBe("Slack channel");
    expect(midSentence({ text: "User name" })).toBe("user name");
  });
});

describe("doneText", () => {
  test("says what happened to the thing", () => {
    expect(doneText({ thing: "Team", done: "created" })).toBe("Team created.");
    expect(doneText({ thing: "checkout-api", done: "deleted" })).toBe("checkout-api deleted.");
  });
});

describe("withoutFullStop", () => {
  test("drops the full stop of one sentence only", () => {
    expect(withoutFullStop({ text: "Enter a name." })).toBe("Enter a name");
    expect(withoutFullStop({ text: "Enter a name" })).toBe("Enter a name");
    expect(withoutFullStop({ text: "Already taken. Choose another one." })).toBe("Already taken. Choose another one.");
  });
});

describe("editorTitle", () => {
  test("is New while creating and the saved name while editing", () => {
    expect(editorTitle({ kind: "on-call schedule", mode: "create", name: "ignored" })).toBe("New on-call schedule");
    expect(editorTitle({ kind: "on-call schedule", mode: "edit", name: "Primary" })).toBe("Primary");
  });

  test("is the kind while there is no name yet", () => {
    for (const name of [undefined, null, "  "])
      expect(editorTitle({ kind: "on-call schedule", mode: "edit", name })).toBe("On-call schedule");
  });
});

describe("resourceThing", () => {
  test("adds an article only where one is missing", () => {
    expect(resourceThing({ resource: "systems" })).toBe("the systems");
    for (const resource of ["your teams", "some links", "more options", "whether AI tools can connect", "where it is kept"])
      expect(resourceThing({ resource })).toBe(resource);
  });
});
