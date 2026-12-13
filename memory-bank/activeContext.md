# Active context

_Last updated: 2026-12-10 (1.2.2)_

## 1.2.2 (2026-12-10) – first fork release
- Owner runs branch 1.2.1 of nibepi and node-red-contrib-nibepi (VVM 500, outdoor unit
  EB100-EP14). Asked for a review (bugs, security, edge cases) because the MQTT export does not
  give fully correct Home Assistant entities, then: "fixe alles".
- Owner: the automatic reset of alarm 251 is wanted, but it sometimes fails and the alarm
  "Komm.f. MODBUS - EB100-EP14" has to be reset by hand (example: 2026-12-10 01:04, reset 06:17).
- Done: see `progress.md` and `docs/FORK.md`.
- Next: owner installs branch 1.2.2 (node-red-contrib-nibepi branch 1.2.2 points to it), checks
  the HA entities (new device "NIBE VVM500", entity ids should stay `sensor.nibe_<title>`) and
  watches `<topic>alarm_reset` and the `Alarm` log at the next alarm 251.
- Owner asked whether writable registers can be controlled from HA and wants all of them:
  `mqtt.discovery_writable: true` (opt-in, default false) makes every writable register a
  number/switch/select entity; unpolled ones are read in the background (one per 10 s).
- Next for the owner: set `discovery: true` and `discovery_writable: true`; after ~75 min all
  ~450 writable VVM 500 registers should be in HA; check a few (heat offset, room setpoint).
- Owner adapted VVM500.json and node-red-contrib-nibepi files themselves; merged with fixes.
  Open to confirm on the pump: blocked frequency band 1 registers (48666 with 49413/49429, or
  48666/48668/48670, or 49397); 42395/42393 are heat-meter values, not compressor electricity.
- Open: whether HA accepts `default_entity_id` on the owner's HA version (fallback: entity ids
  get the device-name prefix); whether a set allowlist should be configured.
