import { gitProviderConfigForm } from "@checkstack/gitops-common";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import { gitlabScraper } from "./gitlab-scraper";
import { deriveGitLabSourceUrl } from "./source-url";

/** The config form: the shared Git-host fields in GitLab's wording. */
export const gitlabProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-group or my-group/my-project",
  targetDescription:
    "A group to scan every project of, or the path of one project (group/sub-group/project).",
  baseUrlPlaceholder: "https://gitlab.example.com/api/v4",
  baseUrlDescription: "self-managed GitLab",
  tokenPlaceholder: "glpat-...",
  tokenDescription:
    "A token with the read_api and read_repository scopes. Needed for private projects. Stored encrypted, never shown again.",
});

/**
 * The GitLab provider type. Its stored id is `gitops-gitlab.gitlab`: the contributing
 * plugin's id qualifies the local id.
 */
export const gitlabProviderType: GitOpsProviderType = {
  id: "gitlab",
  label: "GitLab",
  description: "gitlab.com or self-managed GitLab.",
  icon: "Gitlab",
  configForm: gitlabProviderForm,
  scraper: gitlabScraper,
  sourceUrl: ({ baseUrl, repository, filePath }) =>
    deriveGitLabSourceUrl({ baseUrl, repository, filePath }),
};
