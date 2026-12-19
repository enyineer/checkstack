import { describe, expect, it } from "bun:test";
import { parseCurl, tokenizeShell } from "./curl-import";
import { requestStepSchema } from "./flow-model";

function parseOk(command: string) {
  const result = parseCurl({ command });
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("tokenizeShell", () => {
  it("honours single, double and ANSI-C quotes and line continuations", () => {
    expect(
      tokenizeShell({ command: `curl -H 'a: b c' "x \\"y\\"" $'t\\tab' \\\n  z` }),
    ).toEqual(["curl", "-H", "a: b c", 'x "y"', "t\tab", "z"]);
  });

  it("reports an unterminated quote", () => {
    expect(tokenizeShell({ command: "curl 'oops" })).toEqual({
      error: "Unterminated single quote.",
    });
  });
});

describe("parseCurl", () => {
  it("parses a plain GET", () => {
    const { step } = parseOk("curl https://example.com/health");
    expect(step.method).toBe("GET");
    expect(step.url).toBe("https://example.com/health");
    expect(step.headers).toBeUndefined();
    expect(step.body).toBeUndefined();
  });

  it("defaults to POST with a body and the urlencoded content type", () => {
    const { step } = parseOk("curl https://x.test/login -d 'user=a&pass=b'");
    expect(step.method).toBe("POST");
    expect(step.body).toBe("user=a&pass=b");
    expect(step.headers).toContainEqual({
      name: "Content-Type",
      value: "application/x-www-form-urlencoded",
    });
  });

  it("keeps an explicit method and headers, including a glued -XPUT", () => {
    const { step } = parseOk(
      `curl -XPUT -H 'Content-Type: application/json' -H "X-Key: abc" https://x.test/r --data-raw '{"a":1}'`,
    );
    expect(step.method).toBe("PUT");
    expect(step.body).toBe('{"a":1}');
    expect(step.headers).toEqual([
      { name: "Content-Type", value: "application/json" },
      { name: "X-Key", value: "abc" },
    ]);
  });

  it("joins repeated -d and encodes --data-urlencode", () => {
    const { step } = parseOk(
      "curl https://x.test -d a=1 -d b=2 --data-urlencode 'q=a b&c'",
    );
    expect(step.body).toBe("a=1&b=2&q=a%20b%26c");
  });

  it("--json sets POST, body and JSON headers", () => {
    const { step } = parseOk(`curl --json '{"x":1}' https://x.test/api`);
    expect(step.method).toBe("POST");
    expect(step.body).toBe('{"x":1}');
    expect(step.headers).toContainEqual({ name: "Content-Type", value: "application/json" });
    expect(step.headers).toContainEqual({ name: "Accept", value: "application/json" });
  });

  it("turns -u into a Basic Authorization header", () => {
    const { step } = parseOk("curl -u alice:s3cret https://x.test");
    expect(step.headers).toEqual([
      { name: "Authorization", value: `Basic ${btoa("alice:s3cret")}` },
    ]);
  });

  it("imports -b cookies as a Cookie header and warns on a cookie file", () => {
    expect(parseOk("curl -b 'a=1; b=2' https://x.test").step.headers).toEqual([
      { name: "Cookie", value: "a=1; b=2" },
    ]);
    expect(parseOk("curl -b jar.txt https://x.test").warnings.join(" ")).toContain(
      "Cookie file",
    );
  });

  it("warns on -k and does not import it", () => {
    const { warnings } = parseOk("curl -k https://x.test");
    expect(warnings.join(" ")).toContain("-k");
  });

  it("handles combined flags, -I and -G", () => {
    expect(parseOk("curl -sSLI https://x.test").step.method).toBe("HEAD");
    const { step } = parseOk("curl -G https://x.test/s -d q=1");
    expect(step.method).toBe("GET");
    expect(step.url).toBe("https://x.test/s?q=1");
    expect(step.body).toBeUndefined();
  });

  it("adds a scheme to a bare host and accepts --url and a pasted prompt", () => {
    expect(parseOk("$ curl example.com/a").step.url).toBe("http://example.com/a");
    expect(parseOk("curl --url https://x.test/b").step.url).toBe("https://x.test/b");
  });

  it("warns about -F and unsupported file bodies", () => {
    expect(parseOk("curl -F a=b https://x.test").warnings.join(" ")).toContain("-F");
    expect(parseOk("curl -d @body.json https://x.test").warnings.join(" ")).toContain(
      "body.json",
    );
  });

  it("rejects non-curl input, an empty command and a missing URL", () => {
    expect(parseCurl({ command: "wget https://x.test" }).ok).toBe(false);
    expect(parseCurl({ command: "" }).ok).toBe(false);
    expect(parseCurl({ command: "curl -X GET" }).ok).toBe(false);
  });

  it("produces a step the flow schema accepts, with a derived id", () => {
    const { step } = parseOk("curl -X POST https://x.test/api/v1/login -d a=1");
    expect(step.id).toBe("post_api_v1_login");
    expect(requestStepSchema.safeParse(step).success).toBe(true);
  });
});
