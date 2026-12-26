import { describe, expect, it } from "bun:test";
import {
  firstScriptLine,
  quoteInstanceValue,
  urlForInstanceName,
} from "./collector-strategy";

describe("quoteInstanceValue", () => {
  it("quotes one line and clips it", () => {
    expect(quoteInstanceValue({ value: "  SELECT 1\n FROM t " })).toBe(
      "“SELECT 1 FROM t”",
    );
    expect(quoteInstanceValue({ value: "abcdef", max: 4 })).toBe("“abc…”");
    expect(quoteInstanceValue({ value: "   " })).toBeUndefined();
    expect(quoteInstanceValue({ value: undefined })).toBeUndefined();
  });
});

describe("firstScriptLine", () => {
  it("prefers the first comment's text", () => {
    expect(
      firstScriptLine({ script: "#!/bin/sh\n# check the disk\ndf -h" }),
    ).toBe("check the disk");
    expect(
      firstScriptLine({
        script: "-- active users\nSELECT count(*) FROM users",
      }),
    ).toBe("active users");
  });

  it("else takes the first line of code, skipping imports", () => {
    expect(
      firstScriptLine({
        script: 'import os from "node:os";\n\nconst load = os.loadavg();',
      }),
    ).toBe("const load = os.loadavg();");
    expect(firstScriptLine({ script: "" })).toBeUndefined();
  });
});

describe("urlForInstanceName", () => {
  it("drops credentials and the query string", () => {
    expect(
      urlForInstanceName({ url: "https://u:p@api.test/health?token=x" }),
    ).toBe("https://api.test/health");
    expect(urlForInstanceName({ url: "https://api.test/" })).toBe(
      "https://api.test",
    );
  });

  it("keeps a template, without its query", () => {
    expect(
      urlForInstanceName({ url: "{{ environment.baseUrl }}/health?k=1" }),
    ).toBe("{{ environment.baseUrl }}/health");
  });
});
