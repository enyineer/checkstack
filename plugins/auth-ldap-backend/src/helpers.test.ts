import { describe, expect, it } from "bun:test";
import {
  buildLdapSearchFilter,
  escapeLdapFilterValue,
  ldapLoginBodySchema,
} from "./helpers";

describe("escapeLdapFilterValue (RFC 4515)", () => {
  it("leaves ordinary usernames untouched", () => {
    expect(escapeLdapFilterValue("jdoe")).toBe("jdoe");
    expect(escapeLdapFilterValue("j.doe@example.com")).toBe(
      "j.doe@example.com",
    );
  });

  it("escapes every special character", () => {
    expect(escapeLdapFilterValue("*")).toBe(String.raw`\2a`);
    expect(escapeLdapFilterValue("(")).toBe(String.raw`\28`);
    expect(escapeLdapFilterValue(")")).toBe(String.raw`\29`);
    expect(escapeLdapFilterValue("\\")).toBe(String.raw`\5c`);
    expect(escapeLdapFilterValue("\0")).toBe(String.raw`\00`);
  });

  it("escapes the backslash first (no double escaping)", () => {
    expect(escapeLdapFilterValue("a\\*")).toBe(String.raw`a\5c\2a`);
  });
});

describe("buildLdapSearchFilter", () => {
  it("substitutes the escaped username", () => {
    expect(
      buildLdapSearchFilter({ template: "(uid={0})", username: "jdoe" }),
    ).toBe("(uid=jdoe)");
  });

  it("neutralizes a wildcard username", () => {
    expect(
      buildLdapSearchFilter({ template: "(uid={0})", username: "*" }),
    ).toBe(String.raw`(uid=\2a)`);
  });

  it("neutralizes a filter-injection username", () => {
    expect(
      buildLdapSearchFilter({
        template: "(&(uid={0})(objectClass=person))",
        username: "admin)(|(uid=*",
      }),
    ).toBe(String.raw`(&(uid=admin\29\28|\28uid=\2a)(objectClass=person))`);
  });

  it("replaces every placeholder occurrence", () => {
    expect(
      buildLdapSearchFilter({
        template: "(|(uid={0})(mail={0}))",
        username: "jdoe",
      }),
    ).toBe("(|(uid=jdoe)(mail=jdoe))");
  });

  it("does not interpret $ replacement patterns in the username", () => {
    expect(
      buildLdapSearchFilter({ template: "(uid={0})", username: "a$&b" }),
    ).toBe("(uid=a$&b)");
  });
});

describe("ldapLoginBodySchema", () => {
  it("accepts string credentials", () => {
    expect(
      ldapLoginBodySchema.safeParse({ username: "jdoe", password: "pw" })
        .success,
    ).toBe(true);
  });

  it("rejects non-string usernames (array / object injection)", () => {
    expect(
      ldapLoginBodySchema.safeParse({ username: ["*"], password: "pw" })
        .success,
    ).toBe(false);
    expect(
      ldapLoginBodySchema.safeParse({ username: { a: 1 }, password: "pw" })
        .success,
    ).toBe(false);
  });

  it("rejects an empty password (would be an anonymous bind)", () => {
    expect(
      ldapLoginBodySchema.safeParse({ username: "jdoe", password: "" })
        .success,
    ).toBe(false);
  });
});
