import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { misalignedControlRows } from "./control-rows";

/** Happy DOM lays nothing out: each element says where it stands. */
function place({ id, top, left, height }: { id: string; top: number; left: number; height: number }) {
  const element = document.querySelector<HTMLElement>(`#${id}`);
  if (!element) throw new Error(`no #${id}`);
  element.getBoundingClientRect = () => new DOMRect(left, top, 200, height);
  element.checkVisibility = () => true;
}

const GRID = `
  <div style="display: grid">
    <div id="a"><label id="a-label">Name</label><input id="a-input" aria-label="Name" /></div>
    <div id="b"><label id="b-label">Group</label><p>Sorts the list.</p><input id="b-input" aria-label="Group" /></div>
  </div>`;

function layOut({ secondInputTop, secondCellLeft = 220, secondCellTop = 0 }: {
  secondInputTop: number;
  secondCellLeft?: number;
  secondCellTop?: number;
}) {
  document.body.innerHTML = GRID;
  place({ id: "a", top: 0, left: 0, height: 60 });
  place({ id: "a-label", top: 0, left: 0, height: 20 });
  place({ id: "b-label", top: secondCellTop, left: secondCellLeft, height: 20 });
  place({ id: "a-input", top: 24, left: 0, height: 32 });
  place({ id: "b", top: secondCellTop, left: secondCellLeft, height: 80 });
  place({ id: "b-input", top: secondInputTop, left: secondCellLeft, height: 32 });
}

describe("misalignedControlRows in a grid", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("names two fields of one grid row whose controls are not on one line", () => {
    layOut({ secondInputTop: 42 });
    expect(misalignedControlRows()).toEqual(['"Name" and "Group" are 18.0px apart']);
  });

  it("accepts fields on one line", () => {
    layOut({ secondInputTop: 24 });
    expect(misalignedControlRows()).toEqual([]);
  });

  it("leaves cards side by side alone: their field stands below text of their own", () => {
    layOut({ secondInputTop: 129 });
    place({ id: "b", top: 0, left: 220, height: 200 });
    place({ id: "b-label", top: 105, left: 220, height: 20 });
    expect(misalignedControlRows()).toEqual([]);
  });

  it("leaves fields below each other alone", () => {
    layOut({ secondInputTop: 124, secondCellLeft: 0, secondCellTop: 100 });
    expect(misalignedControlRows()).toEqual([]);
  });
});
