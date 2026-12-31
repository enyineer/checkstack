---
"@checkstack/auth-common": patch
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
---

A private resource always keeps a team that can open it. Deleting a team, or removing it from a resource, is refused while it is the only team that can open something private, and the message names what would be lost. Give another team access, or make it visible to everyone, and try again. Removing the last team in the **Access** section of a resource still ends its privacy first. If the team cannot be removed after that, the resource is private again.
