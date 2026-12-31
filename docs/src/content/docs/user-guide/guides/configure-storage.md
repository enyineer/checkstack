---
title: "Choose where Checkstack stores files"
description: "Set up S3-compatible storage or a local folder for large files, keep small files in PostgreSQL, test it, move stored files and clean up."
---

Some Checkstack features keep files: the npm packages your scripts import, speech models and engine downloads. **Settings > Platform > Storage** decides where those files live. Small and large files each have their own place:

- **Small files** (package archives, cached documents). They live in PostgreSQL by default, so a fresh install works with no setup.
- **Large files** (speech models, engine binaries, offline bundles). They never go into PostgreSQL. Until you choose a place, features that need large files cannot keep them and say so.

You need the `storage.storage.manage` permission to change anything. The Storage page is for administrators; a feature page such as **Script packages** only shows where its files are and links here.

## Choose a place

| Storage option | Small files | Large files | Needs | Good for |
| --- | --- | --- | --- | --- |
| PostgreSQL | yes (25 MB per file) | no | Nothing | The default for small files |
| Local folder | yes | yes | A writable folder or volume | One server, or a folder all servers share |
| S3-compatible storage | yes | yes | A bucket and an access key | Several servers, large files, replication and backup |

Open **Settings > Platform > Storage**. **Storage options** lists what is installed, with what each option needs, its good and bad sides, and whether it works with several servers. Click **Set up** on an option, fill in its settings, run the test, save, then click **Use for large files** (or **Use for small files**). An option that is already set up can also be chosen in **Where new large files go** at the top of the page.

Checkstack tests an option before it switches to it. If the test fails, nothing is changed and the page shows the reason.

> [!TIP]
> Your choice applies to **new** files. Files that are already stored stay where they are and stay readable, until you move them with **Move N files to ...**.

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

On the setup page enter:

| Field | AWS S3 | MinIO | Cloudflare R2 | Google Cloud Storage |
| --- | --- | --- | --- | --- |
| Endpoint | empty | `https://minio.example.com:9000` | `https://<account>.r2.cloudflarestorage.com` | `https://storage.googleapis.com` |
| Region | the bucket's region | any, for example `us-east-1` | `auto` | any, for example `auto` |
| Bucket | `my-checkstack-bucket` | `checkstack` | `checkstack` | `checkstack` |
| Path-style addressing | off | on | off | off |
| Access key | IAM access key id | MinIO access key | R2 token key id | HMAC key |

For another server of your own, such as SeaweedFS or Garage, use the values of the MinIO column with its own address. If the test says that there is no address for a name that starts with your bucket, turn on **Path-style addressing**.

Optionally set a **Prefix** (for example `checkstack/`) to share one bucket with other systems. The access key id and secret are encrypted at rest and never shown again; to keep a stored secret when you edit other settings, leave the field blank. Any other field that you empty is cleared. The access key id and the secret access key can also be references to named secrets, for example `${{ secrets.S3_SECRET_KEY }}`. Checkstack reads the secret each time it uses the storage, so a rotated key works without saving the settings again, and **Settings > Secrets** shows that the storage uses it.

To name a secret here you need the permission "Use secrets in configuration" and access to that secret. When you save or test with a changed **Endpoint**, type the access keys again. Only people with that permission can keep the saved ones, because Checkstack would otherwise send them to an address they were not entered for.

Large files upload in 16 MiB parts, so a multi-gigabyte model never sits in memory, and an upload that does not match its checksum is aborted before it becomes visible.

### In a corporate network

- **A TLS-intercepting proxy or a private certificate authority:** **Trust Checkstack's certificates** (on by default) also trusts the certificates you added under **Settings > Outbound network > Trusted certificates**. For a certificate that only the storage endpoint uses, paste the PEM in **Certificate authority** on the same page. Both are added to the system roots, never a replacement.
- **An HTTP proxy:** requests honor the server's `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` environment variables. See [Running in a corporate network](/checkstack/user-guide/guides/running-in-a-corporate-network/).

## Set up a local folder

Leave **Folder** empty to use the server's data folder (`CHECKSTACK_DATA_DIR/storage`), or give an absolute path. Mount a volume there so the files survive a restart.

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

With more than one Checkstack server every server must mount the **same shared volume** (NFS, or a Kubernetes volume with `ReadWriteMany`):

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

Every running server leaves a small mark in the folder every 30 seconds and reports which marks of other servers it can see. With more than one server, **Shared folder** on the Storage page shows that all of them see the same folder, or warns and names the servers that do not. Fix the mount before you rely on the folder: a file written by one server is missing for the others.

## Test the connection

On the setup page, **Connection test** writes a small file, reads it back, compares it, deletes it, and (for a folder) leaves a mark for the other servers. Each step shows its result and time, so a failure reads like "Could not write a file: AccessDenied" instead of a vague error. The test uses the values in the form, even if you have not saved yet.

## Change the settings of a storage that holds files

Files are found through the settings they were stored with. If you point an option that already holds files to another folder or bucket, those files can no longer be found there. Checkstack asks before it saves such a change. Move the files to another option first, or copy them to the new folder or bucket yourself.

## Move stored files

After you choose another place, files that were stored earlier stay where they were. Click **Move N files to ...** to move them:

- Each file is read, checked against its SHA-256, written to the new place, confirmed, and only then removed from the old one.
- Progress shows live and survives a restart or a lost server: an interrupted move is resumed automatically.
- If a file is missing from its old place, the move stops with the reason and leaves everything as it was.
- Reads keep working during the move. You cannot choose yet another place until it finishes.

## Clean up unused files

Each feature tells the platform which files it still uses. **Clean up unused files** (per feature, under **What is stored**) deletes files that are unused **and** older than 24 hours. A clean-up also runs automatically once a day. The files of a feature that does not say what it uses are never cleaned up. The card shows the last run and the total reclaimed.

## Turn large files off

Choose **Nowhere (large files are off)** in **Where new large files go**. Files that no feature uses anymore are deleted first, even if they are younger than 24 hours, so an upload you no longer need does not block this. If a feature still uses a stored file, Checkstack refuses to turn large files off. Remove the file where it is used, for example by uninstalling the speech engine, then try again.

## Upgrading from script-package storage

Script packages used to have their own storage settings. On upgrade:

- Archives stored in PostgreSQL are imported into **Small files** automatically at startup, with no reinstall. The old tables are left untouched.
- Archives in S3 configured with `CHECKSTACK_SCRIPT_PACKAGES_S3_*` environment variables are imported the same way while those variables are still set. Afterwards remove the variables and set up **S3-compatible storage** here if you want S3 for small files.
- An archive that cannot be read from its old store is republished from the registry automatically.
