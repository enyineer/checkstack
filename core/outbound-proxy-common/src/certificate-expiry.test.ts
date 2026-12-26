import { describe, expect, it } from "bun:test";
import { classifyCertificateValidity } from "./certificate-expiry";

const now = new Date("2026-06-01T00:00:00Z");
const day = 86_400_000;
const at = (offsetDays: number) => new Date(now.getTime() + offsetDays * day);

describe("classifyCertificateValidity", () => {
  it("is valid well before expiry", () => {
    expect(
      classifyCertificateValidity({
        notBefore: at(-100),
        notAfter: at(200),
        now,
      }),
    ).toEqual({ validity: "valid", daysRemaining: 200 });
  });

  it("flags expiring-soon at and inside the 30 day window", () => {
    expect(
      classifyCertificateValidity({
        notBefore: at(-100),
        notAfter: at(30),
        now,
      }).validity,
    ).toBe("expiring-soon");
    expect(
      classifyCertificateValidity({
        notBefore: at(-100),
        notAfter: at(31),
        now,
      }).validity,
    ).toBe("valid");
    expect(
      classifyCertificateValidity({
        notBefore: at(-100),
        notAfter: at(5),
        now,
        warningDays: 3,
      }).validity,
    ).toBe("valid");
  });

  it("flags expired (negative days) and not-yet-valid", () => {
    expect(
      classifyCertificateValidity({
        notBefore: at(-100),
        notAfter: at(-2),
        now,
      }),
    ).toEqual({ validity: "expired", daysRemaining: -2 });
    expect(
      classifyCertificateValidity({ notBefore: at(1), notAfter: at(100), now })
        .validity,
    ).toBe("not-yet-valid");
  });
});
