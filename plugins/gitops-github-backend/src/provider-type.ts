import { gitProviderConfigForm } from "@checkstack/gitops-common";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import { githubScraper } from "./github-scraper";
import { deriveGitHubSourceUrl } from "./source-url";

/** The config form: the shared Git-host fields in GitHub's wording. */
export const githubProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-org or my-org/my-repo",
  targetDescription:
    "An organization or user to scan every repository of, or owner/repo for one repository.",
  baseUrlPlaceholder: "https://github.example.com/api/v3",
  baseUrlDescription: "GitHub Enterprise Server",
  tokenPlaceholder: "ghp_...",
  tokenDescription:
    "A token that can read the repositories' contents. Needed for private repositories; those of a user need a token of that user. Stored encrypted, never shown again.",
});

/**
 * The GitHub provider type. Its stored id is `gitops-github.github`: the contributing
 * plugin's id qualifies the local id.
 */
export const githubProviderType: GitOpsProviderType = {
  id: "github",
  label: "GitHub",
  description: "github.com or GitHub Enterprise Server.",
  icon: "Github",
  configForm: githubProviderForm,
  scraper: githubScraper,
  sourceUrl: ({ baseUrl, repository, filePath }) =>
    deriveGitHubSourceUrl({ baseUrl, repository, filePath }),
};
