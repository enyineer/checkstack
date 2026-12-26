import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fieldIdChain, fieldIdForPath, findFieldElement, focusField } from "./field-element";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("field ids", () => {
  it("builds the id of a nested field from its path", () => {
    expect(fieldIdForPath({ path: "steps.2.url" })).toBe("field-steps[2].url");
    expect(fieldIdForPath({ idPrefix: "p", path: "target" })).toBe("p-target");
  });

  it("lists the fields around a nested one, deepest first", () => {
    expect(fieldIdChain({ id: "p-list[0].name" })).toEqual(["p-list[0].name", "p-list[0]", "p-list"]);
    expect(fieldIdChain({ id: "p-target" })).toEqual(["p-target"]);
  });
});

describe("findFieldElement", () => {
  it("finds the field, else the nearest one around it, else its row", () => {
    document.body.innerHTML = '<div data-field="p-list"><div id="p-list[0]"><input id="p-list[0].name"></div></div>';
    expect(findFieldElement({ id: "p-list[0].name" })?.tagName).toBe("INPUT");
    expect(findFieldElement({ id: "p-list[0].other" })?.id).toBe("p-list[0]");
    expect(findFieldElement({ id: "p-list[7].name" })?.dataset.field).toBe("p-list");
    expect(findFieldElement({ id: "q-missing" })).toBeUndefined();
  });

  it("puts the focus in the first input of a group", () => {
    document.body.innerHTML = '<div id="g" tabindex="-1"><button id="b"></button></div>';
    focusField({ element: document.querySelector<HTMLElement>("#g")! });
    expect(document.activeElement?.id).toBe("b");
  });
});
