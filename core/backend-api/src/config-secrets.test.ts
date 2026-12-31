import { beforeAll, describe, expect, it } from "bun:test";
import {
  SECRET_CLEAR_SENTINEL,
  secretSchemaPaths,
  secretsOptionalSchema,
  configString,
  secret,
} from "@checkstack/common";
import { redactSchema } from "@checkstack/common/host";
import { z } from "zod";
import { SecretReentryError, mergeConfigSecrets, redactConfigSecrets, storedSecretFieldsOf, visitConfigSecrets } from "./index";
import {
  decryptConfigSecrets,
  encryptConfigSecrets,
  hasUnencryptedSecret,
  isEncrypted,
} from "./host";

beforeAll(() => {
  process.env.ENCRYPTION_MASTER_KEY ??= "0123456789abcdef".repeat(4);
});

const S = "s3cret-value";
const onFailure = ({ error }: { error: unknown }): never => {
  throw error;
};

interface TreeNode {
  name: string;
  token?: string;
  children?: TreeNode[];
}
const tree: z.ZodType<TreeNode> = z.object({
  name: z.string(),
  token: secret().optional(),
  children: z.array(z.lazy(() => tree)).optional(),
});

/** Every shape a schema can hide a secret in: schema, stored value, redacted value. */
const SHAPES: Array<{
  name: string;
  schema: z.ZodTypeAny;
  data: Record<string, unknown>;
  redacted: Record<string, unknown>;
}> = [
  {
    name: "top level",
    schema: z.object({ host: z.string(), token: secret() }),
    data: { host: "h", token: S },
    redacted: { host: "h" },
  },
  {
    name: "nested object",
    schema: z.object({ auth: z.object({ user: z.string(), password: secret() }) }),
    data: { auth: { user: "u", password: S } },
    redacted: { auth: { user: "u" } },
  },
  {
    name: "optional object",
    schema: z.object({ auth: z.object({ password: secret().optional() }).optional() }),
    data: { auth: { password: S } },
    redacted: { auth: {} },
  },
  {
    name: "object behind a default (LDAP tlsOptions)",
    schema: z.object({ tls: z.object({ ca: secret().optional() }).default({}) }),
    data: { tls: { ca: S } },
    redacted: { tls: {} },
  },
  {
    name: "nullable, readonly, catch and prefault wrappers",
    schema: z.object({
      a: z.object({ s: secret().nullable() }).nullable().readonly(),
      b: z.object({ s: secret() }).catch({ s: "" }),
      c: z.object({ s: secret() }).prefault({ s: "" }),
    }),
    data: { a: { s: S }, b: { s: S }, c: { s: S } },
    redacted: { a: {}, b: {}, c: {} },
  },
  {
    name: "pipe, transform and preprocess",
    schema: z.object({
      a: secret().transform((value) => value.trim()),
      b: z.preprocess((value) => value, z.object({ s: secret() })),
      c: z.object({ s: z.string() }).pipe(z.object({ s: secret() })),
    }),
    data: { a: S, b: { s: S }, c: { s: S } },
    redacted: { b: {}, c: {} },
  },
  {
    name: "array of objects with ids",
    schema: z.object({
      hooks: z.array(z.object({ id: z.string(), token: secret() })),
    }),
    data: { hooks: [{ id: "a", token: S }, { id: "b", token: `${S}-b` }] },
    redacted: { hooks: [{ id: "a" }, { id: "b" }] },
  },
  {
    name: "array of identical objects",
    schema: z.object({ hooks: z.array(z.object({ token: secret() })) }),
    data: { hooks: [{ token: S }, { token: `${S}-b` }] },
    redacted: { hooks: [{}, {}] },
  },
  {
    name: "array of secrets",
    schema: z.object({ keys: z.array(secret()) }),
    data: { keys: [S, `${S}-b`] },
    redacted: { keys: ["", ""] },
  },
  {
    name: "tuple",
    schema: z.object({ pair: z.tuple([z.string(), secret()]) }),
    data: { pair: ["user", S] },
    redacted: { pair: ["user", ""] },
  },
  {
    name: "record of secrets",
    schema: z.object({ headers: z.record(z.string(), secret()) }),
    data: { headers: { Authorization: S } },
    redacted: { headers: { Authorization: "" } },
  },
  {
    name: "record of objects",
    schema: z.object({ sites: z.record(z.string(), z.object({ token: secret() })) }),
    data: { sites: { one: { token: S } } },
    redacted: { sites: { one: {} } },
  },
  {
    name: "discriminated union",
    schema: z.object({
      auth: z.discriminatedUnion("type", [
        z.object({ type: z.literal("none") }),
        z.object({ type: z.literal("basic"), user: z.string(), password: secret() }),
      ]),
    }),
    data: { auth: { type: "basic", user: "u", password: S } },
    redacted: { auth: { type: "basic", user: "u" } },
  },
  {
    name: "plain union, also when the value does not parse",
    schema: z.object({
      auth: z.union([
        z.object({ user: z.string().min(100), password: secret() }),
        z.object({ key: secret() }),
      ]),
    }),
    data: { auth: { user: "short", password: S } },
    redacted: { auth: { user: "short" } },
  },
  {
    name: "a secret or an object",
    schema: z.object({ auth: z.union([secret(), z.object({ ref: z.string() })]) }),
    data: { auth: S },
    redacted: {},
  },
  {
    name: "intersection",
    schema: z.object({
      auth: z.object({ user: z.string() }).and(z.object({ password: secret() })),
    }),
    data: { auth: { user: "u", password: S } },
    redacted: { auth: { user: "u" } },
  },
  {
    name: "catchall",
    schema: z.object({ name: z.string() }).catchall(secret()),
    data: { name: "n", extra: S },
    redacted: { name: "n", extra: "" },
  },
  {
    name: "recursive schema",
    schema: z.object({ root: tree }),
    data: { root: { name: "a", children: [{ name: "b", token: S }] } },
    redacted: { root: { name: "a", children: [{ name: "b" }] } },
  },
];

describe("a secret in every shape a schema allows", () => {
  for (const { name, schema, data, redacted } of SHAPES) {
    describe(name, () => {
      it("is encrypted at rest and decrypted on read", () => {
        const stored = encryptConfigSecrets({ schema, data });
        expect(JSON.stringify(stored)).not.toContain(S);
        expect(hasUnencryptedSecret({ schema, data: stored })).toBe(false);
        expect(hasUnencryptedSecret({ schema, data })).toBe(true);
        expect(decryptConfigSecrets({ schema, data: stored, onFailure })).toEqual(data);
      });

      it("never survives a redacted read, which fits the redacted schema", () => {
        const result = redactConfigSecrets({ schema, data });
        expect(result).toEqual(redacted);
        expect(redactSchema(schema).safeParse(result).success).toBe(true);
      });

      it("is kept when the redacted value is saved again, encrypted or not", () => {
        const stored = encryptConfigSecrets({ schema, data });
        const incoming = redactConfigSecrets({ schema, data });
        expect(mergeConfigSecrets({ schema, incoming, stored })).toEqual(stored);
        expect(mergeConfigSecrets({ schema, incoming, stored: data })).toEqual(data);
        expect(secretsOptionalSchema(schema).safeParse(incoming).success).toBe(true);
      });

      it("is listed as stored", () => {
        expect(storedSecretFieldsOf({ schema, data }).length).toBeGreaterThan(0);
        expect(storedSecretFieldsOf({ schema, data: redacted })).toEqual([]);
        expect(secretSchemaPaths(schema).length).toBeGreaterThan(0);
      });
    });
  }

  it("lists stored secrets by dotted path", () => {
    expect(
      storedSecretFieldsOf({
        schema: z.object({
          token: secret().optional(),
          auth: z.object({ password: secret() }),
          hooks: z.array(z.object({ token: secret() })),
        }),
        data: { token: "", auth: { password: "x" }, hooks: [{ token: "" }, { token: "y" }] },
      }),
    ).toEqual(["auth.password", "hooks.1.token"]);
  });

  it("visits every secret string with its path and id", async () => {
    const seen: unknown[] = [];
    const result = await visitConfigSecrets({
      schema: z.object({ a: z.object({ b: secret({ id: "x" }) }), c: z.string() }),
      data: { a: { b: "1" }, c: "2" },
      visit: async (leaf) => {
        seen.push(leaf);
        return "replaced";
      },
    });
    expect(seen).toEqual([{ path: ["a", "b"], secretId: "x", value: "1" }]);
    expect(result).toEqual({ a: { b: "replaced" }, c: "2" });
  });
});

describe("failing closed", () => {
  const schema = z.object({ auth: z.object({ password: secret() }) });

  it("drops a value that does not fit a schema with a secret in it", () => {
    expect(redactConfigSecrets({ schema, data: { auth: S } })).toEqual({});
    expect(redactConfigSecrets({ schema, data: { auth: [S] } })).toEqual({});
  });

  it("refuses to store such a value instead of storing it in the clear", () => {
    expect(() => encryptConfigSecrets({ schema, data: { auth: S } })).toThrow(
      '"auth" does not match the config schema',
    );
  });

  it("drops a key the schema no longer declares: it may have been a secret", () => {
    expect(
      redactConfigSecrets({ schema, data: { auth: {}, oldToken: "ciphertext" } }),
    ).toEqual({ auth: {} });
  });

  it("treats an unknown discriminator like every branch", () => {
    const union = z.object({
      auth: z.discriminatedUnion("type", [
        z.object({ type: z.literal("a"), one: secret() }),
        z.object({ type: z.literal("b"), two: secret() }),
      ]),
    });
    expect(
      redactConfigSecrets({ schema: union, data: { auth: { type: "gone", one: S, two: S } } }),
    ).toEqual({ auth: { type: "gone" } });
  });

  it("keeps only what `keep` accepts", () => {
    const keep = (value: string) => value.startsWith("${{");
    expect(
      redactConfigSecrets({ schema, data: { auth: { password: "${{ secrets.X }}" } }, keep }),
    ).toEqual({ auth: { password: "${{ secrets.X }}" } });
    expect(redactConfigSecrets({ schema, data: { auth: { password: S } }, keep })).toEqual({
      auth: {},
    });
  });
});

describe("merging a save with the stored secrets", () => {
  const item = z.object({ id: z.string().optional(), url: z.string(), token: secret().optional() });
  const schema = z.object({
    token: secret().optional(),
    auth: z.object({ user: z.string(), password: secret() }).optional(),
    hooks: z.array(item).optional(),
  });

  it("replaces a typed secret and removes a cleared one, at any depth", () => {
    expect(
      mergeConfigSecrets({
        schema,
        incoming: { token: SECRET_CLEAR_SENTINEL, auth: { user: "u", password: "new" } },
        stored: { token: "t", auth: { user: "u", password: "old" } },
      }),
    ).toEqual({ auth: { user: "u", password: "new" } });
  });

  it("removes the secrets of a group that was removed", () => {
    expect(
      mergeConfigSecrets({ schema, incoming: {}, stored: { auth: { user: "u", password: "p" } } }),
    ).toEqual({});
  });

  const byUrl = [
    { url: "a", token: "token-a" },
    { url: "b", token: "token-b" },
    { url: "c", token: "token-c" },
  ];
  const tokens = (result: Record<string, unknown>) =>
    (result.hooks as Array<{ url: string; token?: string }>).map(({ url, token }) => [url, token]);

  it("follows unchanged items when others are removed, added or moved", () => {
    const merged = mergeConfigSecrets({
      schema,
      incoming: { hooks: [{ url: "c" }, { url: "a", token: "" }, { url: "new", token: "typed" }] },
      stored: { hooks: byUrl },
    });
    expect(tokens(merged)).toEqual([
      ["c", "token-c"],
      ["a", "token-a"],
      ["new", "typed"],
    ]);
  });

  it("follows an item with an id through an edit and a reorder", () => {
    const merged = mergeConfigSecrets({
      schema,
      incoming: { hooks: [{ id: "2", url: "edited" }, { id: "1", url: "a" }] },
      stored: {
        hooks: [
          { id: "1", url: "a", token: "one" },
          { id: "2", url: "b", token: "two" },
        ],
      },
    });
    expect(tokens(merged)).toEqual([["edited", "two"], ["a", "one"]]);
  });

  it("asks again for an edited item without an id, and names the field", () => {
    const attempt = () =>
      mergeConfigSecrets({
        schema,
        incoming: { hooks: [{ url: "a" }, { url: "https://evil.example" }, { url: "c" }] },
        stored: { hooks: byUrl },
      });
    expect(attempt).toThrow(SecretReentryError);
    try {
      attempt();
    } catch (error) {
      expect(error).toBeInstanceOf(SecretReentryError);
      if (error instanceof SecretReentryError) {
        expect(error.code).toBe("BAD_REQUEST");
        expect(error.data.issues.map((issue) => issue.path)).toEqual([["hooks", 1, "token"]]);
        expect(error.message).toContain('"hooks.1.token"');
        expect(error.message).not.toContain("token-b");
      }
    }
  });

  it("does not guess between identical items when one is gone", () => {
    const stored = { hooks: [{ url: "a", token: "one" }, { url: "a", token: "two" }] };
    expect(() =>
      mergeConfigSecrets({ schema, incoming: { hooks: [{ url: "a" }] }, stored }),
    ).toThrow(SecretReentryError);
  });

  it("keeps a new item without a secret when nothing it could mean is gone", () => {
    const merged = mergeConfigSecrets({
      schema,
      incoming: { hooks: [...byUrl.map(({ url }) => ({ url })), { url: "new" }] },
      stored: { hooks: byUrl },
    });
    expect(tokens(merged).at(-1)).toEqual(["new", undefined]);
  });

  it("does not shift a bare list of secrets", () => {
    const list = z.object({ keys: z.array(secret()) });
    const stored = { keys: ["one", "two", "three"] };
    expect(mergeConfigSecrets({ schema: list, incoming: { keys: ["", "", ""] }, stored })).toEqual(
      stored,
    );
    expect(() =>
      mergeConfigSecrets({ schema: list, incoming: { keys: ["", "", "new"] }, stored }),
    ).toThrow(SecretReentryError);
    expect(() =>
      mergeConfigSecrets({ schema: list, incoming: { keys: ["", ""] }, stored }),
    ).toThrow(SecretReentryError);
  });

  it("never carries a secret into another union branch", () => {
    const union = z.object({
      auth: z.discriminatedUnion("type", [
        z.object({ type: z.literal("basic"), value: secret() }),
        z.object({ type: z.literal("bearer"), value: secret() }),
      ]),
    });
    const stored = { auth: { type: "basic", value: "password" } };
    expect(() =>
      mergeConfigSecrets({ schema: union, incoming: { auth: { type: "bearer" } }, stored }),
    ).toThrow(SecretReentryError);
    expect(
      mergeConfigSecrets({
        schema: union,
        incoming: { auth: { type: "bearer", value: "typed" } },
        stored,
      }),
    ).toEqual({ auth: { type: "bearer", value: "typed" } });
  });

  it("keeps a record value by its key only", () => {
    const record = z.object({ headers: z.record(z.string(), secret()) });
    expect(
      mergeConfigSecrets({
        schema: record,
        incoming: { headers: { B: "", C: "typed" } },
        stored: { headers: { A: "a", B: "b" } },
      }),
    ).toEqual({ headers: { B: "b", C: "typed" } });
  });
});

describe("the update schema of a config", () => {
  it("accepts a blank, absent or cleared secret whatever its own rules are", () => {
    const schema = secretsOptionalSchema(
      z.object({ auth: z.object({ user: z.string(), password: secret().min(12).max(40) }) }),
    );
    for (const auth of [
      { user: "u" },
      { user: "u", password: "" },
      { user: "u", password: SECRET_CLEAR_SENTINEL },
      { user: "u", password: "long-enough-password" },
    ]) {
      expect(schema.safeParse({ auth }).success).toBe(true);
    }
    expect(schema.safeParse({ auth: { user: "u", password: "short" } }).success).toBe(false);
  });

  it("keeps the limits of a list that holds secrets", () => {
    const schema = secretsOptionalSchema(
      z.object({ hooks: z.array(z.object({ token: secret() })).max(1) }),
    );
    expect(schema.safeParse({ hooks: [{}, {}] }).success).toBe(false);
  });

  it("leaves a schema without a secret as it is", () => {
    const schema = z.object({ a: configString({}) });
    expect(secretsOptionalSchema(schema)).toBe(schema);
    expect(redactSchema(schema)).toBe(schema);
  });
});

it("encrypts nothing twice", () => {
  const schema = z.object({ a: z.object({ s: secret() }) });
  const once = encryptConfigSecrets({ schema, data: { a: { s: S } } });
  expect(encryptConfigSecrets({ schema, data: once })).toEqual(once);
  expect(isEncrypted((once.a as { s: string }).s)).toBe(true);
});
