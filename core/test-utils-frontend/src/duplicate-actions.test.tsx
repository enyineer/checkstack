import "./setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  findDuplicateActions,
  expectNoDuplicateActions,
} from "./duplicate-actions";

afterEach(() => cleanup());

describe("findDuplicateActions", () => {
  it("flags two controls with the same name in one landmark", () => {
    const view = render(
      <main>
        <header>
          <button type="button">Report incident</button>
        </header>
        <div>
          <button type="button">Report incident</button>
        </div>
      </main>,
    );
    expect(findDuplicateActions(view.container)).toEqual([
      { kind: "name", value: "report incident", landmark: "main" },
    ]);
    expect(() => expectNoDuplicateActions(view.container)).toThrow(
      /Duplicate actions/,
    );
  });

  it("flags a link and a button that share an href (INC-1 and Open INC-1)", () => {
    const view = render(
      <section>
        <a href="/incidents/1">INC-1</a>
        <a href="/incidents/1">Open INC-1</a>
      </section>,
    );
    expect(findDuplicateActions(view.container)).toEqual([
      { kind: "href", value: "/incidents/1", landmark: "section" },
    ]);
  });

  it("compares per landmark: the same name in two rows is fine", () => {
    const view = render(
      <table>
        <tbody>
          <tr>
            <td>
              <button type="button">Delete</button>
            </td>
          </tr>
          <tr>
            <td>
              <button type="button">Delete</button>
            </td>
          </tr>
        </tbody>
      </table>,
    );
    expect(findDuplicateActions(view.container)).toEqual([]);
  });

  it("ignores hidden and disabled controls", () => {
    const view = render(
      <main>
        <button type="button">Add</button>
        <button type="button" hidden>
          Add
        </button>
        <button type="button" disabled>
          Add
        </button>
      </main>,
    );
    expect(findDuplicateActions(view.container)).toEqual([]);
  });
});
