import { describe, expect, test } from "bun:test";
import { renderNpmrc } from "./npmrc";

describe("renderNpmrc", () => {
  test("renders the default registry without auth when no token", () => {
    expect(
      renderNpmrc({
        registryUrl: "https://registry.npmjs.org/",
        scopedRegistries: [],
        authToken: "",
      }),
    ).toBe("registry=https://registry.npmjs.org/\n");
  });

  test("gives each registry its own token only", () => {
    expect(
      renderNpmrc({
        registryUrl: "https://npm.acme.com/npm/",
        authToken: "MAIN",
        scopedRegistries: [
          { scope: "@open", registryUrl: "https://other.example/" },
          {
            scope: "@acme",
            registryUrl: "https://pkg.acme.com/",
            authToken: "ACME",
          },
        ],
      }).split("\n"),
    ).toEqual([
      "registry=https://npm.acme.com/npm/",
      "//npm.acme.com/npm/:_authToken=MAIN",
      "@open:registry=https://other.example/",
      "@acme:registry=https://pkg.acme.com/",
      "//pkg.acme.com/:_authToken=ACME",
      "",
    ]);
  });

  test("refuses a stored value that would read a variable or add a line", () => {
    for (const authToken of ["${HOME}", "x\nregistry=https://b.example/"]) {
      expect(() =>
        renderNpmrc({
          registryUrl: "https://registry.npmjs.org/",
          scopedRegistries: [],
          authToken,
        }),
      ).toThrow(/registry token contains/);
    }
  });
});
