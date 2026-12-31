import { describe, expect, it } from "bun:test";
import {
  matchingPronunciations,
  type PronunciationOverride,
} from "./pronunciation";

const list: PronunciationOverride[] = [
  { word: "Grafana", kind: "respelling", value: "gra fah na" },
  { word: "Redis", kind: "ipa", value: "ɹˈɛdɪs" },
  { word: "C++", kind: "respelling", value: "see plus plus" },
];

describe("pronunciations", () => {
  it("finds only the words that occur, as whole words, ignoring case", () => {
    expect(
      matchingPronunciations({
        text: "grafana and Redisx",
        pronunciations: list,
      }).map((e) => e.word),
    ).toEqual(["Grafana"]);
    expect(
      matchingPronunciations({ text: "nothing here", pronunciations: list }),
    ).toEqual([]);
  });
  it("the later entry of a word wins (your own over the built-in)", () => {
    const found = matchingPronunciations({
      text: "Redis",
      pronunciations: [
        list[1]!,
        { word: "redis", kind: "respelling", value: "red iss" },
      ],
    });
    expect(found).toEqual([
      { word: "redis", kind: "respelling", value: "red iss" },
    ]);
  });
});
