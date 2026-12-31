import { describe, expect, it } from "bun:test";
import { createRoutes } from "./routes";
import { IaNodes } from "./ia";
import {
  readSystemFilter,
  readSystemFilterName,
  systemFilterHref,
  withoutSystemFilter,
  writeSystemFilter,
} from "./system-filter";

const read = (query: string) =>
  readSystemFilter({ searchParams: new URLSearchParams(query) });

describe("readSystemFilter", () => {
  it("reads ?system= and the legacy ?systemId=, preferring ?system=", () => {
    expect(read("system=a")).toBe("a");
    expect(read("systemId=b")).toBe("b");
    expect(read("systemId=b&system=a")).toBe("a");
  });

  it("treats a missing or blank value as no filter", () => {
    expect(read("")).toBeUndefined();
    expect(read("status=enabled")).toBeUndefined();
    expect(read("system=")).toBeUndefined();
    expect(read("system=%20")).toBeUndefined();
    expect(read("system=&systemId=b")).toBe("b");
  });
});

describe("readSystemFilterName", () => {
  it("uses the passed name and falls back to the id", () => {
    expect(
      readSystemFilterName({
        searchParams: new URLSearchParams("system=s1&systemName=Checkout+API"),
        systemId: "s1",
      }),
    ).toBe("Checkout API");
    expect(
      readSystemFilterName({
        searchParams: new URLSearchParams("system=s1"),
        systemId: "s1",
      }),
    ).toBe("s1");
  });
});

describe("writeSystemFilter / withoutSystemFilter", () => {
  it("drops every spelling and keeps the other params", () => {
    expect(
      withoutSystemFilter({
        searchParams: new URLSearchParams(
          "system=s1&systemId=s1&systemName=x&status=enabled",
        ),
      }).toString(),
    ).toBe("status=enabled");
  });

  it("normalizes the legacy alias onto the canonical param", () => {
    expect(
      writeSystemFilter({
        searchParams: new URLSearchParams("systemId=old&tab=x"),
        systemId: "new",
      }).toString(),
    ).toBe("tab=x&system=new");
  });

  it("removes the filter for undefined", () => {
    expect(
      writeSystemFilter({
        searchParams: new URLSearchParams("system=s1&tab=x"),
        systemId: undefined,
      }).toString(),
    ).toBe("tab=x");
  });
});

describe("systemFilterHref", () => {
  const routes = createRoutes({
    plugin: { pluginId: "widgets" },
    routes: {
      index: {
        path: "/",
        ia: { parent: IaNodes.systems, label: "Widgets", icon: "Box" },
      },
    },
  });

  it("builds the narrowed link from the route object", () => {
    const href = systemFilterHref({
      route: routes.routes.index,
      systemId: "a b",
    });
    expect(href).toBe("/widgets?system=a+b");
    expect(
      readSystemFilter({ searchParams: new URLSearchParams(href.split("?")[1]) }),
    ).toBe("a b");
  });

  it("keeps other params of the target page", () => {
    expect(
      systemFilterHref({
        route: routes.routes.index,
        systemId: "s1",
        query: { action: "create" },
      }),
    ).toBe("/widgets?action=create&system=s1");
  });

  it("carries the system name for the filter chip", () => {
    expect(
      systemFilterHref({
        route: routes.routes.index,
        systemId: "s1",
        systemName: "Checkout API",
      }),
    ).toBe("/widgets?system=s1&systemName=Checkout+API");
  });
});
