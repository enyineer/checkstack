import { resolveRoute } from "@checkstack/common";
import { dashboardsRoutes } from "./routes";
import { describe, expect, it } from "bun:test";
import {
  buildExploreQueryHref,
  readExploreQueryParams,
} from "./explore-query";

function paramsOf(href: string): URLSearchParams {
  return new URLSearchParams(href.slice(href.indexOf("?") + 1));
}

describe("explore query href", () => {
  it("round-trips a seed, including unicode text", () => {
    const seed = {
      dataSourceId: "logstream.logs",
      query: { streamId: "s1", mode: "events", text: "Zeitüberschreitung ✓" },
      systemId: "sys-1",
    };
    const href = buildExploreQueryHref(seed);
    expect(href.startsWith(`${resolveRoute(dashboardsRoutes.routes.explore)}?`)).toBe(true);
    expect(href).not.toContain("+");
    expect(readExploreQueryParams({ params: paramsOf(href) })).toEqual(seed);
  });

  it("returns undefined without a data source", () => {
    expect(
      readExploreQueryParams({ params: new URLSearchParams("q=abc") }),
    ).toBeUndefined();
  });

  it("falls back to an empty query for a malformed q", () => {
    expect(
      readExploreQueryParams({
        params: new URLSearchParams("ds=metricstream.metric&q=%%%not-base64"),
      }),
    ).toEqual({ dataSourceId: "metricstream.metric", query: {} });
  });

  it("ignores a q that is JSON but not an object", () => {
    const href = buildExploreQueryHref({ dataSourceId: "x", query: {} });
    const params = paramsOf(href);
    params.set("q", btoa("[1,2]"));
    expect(readExploreQueryParams({ params })?.query).toEqual({});
  });
});
