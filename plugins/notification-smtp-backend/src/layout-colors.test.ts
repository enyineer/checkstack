import { describe, expect, it } from "bun:test";
import { EMAIL_COLORS } from "@checkstack/backend-api";
import {
  DEFAULT_PRIMARY_COLOR,
  LEGACY_DEFAULT_PRIMARY_COLOR,
  resolvePrimaryColor,
} from "./layout-colors";

describe("SMTP layout colours", () => {
  it("defaults the CTA colour to Porcelain ink", () => {
    expect(DEFAULT_PRIMARY_COLOR).toBe(EMAIL_COLORS.ink);
  });

  it("treats unset and the legacy blue default as not customised", () => {
    expect(resolvePrimaryColor({})).toBeUndefined();
    expect(
      resolvePrimaryColor({ primaryColor: LEGACY_DEFAULT_PRIMARY_COLOR }),
    ).toBeUndefined();
    expect(resolvePrimaryColor({ primaryColor: "#3B82F6" })).toBeUndefined();
  });

  it("passes an admin's own brand colour through", () => {
    expect(resolvePrimaryColor({ primaryColor: "#7c3aed" })).toBe("#7c3aed");
    expect(resolvePrimaryColor({ primaryColor: DEFAULT_PRIMARY_COLOR })).toBe(
      EMAIL_COLORS.ink,
    );
  });
});
