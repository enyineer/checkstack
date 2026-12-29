import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { MemoryRouter } from "react-router";
import { ChatMessageRow } from "./ChatMessageRow";

describe("ChatMessageRow", () => {
  afterEach(cleanup);

  it("never requests an image an answer names, and offers it as a link", () => {
    const { container, getByRole } = render(
      <MemoryRouter>
        <ChatMessageRow
          message={{
            id: "m1",
            role: "assistant",
            text: "",
            parts: [{ kind: "text", text: "Done ![chart](https://images.example/c.png?d=1)" }],
            streaming: false,
          }}
          toolTitles={{}}
          onDecision={() => {}}
          onAnswer={() => {}}
          busy={false}
          compact={false}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(getByRole("link", { name: "Image: chart" })).toBeTruthy();
  });
});
