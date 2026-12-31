import { gitProviderConfigForm } from "@checkstack/gitops-common";

/**
 * Provider forms for the frontend tests: shaped like the ones the GitHub and
 * GitLab provider-type plugins contribute (the platform ships none itself).
 */
export const githubProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-org or my-org/my-repo",
  targetDescription:
    "An organization or user, or owner/repo for one repository.",
  baseUrlPlaceholder: "https://github.example.com/api/v3",
  baseUrlDescription: "GitHub Enterprise Server",
  tokenPlaceholder: "ghp_...",
  tokenDescription: "A token that can read the repositories' contents.",
});

export const gitlabProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-group or my-group/my-project",
  targetDescription: "A group, or the path of one project.",
  baseUrlPlaceholder: "https://gitlab.example.com/api/v4",
  baseUrlDescription: "self-managed GitLab",
  tokenPlaceholder: "glpat-...",
  tokenDescription: "A token with the read_api scope.",
});
