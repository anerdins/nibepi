# Changelog

All notable changes of this fork. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Details: [docs/FORK.md](docs/FORK.md).

## [Unreleased]

### Security
- MQTT library updated from 4.3 to 5.17 (`npm audit`: vulnerable `glob` via `help-me`).
  Needs Node.js 18 or newer.

### Changed
- VVM500 model file updated by the owner: 22 registers added (among them the blocked
  frequency bands 48665–48669, 49389–49429), 6 removed (48659–48664), 5 changed (40043 title,
  41928, 44065, 47046, 48467 limits).

### Added
- Home Assistant: modes of the VVM500 (hot water comfort mode, operational mode, heat medium
  pump mode, temporary lux, holiday, preset flow, price source, date/time format) appear as a
  select with names instead of a number field when `discovery_writable` is on. The MQTT value
  stays numeric. Other models can get the same with `ha_options` in their model file.

### Fixed
- A register for which the pump reports "no sensor value" (e.g. -32768) is logged as an
  error once per hour instead of being dropped silently.
- Writes sent right after Node-RED starts, before the pump's register list is loaded, are
  queued and sent once it is loaded (they were dropped with "Register dont exist").
- Home Assistant: registers with the same title (e.g. several "Night cooling" registers) no
  longer collide; their entity id and name get the register number.

## [1.2.2] - 2026-12-10

### Fixed
- Automatic reset of alarm 251 is reliable: alarm 45001 is polled, the reset is sent with
  priority and repeated (limited per hour) until the alarm is gone.
- The write queue to the pump is first-in-first-out instead of last-in-first-out.
- Home Assistant discovery: `unique_id`, device, availability, correct device and state
  classes and units; discovery is resent after reconnects and HA restarts.
- `adjust_s1`/`adjust_s2` set over MQTT no longer break after a restart.
- Retained MQTT `set` messages are no longer written to the pump on every reconnect.
- Non-numeric MQTT payloads are ignored instead of becoming `NaN`.
- Only one MQTT client at a time (commands could run twice).
- `s32` and `s8` decoding; missing-sensor values are not published.
- An unsupported pump model no longer crashes NibePi.

### Added
- Writable registers as Home Assistant `number`/`switch`/`select` entities
  (`mqtt.discovery_writable`: `true` for all, or a list), read in the background
  (`mqtt.discovery_writable_interval_s`).
- Options `system.alarm_reset`, `system.telemetry`, `mqtt.set_allowlist`.
- MQTT topics `<topic>status` and `<topic>alarm_reset`.
- Unit tests (`npm test`).

### Changed
- The cloud ping to Anerdins is opt-in (`system.telemetry`), default off.
- The value topic `<topic><register>` is retained.
- New discovery topic `homeassistant/sensor/nibepi_<id>/<register>/config`; the old one is cleared.
