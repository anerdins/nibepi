# Learnings

- On the serial (F-series) path, s32 values are combined with JS bit operators and are already
  signed; upstream's `- 4294967294` only hit the value 2147483647. In `decodeS` (S-series) the
  formula was really off by two.
- Alarm 45001 holds only the most severe current alarm; a second, more severe alarm hides 251.
- Upstream checked the alarm only when the pump sent its product-info message (0x6D) and did
  not verify that the reset worked.
- The write token (0x6B) carries one write; with LIFO, a busy flow could starve older writes.
- MQTT messages handed to `setData` were Buffers; `Number(buffer)` happens to work, but a
  Buffer stored in `config.json` becomes `{"type":"Buffer","data":[...]}` and `Number()` of it
  is NaN (curve adjustment silently stopped).
- Upstream issue #38 (Mar 2025) "Incorrect and missing entity attributes in Home Assistant" is
  the same problem as the owner's.
- VVM500.json has 14 titles used by several registers (night cooling, F135 relay status, BT22,
  cut-off frequency); HA would suffix entity ids `_2` in random order, so ids include the
  register number for those.
- A `map` in a model entry changes the published MQTT state from the number to the text
  (`register[index].data = valueMap` in the decoder); anything reading it numerically breaks.
- On the owner's Pi (2026-12-11 log) flows write registers about 1 s before the model is
  loaded ("Nibe VVM500 connected"); upstream dropped those writes ("Register dont exist").
  "Error: Register (40047/40071) not in database" at start is the harmless supply-sensor probe
  in config_node.js (VVM500 has neither).
- Model files: 1226 kWh registers across all models; 16-bit kWh/Wh registers are settings
  (meter factors), not counters. Some model files contain a broken `�C` unit.
