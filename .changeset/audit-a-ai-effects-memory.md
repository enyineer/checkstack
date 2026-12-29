---
"@checkstack/ai-backend": patch
---

Assistant memories follow the access of the system they belong to.

- Memories of a private system are only visible to people who can see that system, also when somebody holds a platform-wide rule for systems.
- Saving a memory only replaces a similar one that you may change: your own, or any memory of a system you manage. Otherwise it is stored next to it. An unattended AI action never replaces a memory that always applies.
- An update keeps the tags and the "always apply" mark it does not mention, and the card shows the text before and after.
