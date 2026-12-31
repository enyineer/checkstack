import { describe, it, expect } from "bun:test";
import { smtpConfigSchemaV1, smtpLayoutConfigSchemaV1 } from "./index";
describe("notification-smtp-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(smtpConfigSchemaV1.safeParse({ host: "smtp.example.com", port: 587, secure: false, fromAddress: "a@example.com" }).success).toBe(true);
  });
  it("admin rejects port 0", () => {
    expect(smtpConfigSchemaV1.safeParse({ port: 0 }).success).toBe(false);
  });
  it("admin rejects port 65536", () => {
    expect(smtpConfigSchemaV1.safeParse({ port: 65536 }).success).toBe(false);
  });
  it("admin rejects a fractional port", () => {
    expect(smtpConfigSchemaV1.safeParse({ port: 25.5 }).success).toBe(false);
  });
  it("admin rejects an oversized host", () => {
    expect(smtpConfigSchemaV1.safeParse({ host: "x".repeat(254) }).success).toBe(false);
  });
  it("layout accepts a valid config", () => {
    expect(smtpLayoutConfigSchemaV1.safeParse({ logoUrl: "https://example.com/l.png", footerText: "hi" }).success).toBe(true);
  });
  it("layout rejects an oversized logo url", () => {
    expect(smtpLayoutConfigSchemaV1.safeParse({ logoUrl: `https://${"x".repeat(2100)}.com` }).success).toBe(false);
  });
  it("layout rejects an oversized footer", () => {
    expect(smtpLayoutConfigSchemaV1.safeParse({ footerText: "x".repeat(1001) }).success).toBe(false);
  });
});
