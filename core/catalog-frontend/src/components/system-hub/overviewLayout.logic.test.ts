import { describe, expect, it } from "bun:test";
import { fullWidthCards } from "./overviewLayout.logic";

const card = (id: string, width: "full" | "half" = "half") => ({ id, width });
const widths = (cards: ReturnType<typeof card>[], hidden: string[] = []) =>
  [
    ...fullWidthCards({
      cards,
      rendered: new Set(cards.map((c) => c.id).filter((id) => !hidden.includes(id))),
    }),
  ].toSorted();

describe("fullWidthCards", () => {
  it("leaves pairs of half cards side by side", () => {
    expect(widths([card("wide", "full"), card("a"), card("b")])).toEqual(["wide"]);
  });

  it("stretches a last half card that stands alone", () => {
    expect(widths([card("a"), card("b"), card("c")])).toEqual(["c"]);
  });

  it("stretches a half card before a wide one", () => {
    expect(widths([card("a"), card("wide", "full"), card("b"), card("c")])).toEqual(["a", "wide"]);
  });

  it("counts only the cards that rendered something", () => {
    expect(widths([card("a"), card("b")], ["b"])).toEqual(["a"]);
    expect(widths([card("a"), card("wide", "full"), card("b")], ["wide"])).toEqual(["wide"]);
  });
});
