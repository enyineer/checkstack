---
"@checkstack/auth-backend": minor
---

**What visitors can open is what the Visitors page says, and "Nothing" closes it for good.**

- The public defaults (published status pages, public dashboards, wall screens) apply until an administrator saves a choice for visitors. From then on no start, upgrade or newly installed plugin opens anything else. `role.access_chosen_at` records it (new migration); instances whose administrator had taken a default away, or had given visitors a permission, count as chosen.
- While nobody has chosen, the public default of a plugin installed at runtime opens at once instead of at the next start.
- The preview of a role change names what single access rules open, so taking a default away is listed as lost and granting its permission is not listed as gained.
- Nobody gains or loses access through the upgrade.

State: the choice lives in the `role` table and is read under a row lock, so every pod decides the same.
