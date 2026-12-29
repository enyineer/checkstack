import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useSaveShortcut } from "./EditorPage";

function Editor({ pending, onSave }: { pending: boolean; onSave: () => void }) {
  useSaveShortcut({ onSave, pending });
  return null;
}

/** Whether the browser may still act on the key (open its own save dialog). */
const pressSave = (init: { repeat?: boolean } = {}) =>
  fireEvent.keyDown(globalThis.document.body, { key: "s", ctrlKey: true, ...init });

describe("useSaveShortcut", () => {
  afterEach(cleanup);

  it("saves once for a key that is held down", () => {
    let saves = 0;
    render(<Editor pending={false} onSave={() => saves++} />);
    expect(pressSave()).toBe(false);
    expect(pressSave({ repeat: true })).toBe(false);
    expect(pressSave({ repeat: true })).toBe(false);
    expect(saves).toBe(1);
  });

  it("does not save again while a save is running", () => {
    let saves = 0;
    const onSave = () => saves++;
    const { rerender } = render(<Editor pending={false} onSave={onSave} />);
    pressSave();
    rerender(<Editor pending onSave={onSave} />);
    expect(pressSave()).toBe(false);
    expect(saves).toBe(1);
    rerender(<Editor pending={false} onSave={onSave} />);
    pressSave();
    expect(saves).toBe(2);
  });
});
