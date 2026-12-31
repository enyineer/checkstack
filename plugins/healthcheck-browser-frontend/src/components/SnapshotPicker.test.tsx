import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { SnapshotPicker } from "./SnapshotPicker";

afterEach(() => cleanup());

function show({ touch }: { touch: boolean }) {
  const matchMedia = spyOn(globalThis, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: touch && query === "(hover: none)",
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  const view = render(
    <SnapshotPicker
      open
      onOpenChange={() => {}}
      afterLabel="after step 1"
      loading={false}
      snapshot={{ url: "https://shop.test", title: "Shop", viewport: { width: 800, height: 600 }, elements: [] }}
      screenshot={{ label: "after step 1", src: "data:image/png;base64,AA==", byteLength: 1 }}
      onRetry={() => {}}
      onPick={() => {}}
    />,
  );
  matchMedia.mockRestore();
  return view;
}

describe("SnapshotPicker", () => {
  it("tells a touch user to tap, not to move over the page", () => {
    const view = show({ touch: true });
    expect(view.getByText("Tap an element to pick it.")).toBeTruthy();
    expect(view.queryByText(/Move over/)).toBeNull();
  });

  it("tells a mouse user about the preview", () => {
    expect(show({ touch: false }).getByText(/Move over the page/)).toBeTruthy();
  });
});
