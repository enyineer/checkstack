---
"@checkstack/scripts": patch
---

New plugins from the templates send their requests through the shared clients, which limit the size of an answer. A new check type also refuses cloud-metadata and link-local addresses, and the address fields of new sign-in, integration and notification plugins ask for the saved secrets again when they change.
