import { describe, expect, it } from "bun:test";
import { assertAllowedHost } from "@checkstack/healthcheck-backend-api";
import { createNavigationGuard, disallowedHost } from "./allowed-hosts";

describe("disallowedHost", () => {
  it("decides like the check of the other check types", () => {
    const lists = [
      ["api.example.com"],
      ["*.example.com"],
      ["API.Example.com."],
      ["10.0.0.5", "fd00::1"],
      [],
    ];
    const urls = [
      "https://api.example.com/login",
      "https://API.example.com.:8443/",
      "https://user:pw@api.example.com/",
      "https://api.example.com@other.test/",
      "https://api.example.com.other.test/",
      "https://notexample.com/",
      "https://example.com/",
      "http://10.0.0.5:8080/",
      "http://[fd00::1]:80/",
    ];
    for (const allowedHosts of lists) {
      for (const url of urls) {
        let shared = true;
        try {
          assertAllowedHost({ allowedHosts, address: url });
        } catch {
          shared = false;
        }
        expect([allowedHosts, url, disallowedHost({ url, allowedHosts }) === undefined]).toEqual([
          allowedHosts,
          url,
          shared,
        ]);
      }
    }
  });

  it("does not object to a page without a host", () => {
    expect(disallowedHost({ url: "about:blank", allowedHosts: ["x.test"] })).toBeUndefined();
  });
});

describe("createNavigationGuard", () => {
  it("keeps the first host it refused", () => {
    const guard = createNavigationGuard({ allowedHosts: ["x.test"] });
    expect(guard.admit({ url: "https://x.test/" })).toBe(true);
    expect(guard.blockedHost()).toBeUndefined();
    expect(guard.admit({ url: "https://one.test/" })).toBe(false);
    expect(guard.admit({ url: "https://two.test/" })).toBe(false);
    expect(guard.blockedHost()).toBe("one.test");
  });
});
