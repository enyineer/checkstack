import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { FacetSearch, matchingOptions } from "./FacetSearch";

afterEach(() => cleanup());

const options = [
  { value: "http", label: "Website or API" },
  { value: "elastic", label: "Website or API (Elasticsearch)" },
  { value: "tcp", label: "TCP port" },
];

describe("matchingOptions", () => {
  it("matches every word, in any order and case", () => {
    expect(matchingOptions({ options, query: "elastic API" }).map((option) => option.value)).toEqual(["elastic"]);
    expect(matchingOptions({ options, query: " " })).toHaveLength(3);
    expect(matchingOptions({ options, query: "ftp" })).toEqual([]);
  });
});

describe("FacetSearch", () => {
  const open = (onSelect: (value: string) => void = () => {}) => {
    const view = render(
      <FacetSearch
        name="Filter by type"
        any={{ value: "all", label: "Any type" }}
        options={options}
        selected="tcp"
        onSelect={onSelect}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Filter by type: TCP port" }));
    return view;
  };

  const search = (view: ReturnType<typeof open>, value: string) => {
    const input = view.getByRole("combobox");
    fireEvent.input(input, { target: { value } });
    // The field has the focus, where React in the test DOM reads the value on key up.
    fireEvent.keyUp(input);
  };

  it("offers everything first, then what the search finds", () => {
    const view = open();
    expect(view.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Any type",
      ...options.map((option) => option.label),
    ]);
    search(view, "elastic");
    expect(view.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Website or API (Elasticsearch)",
    ]);
    search(view, "ftp");
    expect(view.getByText("Nothing matches “ftp”.")).toBeDefined();
  });

  it("picks with the keyboard", () => {
    const onSelect = mock((_value: string) => {});
    const view = open(onSelect);
    const input = view.getByRole("combobox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect.mock.calls).toEqual([["http"]]);
  });
});
