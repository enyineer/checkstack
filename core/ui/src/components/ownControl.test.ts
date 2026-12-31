import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { isOwnControl } from "./ownControl";

const mount = (html: string): HTMLElement => {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host.firstElementChild as HTMLElement;
};

describe("isOwnControl", () => {
  it("is true for a control inside the container, false for the container and plain text", () => {
    const row = mount(
      `<div role="button"><span id="t">t</span><a id="l" href="/x"><i id="i">i</i></a><input id="c"/></div>`,
    );
    const at = (id: string) => ({
      target: row.querySelector(`#${id}`),
      currentTarget: row,
    });
    expect(isOwnControl({ event: at("t") })).toBe(false);
    expect(isOwnControl({ event: at("i") })).toBe(true);
    expect(isOwnControl({ event: at("c") })).toBe(true);
    expect(isOwnControl({ event: { target: row, currentTarget: row } })).toBe(
      false,
    );
    // A portal'd node (outside the container's DOM) is someone else's.
    const portal = mount(`<div id="p"><span id="x">x</span></div>`);
    expect(
      isOwnControl({
        event: { target: portal.querySelector("#x"), currentTarget: row },
      }),
    ).toBe(true);
  });
});
