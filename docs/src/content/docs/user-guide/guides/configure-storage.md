---
title: "Choose where Checkstack stores files"
description: "Set up S3-compatible storage or a local folder for large files, keep small files in Postgres, test the connection, move files between adapters and clean up."
---

Some Checkstack features keep files: the npm package archives your scripts import, and (as they arrive) speech models and engine downloads. **Settings > Platform > Storage** decides where those files live. Files are grouped into two **size classes**, and each class has its own adapter:

- **Small files** (package archives, cached documents). They live in Postgres by default, so a fresh install works with no setup.
- **Large files** (speech models, engine binaries, offline bundles). They never go into Postgres. Until you choose an adapter, features that need large files show **No large-file storage is configured**.

You need the `storage.storage.manage` permission to change anything. The Storage page is for administrators; a feature page such as **Script packages** only shows where its files are and links here.

## Pick an adapter

| Adapter | Small files | Large files | Needs | Good for |
| --- | --- | --- | --- | --- |
| Postgres | yes (25 MB per file) | no | Nothing | The default for small files |
| Local folder | yes | yes | A writable folder or volume | A single instance, or a shared mount |
| S3-compatible | yes | yes | A bucket and an access key | Several instances, large files, replication and backup |

Open **Settings > Platform > Storage**. The **Adapter library** lists every installed adapter with what it needs, its pros and cons, and whether every instance sees the same files. Click **Set up** on an adapter, fill in its settings, run the connection test, then click **Use for large files** (or **Use for small files**). You can also pick the adapter in **Store new files of the large class on** on the size class card.

> [!TIP]
> Choosing an adapter changes where **new** files go. Existing files stay readable where they are. Use **Move N files to ...** on the size class card afterwards to bring them over.

## Set up S3-compatible storage

Create a bucket first and an access key that may read, write, list and delete in it. For AWS S3 this policy is enough (replace `my-checkstack-bucket`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket", "s3:GetBucketLocation", "s3:ListBucketMultipartUploads"],
      "Resource": "arn:aws:s3:::my-checkstack-bucket"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"],
      "Resource": "arn:aws:s3:::my-checkstack-bucket/*"
    }
  ]
}
```

On the adapter's setup page enter:

| Field | AWS S3 | MinIO | Cloudflare R2 | Google Cloud Storage |
| --- | --- | --- | --- | --- |
| Endpoint | empty | `https://minio.example.com:9000` | `https://<account>.r2.cloudflarestorage.com` | `https://storage.googleapis.com` |
| Region | the bucket's region | any, for example `us-east-1` | `auto` | any, for example `auto` |
| Bucket | `my-checkstack-bucket` | `checkstack` | `checkstack` | `checkstack` |
| Path-style addressing | off | on | off | off |
| Access key | IAM access key id | MinIO access key | R2 token key id | HMAC key |

Optionally set a **Prefix** (for example `checkstack/`) to share one bucket with other systems. The access key id and secret are encrypted at rest and never shown again; to keep a stored secret when you edit other settings, leave the field blank. A secret can also be a reference to a named secret, for example `${{ secrets.S3_SECRET_KEY }}`.

Large files upload in 16 MiB parts, so a multi-gigabyte model never sits in memory, and an upload that does not match its checksum is aborted before it becomes visible.

### In a corporate network

- **A TLS-intercepting proxy or a private certificate authority:** **Trust Checkstack's certificates** (on by default) also trusts the certificates you added under **Settings > Outbound network > Trusted certificates**. For a certificate that only the storage endpoint uses, paste the PEM in **Certificate authority** on the S3 adapter. Both are added to the system roots, never a replacement.
- **An HTTP proxy:** requests honor the instance's `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` environment variables. See [Running in a corporate network](/checkstack/user-guide/guides/running-in-a-corporate-network/).

## Set up a local folder

Leave **Folder** empty to use the instance's data folder (`CHECKSTACK_DATA_DIR/storage`), or give an absolute path. Mount a volume there so the files survive a restart.

Docker Compose:

```yaml
services:
  checkstack:
    image: ghcr.io/enyineer/checkstack:latest
    volumes:
      - checkstack-storage:/var/lib/checkstack/storage

volumes:
  checkstack-storage:
```

Then set **Folder** to `/var/lib/checkstack/storage`.

With more than one Checkstack instance every instance must mount the **same shared volume** (NFS, or a Kubernetes volume with `ReadWriteMany`):

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: checkstack-storage
spec:
  accessModes: ["ReadWriteMany"]
  resources:
    requests:
      storage: 50Gi
```

Every running instance writes a small marker into the folder every 30 seconds and reports which other instances' markers it can see. **Instances and shared folders** shows that every instance sees the same folder or, when an instance mounted its own private volume, a warning naming the instances that cannot see each other. Fix the mount before relying on the folder: an object written by one instance is missing for the others.

## Test the connection

On an adapter's setup page, **Connection test** writes a small probe object, reads it back, compares the bytes, deletes it, and (for a folder) checks the pod marker. Each step shows its result and time, so a failure reads like `write: AccessDenied` instead of a vague error. The test uses the values in the form, even if you have not saved yet.

## Move files to another adapter

After you choose a different adapter, files that were stored earlier stay where they were. Click **Move N files to ...** on the size class card to move them:

- Each file is read, checked against its SHA-256, written to the new adapter, confirmed, and only then removed from the old one.
- Progress shows live and survives a restart or a lost instance: an interrupted move is resumed automatically.
- If a file is missing from its old adapter, the move stops with the reason and leaves everything as it was.
- Reads keep working during the move. You cannot switch a class to yet another adapter until it finishes.

## Clean up unused files

Each feature tells the platform which files it still uses. **Clean up unused files** (per feature, under **Usage by feature**) deletes files that are unused **and** older than 24 hours. A clean-up also runs automatically once a day. A feature that does not report its usage is never cleaned. The card shows the last run and the total reclaimed.

## Turn large-file storage off

Choose **None (large files unavailable)** as the large-file adapter to turn the class off again. Files that no feature uses any more are deleted first, even if they are younger than 24 hours, so an upload you no longer need does not block this. If a feature still uses a stored file, turning the class off is refused until you move that file to another adapter.

## Upgrading from script-package storage

Script packages used to have their own storage settings. On upgrade:

- Archives stored in Postgres are imported into **Small files** automatically at startup, with no reinstall. The old tables are left untouched.
- Archives in S3 configured with `CHECKSTACK_SCRIPT_PACKAGES_S3_*` environment variables are imported the same way while those variables are still set. Afterwards remove the variables and set up the **S3-compatible** adapter here if you want S3 for small files.
- An archive that cannot be read from its old store is republished from the registry automatically.
