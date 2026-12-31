import { describe, expect, it } from "bun:test";
import { applyMirrorRule, planCandidates, sameOrigin } from "./mirror-rules";

const rule = (
  over: Partial<{
    id: string;
    enabled: boolean;
    match: string;
    replaceWith: string;
  }> = {},
) => ({
  id: "r1",
  enabled: true,
  match: "https://github.com/ggerganov/whisper.cpp/releases/download",
  replaceWith:
    "https://artifactory.corp.example/artifactory/github-releases/whisper",
  ...over,
});

describe("applyMirrorRule", () => {
  it("rewrites the prefix and keeps path and query", () => {
    expect(
      applyMirrorRule({
        url: "https://github.com/ggerganov/whisper.cpp/releases/download/v1/model.bin?x=1",
        rule: rule(),
      }),
    ).toBe(
      "https://artifactory.corp.example/artifactory/github-releases/whisper/v1/model.bin?x=1",
    );
  });

  it("matches only at a path-segment boundary", () => {
    expect(
      applyMirrorRule({
        url: "https://github.com/ggerganov/whisper.cpp/releases/downloads/v1/x",
        rule: rule(),
      }),
    ).toBeUndefined();
  });

  it("compares scheme, host and default port case-insensitively but the path exactly", () => {
    expect(
      applyMirrorRule({
        url: "HTTPS://GitHub.com:443/ggerganov/whisper.cpp/releases/download/a",
        rule: rule(),
      }),
    ).toBeDefined();
    expect(
      applyMirrorRule({
        url: "https://github.com/Ggerganov/whisper.cpp/releases/download/a",
        rule: rule(),
      }),
    ).toBeUndefined();
    expect(
      applyMirrorRule({
        url: "http://github.com/ggerganov/whisper.cpp/releases/download/a",
        rule: rule(),
      }),
    ).toBeUndefined();
  });

  it("tolerates trailing slashes on either prefix and an origin-only match", () => {
    expect(
      applyMirrorRule({
        url: "https://huggingface.co/ggml/resolve/main/m.bin",
        rule: rule({
          match: "https://huggingface.co/",
          replaceWith: "https://nexus.corp.example/repository/hf/",
        }),
      }),
    ).toBe("https://nexus.corp.example/repository/hf/ggml/resolve/main/m.bin");
  });

  it("never matches an invalid or non-http prefix", () => {
    expect(
      applyMirrorRule({ url: "https://a/b", rule: rule({ match: "ftp://a" }) }),
    ).toBeUndefined();
    expect(applyMirrorRule({ url: "not a url", rule: rule() })).toBeUndefined();
  });
});

describe("planCandidates", () => {
  const url =
    "https://github.com/ggerganov/whisper.cpp/releases/download/v1/m.bin";

  it("uses the first enabled matching rule, in order", () => {
    const plan = planCandidates({
      url,
      allowDirectFallback: true,
      rules: [
        rule({ id: "off", enabled: false, replaceWith: "https://off.example" }),
        rule({ id: "first", replaceWith: "https://one.example/p" }),
        rule({ id: "second", replaceWith: "https://two.example/p" }),
      ],
    });
    expect(plan).toEqual([
      { url: "https://one.example/p/v1/m.bin", ruleId: "first", direct: false },
      { url, ruleId: undefined, direct: true },
    ]);
  });

  it("drops the upstream URL when direct fallback is off", () => {
    const plan = planCandidates({
      url,
      allowDirectFallback: false,
      rules: [rule()],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]?.direct).toBe(false);
  });

  it("goes direct when no rule matches, whatever the fallback setting", () => {
    expect(
      planCandidates({
        url: "https://other.example/x",
        allowDirectFallback: false,
        rules: [rule()],
      }),
    ).toEqual([
      { url: "https://other.example/x", ruleId: undefined, direct: true },
    ]);
  });
});

describe("sameOrigin", () => {
  it("is true only for the same scheme, host and port", () => {
    expect(
      sameOrigin({ a: "https://a.example/x", b: "https://a.example/y" }),
    ).toBe(true);
    expect(
      sameOrigin({ a: "https://a.example", b: "https://cdn.example" }),
    ).toBe(false);
    expect(sameOrigin({ a: "https://a.example", b: "http://a.example" })).toBe(
      false,
    );
    expect(sameOrigin({ a: "bad", b: "https://a.example" })).toBe(false);
  });
});
