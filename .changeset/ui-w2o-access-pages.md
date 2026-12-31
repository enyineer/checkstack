---
"@checkstack/auth-frontend": major
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
---

Nothing about access changes any more without "Save changes" or a question that says who loses what.

- Users and applications: roles are chosen in one dialog, "Edit roles". Making somebody an administrator asks first.
- Teams: removing a member, a system or a role asks first and names the people who lose access, and whether you lose it yourself. The team page says "Other things this team can change" and "What members may create".
- Roles: the editor shows permissions by area with the levels See, Edit, Manage and Administer. A role that allows nothing says so.
- "Guest access" is now "Visitors": a list of choices and one "Save changes".
- "MCP server" moved out of Sign-in to its own page "AI tools" (`/settings/ai-tools`). The old address redirects.
- "Who can manage this" and "Owning team" are the names everywhere, and teams with access through a system are listed first.
- API tokens and link requests use the shared list, with cards on a phone. Sessions say "Sign out", connected apps "Disconnect".

BREAKING CHANGES:

- `TeamAccessEditor` needs `subject`, the words for the thing its questions name. `inheritedFrom` replaces `inheritsAccessFrom`.
- `ScopeToTeamAction`, `BulkScopeToTeamAction` and `ScopeToTeamDialog` need `noun`.
- `ResourcePickerCombobox` takes `value` and `onValueChange`.
