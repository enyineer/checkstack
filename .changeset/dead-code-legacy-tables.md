---
"@checkstack/integration-backend": patch
"@checkstack/notification-backend": patch
---

Drop legacy storage nothing reads or writes any more, with forward-only migrations: the `delivery_logs` table (integration), and the `subscription_migrations` table and `notification_targets.legacy_group_id_template` column (notification).
