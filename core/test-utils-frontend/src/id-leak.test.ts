import { describe, expect, it } from "bun:test";
import { describeIdLeaks, findIdLeaks, findUuids } from "./id-leak";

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
