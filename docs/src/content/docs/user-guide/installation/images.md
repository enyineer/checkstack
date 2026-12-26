---
title: Container images
description: The four Checkstack container images, what each one runs, and which ones you need for Browser checks.
---

Checkstack publishes four container images. Two run the Checkstack server and two run a satellite, and each pair has a standard image and a `-browser` image. The `-browser` images add Chromium (Debian's current build, its version recorded in the image) so they can run Browser checks. Everything else is identical, so pick the standard image unless you need Browser checks.

## The four images

| Image | What runs | Browser checks | Use it when |
| --- | --- | --- | --- |
| `ghcr.io/enyineer/checkstack` | The full Checkstack server: UI, API, migrations and the scheduler. | No | You run Checkstack and do not need Browser checks on the server itself. |
| `ghcr.io/enyineer/checkstack-browser` | The same server plus Chromium, on a Debian runtime. | Yes | Browser checks should run on the Checkstack server. |
| `ghcr.io/enyineer/checkstack-satellite` | The satellite agent: no UI and no database. You install it inside another network, and it runs checks from there and reports back. | No | You want checks to run from another network or location. |
| `ghcr.io/enyineer/checkstack-satellite-browser` | The satellite agent plus Chromium. | Yes | Browser checks should run from that satellite's network. |

The `-browser` images are much larger than the standard ones: Chromium and a Debian runtime replace the small Alpine base. The images are published as multi-arch manifests, so `docker pull` picks the right architecture for your host.

> [!NOTE]
> A satellite is not a second Checkstack server. It has no UI and no database, and it only connects out to your core. See [Connect a satellite](/checkstack/user-guide/guides/connect-a-satellite/).

## Which do I need?

A Browser check runs on whichever location it is assigned to: the Checkstack server ("Local"), one or more satellites, or both. The location needs the `-browser` variant. Work through the list:

1. You run the Checkstack server: start with `checkstack`.
2. Browser checks should run on the server itself: use `checkstack-browser` instead.
3. You want checks to run from another network: also run one or more satellites, from `checkstack-satellite`.
4. Browser checks should run from a satellite's network: run that satellite from `checkstack-satellite-browser`.

You can mix variants. For example, run the server from `checkstack` and a single satellite from `checkstack-satellite-browser`, then assign your Browser checks only to that satellite.

## What happens with the wrong image

A node on a standard image has no browser. Checkstack tells you instead of failing silently:

- In the health-check editor, a Browser check says which location has no browser, for example **The Checkstack server has no browser installed.**, and **Where it runs** says the same at each location that cannot run it. You cannot newly pick an unavailable location.
- Saving a check that targets a satellite on the standard image is refused with a message that names the satellite.
- The satellite's **Edit** dialog lists the check types it cannot run.

To switch an existing deployment, change the image name and keep every other setting, for example in Docker:

```bash
# Server with Browser checks
docker pull ghcr.io/enyineer/checkstack-browser:<version>

# Satellite with Browser checks
docker pull ghcr.io/enyineer/checkstack-satellite-browser:<version>
```

The browser variants need the same container settings as script checks, plus `--device /dev/net/tun`. See [Run browser checks](/checkstack/user-guide/guides/run-browser-checks/#container-settings) for the full list.

## Versions

All four images are built and tagged together on every release, so a given version tag exists for each of them. A release candidate is tagged with its version only; `latest` is always the newest release. Pin the same version on the server and on every satellite. The version of your server is on the [About page](/checkstack/user-guide/reference/ui-tour/#about), and the command that Checkstack shows for a new satellite already has it. See [Upgrading](/checkstack/user-guide/installation/upgrading/) for the versioning policy.
