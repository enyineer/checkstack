import type { KindExtensionDocs } from "@checkstack/gitops-common";

/** Self-documentation of the `System.dependencies` extension (validated in tests). */
export const systemDependenciesExtensionDocs: KindExtensionDocs = {
  summary: "Declare which other systems this system depends on.",
  description: [
    "Each entry says that **this system depends on** the system named by `targetRef` (an upstream dependency). Checkstack uses the edges to draw the dependency map, to explain a failing system by its failing upstreams, to attribute downtime in SLOs, and to warn when a critical dependency is down.",
    "The list is the desired set of upstream edges of this system: edges that are not listed are removed, listed ones are created or updated. An empty list removes all upstream edges of the system; omit the namespace to leave the edges alone.",
    "`impactType` says how much the dependency matters: `informational` (the system is unaffected, shown for context), `degraded` (the system works with reduced capability, the default) or `critical` (the system cannot work without it). With `transitive: true` the impact also follows the dependency's own dependencies.",
  ].join("\n\n"),
  example: `apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec:
  dependencies:
    - targetRef:
        apiVersion: checkstack.dev/v1
        kind: System
        name: payments-db
      impactType: critical
      transitive: false
      label: primary store
    - targetRef:
        apiVersion: checkstack.dev/v1
        kind: System
        name: email-gateway
      impactType: informational
`,
  references: [
    {
      field: "spec.dependencies[].targetRef",
      kind: "System",
      description:
        "The upstream system, by its metadata.name. It must exist (be synced) and must not be the system itself.",
    },
  ],
  notes: [
    "Declare each edge on the **dependent** system. Downstream edges (systems that depend on this one) are managed by those systems' own manifests.",
    "Unlike `groups` and `environments`, an explicit empty `dependencies: []` removes every upstream edge.",
  ],
};
