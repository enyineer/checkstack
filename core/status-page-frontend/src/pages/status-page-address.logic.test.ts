import { describe, expect, test } from "bun:test";
import { statusPageAddress } from "./status-page-address.logic";

describe("statusPageAddress", () => {
  test("joins the origin and the public path", () => {
    expect(
      statusPageAddress({
        origin: "https://status.example.com/",
        path: "/statuspage/view/acme",
      }),
    ).toBe("https://status.example.com/statuspage/view/acme");
  });
});
