import { describe, expect, it } from "bun:test";
import {
  definitionIdPattern,
  describeIdLeaks,
  findIdLeaks,
  findUuids,
} from "./id-leak";
import { shippedPluginIds } from "./plugin-ids";

describe("findUuids", () => {
  it("finds UUIDs of any case and ignores other ids", () => {
    expect(
      findUuids({
        text: "a 4F0C8A52-6d0b-4c7e-9a43-2f5b1c8d9e10 b 123e4567-e89b-12d3-a456-426614174000",
      }),
    ).toHaveLength(2);
    expect(findUuids({ text: "INC-12 and healthcheck-http and 12345678" })).toEqual(
      [],
    );
  });
});

describe("findIdLeaks", () => {
  it("skips a closed page without evaluating", async () => {
    const never = async () => {
      throw new Error("must not evaluate");
    };
    const closed = { isClosed: () => true, url: () => "http://x", evaluate: never };
    expect(await findIdLeaks({ page: closed })).toEqual([]);
  });
});

describe("describeIdLeaks", () => {
  it("names the id, the element path and the escape hatch", () => {
    const message = describeIdLeaks({
      leaks: [
        { id: "u-1", where: "text", text: "Owner u-1", path: "main > p" },
      ],
    });
    expect(message).toContain("u-1 in text of main > p");
    expect(message).toContain("IdText");
  });
});

describe("definitionIdPattern", () => {
  const source = definitionIdPattern({
    pluginIds: ["metricstream", "healthcheck-http", "catalog"],
  });
  const matches = (text: string) => text.match(new RegExp(source ?? "", "g")) ?? [];

  it("is undefined without plugin ids", () => {
    expect(definitionIdPattern({ pluginIds: [] })).toBeUndefined();
  });

  it("ignores a domain-qualified key such as an entity annotation", () => {
    const withBackstage = definitionIdPattern({ pluginIds: ["backstage", "catalog"] });
    const found = (text: string) => text.match(new RegExp(withBackstage ?? "", "g")) ?? [];
    expect(found("backstage.io/oidc-sub")).toEqual([]);
    expect(found("catalog.example/path")).toEqual([]);
    expect(found("Kind catalog.system opened")).toEqual(["catalog.system"]);
  });

  it("matches a leaked plugin-defined id", () => {
    expect(matches("Kind metricstream.metric-window opened")).toEqual([
      "metricstream.metric-window",
    ]);
    expect(matches("Collector healthcheck-http.http failed")).toEqual([
      "healthcheck-http.http",
    ]);
    expect(matches("catalog.system")).toEqual(["catalog.system"]);
  });

  it("ignores prose, domains, files, paths and unrelated dotted words", () => {
    expect(matches("See catalog.example.com for details")).toEqual([]);
    expect(matches("Open catalog.json")).toEqual([]);
    expect(matches("https://host/catalog.system")).toEqual([]);
    expect(matches("user@catalog.system")).toEqual([]);
    expect(matches("Catalog. Systems are listed")).toEqual([]);
    expect(matches("other.thing and v1.2")).toEqual([]);
  });
});

describe("shippedPluginIds", () => {
  it("reads the ids of the plugins in this checkout", () => {
    const ids = shippedPluginIds({ root: new URL("../../..", import.meta.url).pathname });
    expect(ids).toContain("catalog");
    expect(ids).toContain("metricstream");
    expect(ids.length).toBeGreaterThan(30);
  });
});

describe("findIdLeaks with plugin ids", () => {
  it("passes the plugin-defined pattern to the page scan", async () => {
    let received: { pattern: string; definitionPattern?: string } | undefined;
    const page = {
      isClosed: () => false,
      url: () => "http://x",
      evaluate: async (_fn: unknown, arg: { pattern: string; definitionPattern?: string }) => {
        received = arg;
        return [];
      },
    };
    await findIdLeaks({ page: page as never, pluginIds: ["metricstream"] });
    expect(received?.definitionPattern).toContain("metricstream");
    await findIdLeaks({ page: page as never });
    expect(received?.definitionPattern).toBeUndefined();
  });
});
