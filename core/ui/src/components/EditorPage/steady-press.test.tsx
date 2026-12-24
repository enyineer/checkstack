import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { steadyPress } from "./steady-press";

afterEach(() => cleanup());

const setup = () => {
  const onClick = mock(() => {});
  const view = render(
    <div>
      <button type="button" onPointerDown={steadyPress} onClick={onClick}>
        Create
      </button>
      <p>Below</p>
    </div>,
  );
  return { onClick, button: view.getByRole("button"), below: view.getByText("Below") };
};
const at = (x: number, y: number) => ({ button: 0, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y });

describe("steadyPress", () => {
  it("still clicks when the button moved away under a pointer that stood still", () => {
    const { onClick, button, below } = setup();
    fireEvent.pointerDown(button, at(10, 10));
    fireEvent.pointerUp(below, at(10, 11));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("leaves a normal click to the browser, so that it counts once", () => {
    const { onClick, button } = setup();
    fireEvent.pointerDown(button, at(10, 10));
    fireEvent.pointerUp(button, at(10, 10));
    expect(onClick).toHaveBeenCalledTimes(0);
  });

  it("does nothing when the person drags off the button to call the press off", () => {
    const { onClick, button, below } = setup();
    fireEvent.pointerDown(button, at(10, 10));
    fireEvent.pointerUp(below, at(10, 60));
    expect(onClick).toHaveBeenCalledTimes(0);
  });
});
