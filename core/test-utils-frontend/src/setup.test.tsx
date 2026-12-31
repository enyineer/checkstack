import "./setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";

describe("a failed assertion on an element", () => {
  it("prints its markup, not the React tree and the document behind it", () => {
    const { container } = render(
      <div>
        <h1>Report incident</h1>
        {Array.from({ length: 50 }, (_, index) => (
          <p key={index} onClick={() => {}}>
            {index}
          </p>
        ))}
      </div>,
    );

    let message = "";
    try {
      expect(container.querySelector("h1")).toBeNull();
    } catch (error) {
      message = String(error);
    }

    expect(message).toContain("<h1>Report incident</h1>");
    // It used to be 250 MB, and `waitFor` builds it on every attempt.
    expect(message.length).toBeLessThan(2000);
  });
});
