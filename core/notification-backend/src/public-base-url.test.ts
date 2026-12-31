import { describe, expect, it } from "bun:test";
import { publicBaseUrl } from "./public-base-url";

describe("publicBaseUrl", () => {
  it("uses BASE_URL, the variable every deployment sets", () => {
    expect(publicBaseUrl({ env: { BASE_URL: "https://status.example.com" } })).toBe(
      "https://status.example.com",
    );
  });

  it("ignores the frontend build variable VITE_API_BASE_URL", () => {
    expect(
      publicBaseUrl({
        env: { BASE_URL: "https://status.example.com", VITE_API_BASE_URL: "http://localhost:3000" },
      }),
    ).toBe("https://status.example.com");
  });

  it("drops a trailing slash so paths join cleanly", () => {
    expect(publicBaseUrl({ env: { BASE_URL: "https://status.example.com/" } })).toBe(
      "https://status.example.com",
    );
  });

  it("falls back to the local default when BASE_URL is unset or blank", () => {
    expect(publicBaseUrl({ env: {} })).toBe("http://localhost:3000");
    expect(publicBaseUrl({ env: { BASE_URL: "  " } })).toBe("http://localhost:3000");
  });
});
