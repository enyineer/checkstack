import { describe, expect, it } from "bun:test";
import {
  pickPublicEventDetail,
  publicEventDetailFromPath,
} from "./public-event-detail-slot";

describe("publicEventDetailFromPath", () => {
  it("reads kind and id on a custom domain and under the in-app prefix", () => {
    expect(publicEventDetailFromPath({ pathname: "/incident/abc" })).toEqual({
      kind: "incident",
      id: "abc",
    });
    expect(
      publicEventDetailFromPath({ pathname: "/statuspage/view/main/maintenance/m1/" }),
    ).toEqual({ kind: "maintenance", id: "m1" });
    expect(publicEventDetailFromPath({ pathname: "/acme-outage/x%20y" })).toEqual({
      kind: "acme-outage",
      id: "x y",
    });
  });

  it("is null for the status page itself", () => {
    expect(publicEventDetailFromPath({ pathname: "/" })).toBeNull();
    expect(publicEventDetailFromPath({ pathname: "/statuspage/view/main" })).toBeNull();
  });
});

describe("pickPublicEventDetail", () => {
  const filler = (kind: string, tag: string) => ({ metadata: { kind }, tag });
  it("finds the first contributed filler by kind", () => {
    const contributed = [
      filler("incident", "first"),
      filler("incident", "second"),
      filler("deploy", "deploy"),
    ];
    expect(pickPublicEventDetail({ contributed, kind: "incident" })?.tag).toBe("first");
    expect(pickPublicEventDetail({ contributed, kind: "deploy" })?.tag).toBe("deploy");
    expect(pickPublicEventDetail({ contributed, kind: "nope" })).toBeUndefined();
  });
});
