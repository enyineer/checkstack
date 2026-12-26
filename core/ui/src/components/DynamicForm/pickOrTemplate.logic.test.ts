import { describe, expect, it } from "bun:test";
import { pickOrTemplateMode } from "./pickOrTemplate.logic";

const options = [{ value: "sys-1" }, { value: "sys-2" }];

describe("pickOrTemplateMode", () => {
  it("shows the picker for an empty or known value", () => {
    expect(pickOrTemplateMode({ value: "", options, loadFailed: false, userChoice: undefined })).toBe("pick");
    expect(pickOrTemplateMode({ value: "sys-1", options, loadFailed: false, userChoice: undefined })).toBe("pick");
  });

  it("shows the template input for a template value", () => {
    expect(
      pickOrTemplateMode({ value: "{{ trigger.payload.systemId }}", options, loadFailed: false, userChoice: undefined }),
    ).toBe("template");
  });

  it("shows an unknown id as-is instead of an empty picker (once options loaded)", () => {
    expect(pickOrTemplateMode({ value: "deleted-sys", options, loadFailed: false, userChoice: undefined })).toBe("template");
    expect(pickOrTemplateMode({ value: "deleted-sys", options: undefined, loadFailed: false, userChoice: undefined })).toBe("pick");
  });

  it("falls back to the template input when the list cannot load, even against the user's choice", () => {
    expect(pickOrTemplateMode({ value: "", options: [], loadFailed: true, userChoice: false })).toBe("template");
  });

  it("honors the operator's toggle", () => {
    expect(pickOrTemplateMode({ value: "sys-1", options, loadFailed: false, userChoice: true })).toBe("template");
    expect(pickOrTemplateMode({ value: "{{ x }}", options, loadFailed: false, userChoice: false })).toBe("pick");
  });
});
