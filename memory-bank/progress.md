# Progress

## Landed
- 2026-12-10, 1.2.2: alarm-251 reset with polling, priority, retries and hourly limit;
  FIFO write queue; HA discovery (unique_id, device, availability, classes, state classes,
  resend); MQTT fixes (retained commands, non-numeric payloads, adjust_s1/s2 Buffer, single
  client); s32/s8 decoding and missing-sensor values; cloud ping opt-in; safe model require;
  unit tests for `lib/ha.js`.
- 2026-12-10, 1.2.2: writable registers as HA number/switch/select (`mqtt.discovery_writable`),
  background reading of unpolled writable registers.
- 2026-12-10: owner's VVM500.json taken over; duplicate titles get unique HA entity ids
  (`ha.duplicateTitles`); owner's node-red-contrib-nibepi changes reviewed and merged there
  (see that repo's `docs/PLAN.md`).
- 2026-12-11: `ha_options` (HA-only value names) for 9 VVM500 mode registers → select entities.
- 2026-12-11: owner installed 1.2.2 on the Pi; it starts, VVM500 detected (891 registers,
  firmware 9710), alarm 251 was reset at start. Writes before the model load are now queued.

## Not tested on hardware
- 1.2.2 runs on the owner's pump since 2026-12-11; not yet confirmed: alarm-251 reset
  over time, HA entities, writable entities, queued writes after start.

## Known gaps
- RMU40 writable registers are not read in the background.
- `docker/nibepi/index.js` is an old copy and has none of the fixes.
- S-series reads one register, so 32-bit values are wrong there.
