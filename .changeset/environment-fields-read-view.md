---
"@checkstack/catalog-frontend": minor
---

Team members can now view the key/value fields of every environment they can attach their systems to. Attaching a system to an environment is authorized by managing the system, so a team-scoped user may attach an environment another team owns, but until now its field values were only visible in the owner-only Edit dialog. Rows on **Catalog -> Environments** that you cannot edit (another team's environment, or a GitOps-managed one) now offer a read-only **View fields** action listing the environment's key/value pairs.

No backend authorization change: environment reads (`listEnvironments` / `getEnvironment`) were already unfiltered and returned the fields to every reader. A new contract drift-guard test in `catalog-common` pins that environment reads stay at least as broad as the attach rule. Environment fields are not secret; keep credentials in the secret store (`${{ secrets.NAME }}`).
