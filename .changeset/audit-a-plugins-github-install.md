---
"@checkstack/backend": minor
"@checkstack/common": minor
---

Installing a plugin from a GitHub release now works for private repositories: the file is downloaded through the GitHub API, which accepts the access token.

An access token is only sent to the host it belongs to. That is `api.github.com`, unless the environment variable with the same name plus `_HOST` names another host. A token variable must be `GITHUB_TOKEN` or start with `GITHUB_TOKEN_`.

If you install plugins from GitHub Enterprise with a token, set the host once, for example `GITHUB_TOKEN_HOST=github.example.com`. If your token variable has another name, rename it. Plugins that are already installed are not affected.
