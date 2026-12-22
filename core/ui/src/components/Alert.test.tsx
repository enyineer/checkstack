import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Info } from "lucide-react";
import { Alert, AlertContent, AlertIcon } from "./Alert";

afterEach(cleanup);

const row = (container: HTMLElement) =>
  container.querySelector("[role=alert] > div")!;

describe("Alert layout", () => {
  test("a sentence with inline elements stays one block, not one column per node", () => {
    const { container } = render(
      <Alert variant="warning">
        The <code>--flag</code> option is required. <a href="/docs">Learn more</a>.
      </Alert>,
    );
    expect(row(container).children).toHaveLength(1);
    expect(row(container).textContent).toBe(
      "The --flag option is required. Learn more.",
    );
  });

  test("an icon before direct text keeps its own column", () => {
    const { container } = render(
      <Alert>
        <AlertIcon>
          <Info />
        </AlertIcon>
        Text with <strong>emphasis</strong>.
      </Alert>,
    );
    expect(row(container).children).toHaveLength(2);
    expect(row(container).children[1].textContent).toBe("Text with emphasis.");
  });

  test("composed children keep their own layout", () => {
    const { container } = render(
      <Alert>
        <AlertContent>Body</AlertContent>
        <button type="button">Act</button>
      </Alert>,
    );
    expect(row(container).children).toHaveLength(2);
  });
});
