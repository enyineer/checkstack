import { defineForm, field } from "@checkstack/common";
import { z } from "zod";

/**
 * Settings of the S3-compatible adapter. The access key pair is declared with
 * `field.secret`: encrypted at rest, never returned to a browser, and either
 * typed in or a `${{ secrets.NAME }}` reference to a secret in the Secrets
 * platform. The sections are what the setup page renders as cards.
 */
export const s3ConfigForm = defineForm(
  z.object({
    endpoint: field
      .text({
        label: "Endpoint",
        description:
          "Address of the S3 API. Leave empty for AWS S3. Set it for a server of your own (SeaweedFS, Garage, MinIO), Cloudflare R2 or Google Cloud Storage.",
        placeholder: "https://s3.example.com",
        format: "url",
        section: "connection",
        destination: true,
      })
      .max(300)
      .optional(),
    region: field
      .text({
        label: "Region",
        description:
          "Region of the bucket. Use auto for Cloudflare R2; most servers of your own accept any value.",
        placeholder: "us-east-1",
        section: "connection",
      })
      .min(1)
      .max(64)
      .default("us-east-1"),
    bucket: field
      .text({
        label: "Bucket",
        description: "Bucket that holds the files. It must already exist.",
        placeholder: "checkstack",
        section: "connection",
      })
      .min(3, "Bucket names are at least 3 characters")
      .max(63)
      .regex(
        /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/,
        "Use lower-case letters, digits, dots and hyphens",
      ),
    prefix: field
      .text({
        label: "Folder in the bucket",
        description:
          "Starts the name of every stored file, for example checkstack/. Lets several systems share one bucket.",
        placeholder: "checkstack/",
        section: "connection",
        advanced: true,
      })
      .max(200)
      .regex(
        /^[\w./-]*$/,
        "Use letters, digits, dots, hyphens, underscores and slashes",
      )
      .optional(),
    forcePathStyle: field
      .boolean({
        label: "Path-style addressing",
        description:
          "Address the bucket as endpoint/bucket instead of bucket.endpoint. Turn it on for a server of your own, such as SeaweedFS, Garage or MinIO.",
        section: "connection",
      })
      .default(false),
    accessKeyId: field
      .secret({
        label: "Access key id",
        description: "The access key id (or a reference to a stored secret).",
        section: "access",
        allowReference: true,
      })
      .min(1)
      .max(256),
    secretAccessKey: field
      .secret({
        label: "Secret access key",
        description: "Stored encrypted and never shown again.",
        section: "access",
        allowReference: true,
      })
      .min(1)
      .max(512),
    sessionToken: field
      .secret({
        label: "Session token",
        description: "Only for temporary credentials.",
        section: "access",
        advanced: true,
      })
      .max(4096)
      .optional(),
    trustCheckstackCertificates: field
      .boolean({
        label: "Trust Checkstack's certificates",
        description:
          "Also trust the certificates added under Settings > Outbound network > Trusted certificates. The system root certificates stay trusted.",
        section: "network",
      })
      .default(true),
    caCertificate: field
      .textarea({
        label: "Certificate authority",
        description:
          "PEM certificate of the authority that signed the endpoint's certificate, for a private or TLS-intercepting network. Leave empty to trust what the server trusts.",
        section: "network",
        advanced: true,
        maxLength: 20_000,
      })
      .optional(),
  }),
  {
    sections: [
      {
        id: "connection",
        title: "Connection",
        description: "Which bucket Checkstack stores files in.",
      },
      {
        id: "access",
        title: "Access",
        description: "The access key Checkstack signs its requests with.",
      },
      {
        id: "network",
        title: "Network",
        description:
          "Certificates to trust when the endpoint uses a private authority.",
      },
    ],
    summary: (value) =>
      `Stores files in ${value.bucket}${value.endpoint ? ` on ${value.endpoint}` : " on AWS S3"}`,
  },
);

export const s3ConfigSchema = s3ConfigForm.schema;
export type S3Config = z.infer<typeof s3ConfigSchema>;
