import { describe, expect, it } from "bun:test";
import {
  CHECKSTACK_API_VERSION,
  CHECKSTACK_NAMESPACE,
  DEPRECATED_CHECKSTACK_API_VERSIONS,
  entityKeyOf,
  isDeprecatedApiVersion,
  isReservedNamespace,
  namespaceOf,
  normalizeApiVersion,
  qualifiedKindName,
} from "./namespace";

describe("apiVersion", () => {
  it("is checkstack.dev/v1", () => {
    expect(CHECKSTACK_API_VERSION).toBe("checkstack.dev/v1");
    expect(CHECKSTACK_NAMESPACE).toBe("checkstack.dev");
  });

  it("reads both former spellings as deprecated aliases", () => {
    expect(DEPRECATED_CHECKSTACK_API_VERSIONS).toHaveLength(2);
    for (const alias of DEPRECATED_CHECKSTACK_API_VERSIONS) {
      expect(isDeprecatedApiVersion(alias)).toBe(true);
      expect(normalizeApiVersion(alias)).toBe(CHECKSTACK_API_VERSION);
      expect(namespaceOf(alias)).toBe(CHECKSTACK_NAMESPACE);
    }
    expect(isDeprecatedApiVersion(CHECKSTACK_API_VERSION)).toBe(false);
    expect(normalizeApiVersion("acme.com/v2")).toBe("acme.com/v2");
  });

  it("takes the part before the slash as the namespace, not the version", () => {
    expect(namespaceOf("acme.com/v1")).toBe("acme.com");
    expect(namespaceOf("acme.com/v2")).toBe("acme.com");
  });
});

describe("isReservedNamespace", () => {
  it("covers both domains, their subdomains and any letter case", () => {
    for (const namespace of [
      "checkstack.dev",
      "checkstack.io",
      "Checkstack.DEV",
      "plugins.checkstack.dev",
      "a.b.CheckStack.io",
      "checkstack.dev.",
    ]) {
      expect(isReservedNamespace(namespace)).toBe(true);
    }
    for (const namespace of ["acme.com", "mycheckstack.dev", "checkstack.dev.acme.com"]) {
      expect(isReservedNamespace(namespace)).toBe(false);
    }
  });
});

describe("identity", () => {
  it("keeps the stored key of Checkstack's kinds and prefixes others", () => {
    const ours = { namespace: CHECKSTACK_NAMESPACE, kind: "System", name: "shop" };
    expect(entityKeyOf(ours)).toBe("System::shop");
    expect(entityKeyOf({ ...ours, namespace: "acme.com" })).toBe("acme.com/System::shop");
    expect(qualifiedKindName(ours)).toBe("System");
    expect(qualifiedKindName({ namespace: "acme.com", kind: "System" })).toBe("acme.com/System");
  });
});
