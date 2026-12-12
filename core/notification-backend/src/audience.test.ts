import { describe, expect, it } from "bun:test";
import { affectedResourceIds } from "./audience";

describe("affectedResourceIds", () => {
  const about = [
    {
      targetTypeId: "widget.part",
      resourceKey: "p1",
      parents: [{ targetTypeId: "widget.box", resourceKey: "b1" }],
    },
    { targetTypeId: "widget.box", resourceKey: "b1" },
  ];

  it("prefers subjects of the sink's type", () => {
    expect(
      affectedResourceIds({
        resourceType: "widget.box",
        affected: { subjects: [{ kind: "widget.box", id: "b9" }, { kind: "other", id: "o" }], about },
      }),
    ).toEqual(["b9"]);
  });

  it("falls back to the resources and parents it is about, de-duplicated", () => {
    expect(affectedResourceIds({ resourceType: "widget.box", affected: { about } })).toEqual(["b1"]);
    expect(affectedResourceIds({ resourceType: "widget.part", affected: { about } })).toEqual(["p1"]);
    expect(affectedResourceIds({ resourceType: "none", affected: { about } })).toEqual([]);
  });
});
