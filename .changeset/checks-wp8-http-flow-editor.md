---
"@checkstack/healthcheck-http-frontend": minor
"@checkstack/healthcheck-http-common": minor
"@checkstack/healthcheck-http-backend": minor
---

New step editor for HTTP flow checks, replacing the JSON text editor of the `steps` field. Steps are cards (`POST /login`, name, last test result) with a panel (a bottom sheet on a phone) holding Request, Extract and Assertions tabs. Paste a cURL command as a step or into a URL field, complete `${{ steps.<id>.<name> }}` and `${{ env.NAME }}` as you type, pick a stored secret with "Insert secret" (the editor keeps the flow's secret mapping in step, which is now hidden in the form), see the variables of earlier steps, test the flow, open a step's masked request and response from its badge, and "Run up to this step". Step ids are made from the step names and renaming updates the references of later steps. A step assertion may now carry `id`, `match`, `index` and `optional`, which the compiled rules honor.

Problems across steps (a reference to a later step, duplicate ids, an unmapped secret) now block Save. `{{` in a step field also offers the check's own values (`check.*`, `system.*`, `environment.*`), "Insert secret" writes at the caret or over the selection, and the secret picker can create a new secret (name and value) through the secrets settings when the caller may create secrets.
