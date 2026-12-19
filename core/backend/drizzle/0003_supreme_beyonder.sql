-- The metadata plugin id a backend package registered under (`plugin_<id>`
-- schema, `<id>.*` access rules). Backfill: nothing in SQL knows it; every
-- instance writes it for each backend package it loads, and the platform loads
-- every enabled package at boot, so existing rows are filled on the first start
-- after the upgrade. A row never loaded keeps NULL and is handled explicitly.
ALTER TABLE "plugins" ADD COLUMN "metadata_plugin_id" text;
