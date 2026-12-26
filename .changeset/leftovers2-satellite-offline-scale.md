---
"@checkstack/satellite-backend": minor
---

Satellite offline detection is fixed for several core pods. A late close of a satellite's old WebSocket on one pod (a rolling deploy, after the satellite reconnected to another pod) no longer marks it disconnected, which had hidden every later outage of that satellite from the heartbeat monitor. A heartbeat on a socket the record calls disconnected or lost re-applies the connected edge (and clears its offline problem). A satellite that disconnects cleanly and stays away past its offline threshold is now reported offline, as documented. A failed "Satellite offline" problem report is retried on the next check instead of being dropped.

The `satellites` table gains `last_connection_event_at` and `connection_id` (migration 0005); satellites that already had a connection edge get the upgrade time as their edge time, so one that stays disconnected is reported offline once its threshold passes after the upgrade.
