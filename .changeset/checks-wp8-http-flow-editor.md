---
"@checkstack/healthcheck-http-frontend": minor
"@checkstack/healthcheck-http-common": minor
"@checkstack/healthcheck-http-backend": minor
---

New step editor for HTTP flow checks, replacing the JSON text editor of the `steps` field. Steps are cards (`POST /login`, name, last test result) with a panel (a bottom sheet on a phone) holding Request, Extract and Assertions tabs. Paste a cURL command as a step or into a URL field, complete `${{ steps.<id>.<name> }}` and `${{ env.NAME }}` as you type, pick a stored secret with "Insert secret" (the editor keeps the flow's secret mapping in step, which is now hidden in the form), see the variables of earlier steps, test the flow, open a step's masked request and response from its badge, and "Run up to this step". Step ids are made from the step names and renaming updates the references of later steps. A step assertion may now carry `id`, `match`, `index` and `optional`, which the compiled rules honor.
