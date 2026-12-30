import { describe, expect, it } from "bun:test";
import { isForeignSignInRequest } from "./sign-in-origin";

const isForeign = (headers: Record<string, string>) =>
  isForeignSignInRequest({
    request: new Request("http://backend:3000/api/auth-demo/login", { method: "POST", headers }),
    baseUrl: "https://checkstack.example.com/",
  });

describe("isForeignSignInRequest", () => {
  it("accepts the login page and clients that are not a browser", () => {
    expect(isForeign({})).toBe(false);
    expect(isForeign({ origin: "https://checkstack.example.com" })).toBe(false);
    expect(
      isForeign({ origin: "https://checkstack.example.com", "sec-fetch-site": "same-origin" }),
    ).toBe(false);
  });

  it("accepts a page on the address the request itself was sent to", () => {
    expect(isForeign({ origin: "http://10.0.0.5:3000", host: "10.0.0.5:3000" })).toBe(false);
    expect(isForeign({ origin: "http://backend:3000" })).toBe(false);
  });

  it("accepts the development server, which passes requests on to the backend", () => {
    expect(isForeign({ origin: "http://localhost:5173", "sec-fetch-site": "same-origin" })).toBe(false);
  });

  it("refuses another website, another subdomain and a page that hides its origin", () => {
    expect(isForeign({ origin: "https://other.example.net", "sec-fetch-site": "cross-site" })).toBe(true);
    expect(isForeign({ origin: "https://other.example.net" })).toBe(true);
    expect(isForeign({ origin: "https://wiki.example.com", "sec-fetch-site": "same-site" })).toBe(true);
    expect(isForeign({ origin: "http://checkstack.example.com" })).toBe(true);
    expect(isForeign({ origin: "null" })).toBe(true);
    expect(isForeign({ "sec-fetch-site": "cross-site" })).toBe(true);
    expect(isForeign({ "sec-fetch-site": "same-site" })).toBe(true);
  });
});
