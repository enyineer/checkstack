---
"@checkstack/secrets-frontend": minor
"@checkstack/secrets-common": minor
---

The secrets storage backend is now set up on its own page, `/settings/secrets/backend/setup`, built on the shared connector setup kit, instead of in a drawer on the secrets page. The secrets page keeps a compact status strip (active backend, last check, and a "Change backend" or "Edit settings" link). The setup page lists the backends as cards (the active one badged "Active"), shows the chosen backend's settings in sections, and can test the draft without saving it. Saving an untested draft is allowed (the save bar says "Not tested yet") and a failed test only warns. Picking another backend adds a Switch section that explains what happens to existing secrets (they are not copied, they stay in the old backend, and every `${{ secrets.NAME }}` reference resolves in the new one) and needs an explicit confirmation before the switch can be saved. After a save the new backend is checked once and the page returns to the secrets list.

`@checkstack/secrets-common` declares the new `backendSetup` sub-route on the secrets settings page.
