# Decisions

| Date | What | Why | Alternatives |
|---|---|---|---|
| 2026-12-10 | Alarm reset repeats every 120 s, max 10 per hour, ids configurable (default 251) | owner wants the reset to work every time; the limit keeps a real defect visible (NIBE: contact the installer if it repeats) | unlimited retries; only on the 0x6D message (upstream) |
| 2026-12-10 | Write queue FIFO, priority to the front, identical writes deduplicated | LIFO let the reset wait behind newer writes | keep LIFO and only prioritise the reset |
| 2026-12-10 | New discovery topic with node id, old topic cleared, `default_entity_id` keeps `sensor.nibe_<title>` | collisions and missing unique_id; entity ids and history should survive | keep the old topic and only add unique_id |
| 2026-12-10 | Writable registers as HA entities: opt-in `discovery_writable` (true = all, or list); unpolled ones read in the background one per 10 s; `entity_category: config` | owner wants every register reachable from HA; adding ~450 registers to the round-robin polling would slow the important values to a ~15-min cycle | add them to the polling queue; only a hand-picked list (owner declined) |
| 2026-12-10 | Duplicate titles: register number appended to entity id and name in code, model titles left as the owner wrote them | general for all models; owner's files stay comparable to NIBE's export | rename titles in the JSON |
| 2026-12-11 | Value names for HA via new `ha_options` field, not `map` | `map` makes nibepi publish text instead of the number, which would break flows and FloorTwin reading these registers | add `map` entries; leave them as number fields |
| 2026-12-13 | mqtt 4.3 → ^5.17 | only way to clear the audit finding (glob via help-me); API used by nibepi unchanged, smoke test against a local broker identical | stay on 4.x and accept the moderate finding |
| 2026-12-10 | Cloud ping opt-in, default off | sends model/firmware/MAC-derived id over plain HTTP every 30 min | keep it, or remove it |
| 2026-12-10 | Retained MQTT commands are ignored; set allowlist optional (empty = all) | a retained `set` was written on every reconnect; an allowlist by default would break existing setups | allowlist required |
