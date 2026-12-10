import type { KindDocs } from "@checkstack/gitops-common";

/** Self-documentation of the `Satellite` kind (validated against the schema in tests). */
export const satelliteKindDocs: KindDocs = {
  summary:
    "A satellite: a remote node that runs health checks from another network or region and reports back.",
  description: [
    "A **Satellite** is an agent you run close to what you monitor (another region, a private network). Health checks assigned to a system can run on satellites; the results flow back to Checkstack.",
    "The manifest declares the satellite's **metadata only**: its name, its region and its tags. The authentication token is never written to Git. When a sync creates a satellite it discards the first token; an operator issues a working one with **Rotate token** on the Satellites page and gives it to the agent.",
    "Tags are the envelope's `metadata.labels` (a map of strings), so there is no separate `tags` field.",
  ].join("\n\n"),
  whenToUse:
    "Declare a Satellite for each remote probe location so its existence, region and tags are reviewed in Git. Create the token in the UI afterwards.",
  examples: [
    {
      title: "Satellite in a region with tags",
      yaml: `apiVersion: checkstack.io/v1alpha1
kind: Satellite
metadata:
  name: eu-west-1
  labels:
    tier: prod
    region-group: emea
spec:
  region: eu-west-1
`,
    },
  ],
  minimalExample: `apiVersion: checkstack.io/v1alpha1
kind: Satellite
metadata:
  name: eu-west-1
spec:
  region: eu-west-1
`,
  secrets:
    "A satellite's token is not a manifest field and cannot be referenced from one. Issue it with **Rotate token** on the Satellites page; Checkstack shows it once.",
  onApply: {
    create:
      "Creates the satellite (adopting an existing one with the same name instead of creating a duplicate) and discards the generated token. Rotate the token on the Satellites page to get a working credential.",
    update:
      "Updates the name, region and tags in place. The token is untouched, so a running agent keeps working.",
    delete:
      "Deleting the manifest orphans the satellite (or deletes it with deletion policy `auto`). A deleted satellite's agent can no longer authenticate.",
  },
  notes: [
    "`metadata.name` is both the GitOps identity and the satellite's name.",
    "Reference satellites from health check assignments by id, in `System.healthchecks[].satelliteIds`.",
  ],
};
