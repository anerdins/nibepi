'use strict';
// Run with: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const ha = require('../lib/ha');

test('toSigned: s32 two complement, including the old off-by-two cases', () => {
    assert.strictEqual(ha.toSigned('s32', 4294967295), -1);
    assert.strictEqual(ha.toSigned('s32', 4294967294), -2);
    assert.strictEqual(ha.toSigned('s32', 2147483647), 2147483647);
    assert.strictEqual(ha.toSigned('s32', 2147483648), -2147483648);
    // Values built with JS bit operators are already signed and stay as they are.
    assert.strictEqual(ha.toSigned('s32', -1500), -1500);
});

test('toSigned: s16, s8 and u32', () => {
    assert.strictEqual(ha.toSigned('s16', 65535), -1);
    assert.strictEqual(ha.toSigned('s16', 32767), 32767);
    assert.strictEqual(ha.toSigned('s16', -5), -5);
    assert.strictEqual(ha.toSigned('s8', 128), -128);
    assert.strictEqual(ha.toSigned('s8', 255), -1);
    assert.strictEqual(ha.toSigned('s8', 127), 127);
    assert.strictEqual(ha.toSigned('s8', 65535), -1);
    assert.strictEqual(ha.toSigned('u32', -1), 4294967295);
    assert.strictEqual(ha.toSigned('u16', 65535), 65535);
});

test('isSentinel: missing-sensor values', () => {
    assert.strictEqual(ha.isSentinel('s16', -32768), true);
    assert.strictEqual(ha.isSentinel('s16', -400), false);
    assert.strictEqual(ha.isSentinel('u16', 65535), false);
});

test('parseNumberPayload', () => {
    assert.strictEqual(ha.parseNumberPayload(Buffer.from('21,5')), 21.5);
    assert.strictEqual(ha.parseNumberPayload(Buffer.from(' -3 ')), -3);
    assert.strictEqual(ha.parseNumberPayload(Buffer.from('unavailable')), undefined);
    assert.strictEqual(ha.parseNumberPayload(Buffer.from('')), undefined);
});

test('coerceNumber repairs Buffers stored in the config', () => {
    const stored = JSON.parse(JSON.stringify({ v: Buffer.from('2') })).v;
    assert.deepStrictEqual(stored, { type: 'Buffer', data: [50] });
    assert.strictEqual(ha.coerceNumber(stored), 2);
    assert.strictEqual(ha.coerceNumber(Buffer.from('-1.5')), -1.5);
    assert.strictEqual(ha.coerceNumber('3'), 3);
    assert.strictEqual(ha.coerceNumber(4), 4);
});

test('isCommandAllowed: retained commands and allowlist', () => {
    assert.strictEqual(ha.isCommandAllowed(['47011', 'set'], true, []), false);
    assert.strictEqual(ha.isCommandAllowed(['47011', 'set'], false, []), true);
    assert.strictEqual(ha.isCommandAllowed(['47011', 'set'], false, ['47011']), true);
    assert.strictEqual(ha.isCommandAllowed(['47012', 'set'], false, [47011]), false);
    assert.strictEqual(ha.isCommandAllowed(['47011', 'get'], true, ['1']), true);
    assert.strictEqual(ha.isCommandAllowed(['40004'], true, []), true);
    assert.strictEqual(ha.isCommandAllowed(['40004', 'add'], true, []), false);
});

test('describeUnit maps NIBE units to Home Assistant', () => {
    assert.deepStrictEqual(ha.describeUnit({ unit: '°C', size: 's16' }),
        { unit: '°C', device_class: 'temperature', state_class: 'measurement' });
    assert.strictEqual(ha.describeUnit({ unit: 'ºC' }).unit, '°C');
    assert.strictEqual(ha.describeUnit({ unit: 'A' }).device_class, 'current');
    assert.strictEqual(ha.describeUnit({ unit: 'W' }).device_class, 'power');
    assert.strictEqual(ha.describeUnit({ unit: 'V' }).device_class, 'voltage');
    assert.strictEqual(ha.describeUnit({ unit: 'Hz' }).device_class, 'frequency');
    assert.deepStrictEqual(ha.describeUnit({ unit: '%RH' }),
        { unit: '%', device_class: 'humidity', state_class: 'measurement' });
    assert.deepStrictEqual(ha.describeUnit({ unit: 'l/m' }),
        { unit: 'L/min', device_class: 'volume_flow_rate', state_class: 'measurement' });
    assert.deepStrictEqual(ha.describeUnit({ unit: ' ' }), {});
    assert.deepStrictEqual(ha.describeUnit({ unit: '' }), {});
    assert.deepStrictEqual(ha.describeUnit({ unit: '1' }), {});
    assert.deepStrictEqual(ha.describeUnit({ unit: '°C', map: [{ 0: 'Off' }] }), {});
});

test('describeUnit: counters versus settings', () => {
    assert.deepStrictEqual(ha.describeUnit({ unit: 'kWh', size: 'u32', titel: 'Heat Meter - Heat Cpr EP14' }),
        { unit: 'kWh', device_class: 'energy', state_class: 'total_increasing' });
    assert.deepStrictEqual(ha.describeUnit({ unit: 'Wh', size: 'u16', titel: 'Energy Meter Factor X22' }),
        { unit: 'Wh' });
    assert.deepStrictEqual(ha.describeUnit({ unit: 'h', size: 'u32', titel: 'EB101-EP14 Tot. op.time compr' }),
        { unit: 'h', device_class: 'duration', state_class: 'total_increasing' });
    assert.deepStrictEqual(ha.describeUnit({ unit: 'h', size: 'u8', titel: 'Fan return time 1' }),
        { unit: 'h', device_class: 'duration', state_class: 'measurement' });
    assert.strictEqual(ha.describeUnit({ unit: 'secs' }).unit, 's');
    assert.strictEqual(ha.describeUnit({ unit: 'days' }).unit, 'd');
});

test('discoveryPayload has unique_id, device, availability and keeps the entity id', () => {
    const reg = { register: '40004', titel: 'BT1 Outdoor Temperature', unit: '°C', size: 's16', mode: 'R' };
    const p = ha.discoveryPayload(reg, { topic: 'nibe/', systemId: 'abc123', model: 'VVM500', firmware: 9443, version: '1.2.2' });
    assert.strictEqual(p.unique_id, 'nibepi_abc123_40004');
    assert.strictEqual(p.default_entity_id, 'sensor.nibe_bt1_outdoor_temperature');
    assert.strictEqual(p.state_topic, 'nibe/40004');
    assert.strictEqual(p.availability_topic, 'nibe/status');
    assert.deepStrictEqual(p.device.identifiers, ['nibepi_abc123']);
    assert.strictEqual(p.device.name, 'NIBE VVM500');
    assert.strictEqual(p.device.sw_version, '9443');
    assert.strictEqual(p.device_class, 'temperature');
    assert.strictEqual(p.state_class, 'measurement');
    assert.strictEqual(ha.discoveryTopic('abc123', reg), 'homeassistant/sensor/nibepi_abc123/40004/config');
    assert.strictEqual(ha.legacyDiscoveryTopic(reg), 'homeassistant/sensor/40004/config');
});

test('discoveryPayload leaves out unit fields for unitless registers', () => {
    const p = ha.discoveryPayload({ register: '45001', titel: 'Alarm', unit: '', size: 's16' },
        { topic: 'nibe/', systemId: 'x', model: 'VVM500' });
    assert.strictEqual('unit_of_measurement' in p, false);
    assert.strictEqual('device_class' in p, false);
    assert.strictEqual('state_class' in p, false);
});

test('slug handles umlauts and symbols', () => {
    assert.strictEqual(ha.slug('Värmepump BT1 (°C)'), 'varmepump_bt1_c');
});

test('systemIdFromMac matches the old cloud id', () => {
    const id = ha.systemIdFromMac('b8:27:eb:12:34:56');
    assert.match(id, /^[0-9a-f]{10}$/);
    assert.strictEqual(id, ha.systemIdFromMac('00:00:eb:12:34:56'));
});

test('alarmResetDecision: resets, waits, limits and forgets', () => {
    const state = {};
    const opts = { ids: [251], maxPerHour: 3, minIntervalMs: 120000 };
    let t = 1000000;
    assert.deepStrictEqual(ha.alarmResetDecision(251, t, state, opts), { reset: true, reason: 'reset' });
    assert.strictEqual(ha.alarmResetDecision(251, t + 30000, state, opts).reason, 'too_soon');
    assert.strictEqual(ha.alarmResetDecision(251, t + 120000, state, opts).reset, true);
    assert.strictEqual(ha.alarmResetDecision(251, t + 240000, state, opts).reset, true);
    assert.strictEqual(ha.alarmResetDecision(251, t + 360000, state, opts).reason, 'limit');
    // After an hour the old attempts no longer count.
    assert.strictEqual(ha.alarmResetDecision(251, t + 3600000 + 1, state, opts).reset, true);
    assert.strictEqual(ha.alarmResetDecision(162, t + 4000000, state, opts).reason, 'not_in_list');
    assert.strictEqual(ha.alarmResetDecision(0, t + 4000000, state, opts).reason, 'no_alarm');
    assert.deepStrictEqual(state.attempts, []);
});

test('safeModelName rejects paths', () => {
    assert.strictEqual(ha.safeModelName('VVM500'), 'VVM500');
    assert.strictEqual(ha.safeModelName('RMU40_S1'), 'RMU40_S1');
    assert.strictEqual(ha.safeModelName('../../etc/passwd'), undefined);
    assert.strictEqual(ha.safeModelName(undefined), undefined);
});

test('isWritableEntity: off, all, list and allowlist', () => {
    const rw = { register: '47011', mode: 'R/W' };
    const ro = { register: '40004', mode: 'R' };
    assert.strictEqual(ha.isWritableEntity(rw, false, []), false);
    assert.strictEqual(ha.isWritableEntity(rw, undefined, []), false);
    assert.strictEqual(ha.isWritableEntity(rw, true, []), true);
    assert.strictEqual(ha.isWritableEntity(ro, true, []), false);
    assert.strictEqual(ha.isWritableEntity(rw, ['47011'], []), true);
    assert.strictEqual(ha.isWritableEntity(rw, [47012], []), false);
    assert.strictEqual(ha.isWritableEntity(rw, true, ['47012']), false);
    assert.strictEqual(ha.isWritableEntity(rw, true, [47011]), true);
});

test('writableComponent and numberRange', () => {
    assert.strictEqual(ha.writableComponent({ min: '0', max: '1', factor: 1 }), 'switch');
    assert.strictEqual(ha.writableComponent({ min: '0', max: '1', factor: 10 }), 'number');
    assert.strictEqual(ha.writableComponent({ min: '0', max: '4', factor: 1, map: [{ 0: 'Normal' }] }), 'select');
    assert.strictEqual(ha.writableComponent({ min: '-10', max: '10', factor: 1 }), 'number');
    assert.deepStrictEqual(ha.numberRange({ min: '-30000', max: '30000', factor: 10, size: 's16' }), { min: -3000, max: 3000, step: 0.1 });
    // 0/0 means "no limit given": the size decides.
    assert.deepStrictEqual(ha.numberRange({ min: '0', max: '0', factor: 1, size: 'u8' }), { min: 0, max: 255, step: 1 });
    assert.deepStrictEqual(ha.numberRange({ min: '0', max: '0', factor: 10, size: 's8' }), { min: -12.8, max: 12.7, step: 0.1 });
});

test('discoveryEntity: number, switch, select and read-only', () => {
    const opts = { topic: 'nibe/', systemId: 'abc', model: 'VVM500' };
    const num = ha.discoveryEntity({ register: '47011', titel: 'Heat Offset S1', unit: '', size: 's8', factor: 1, mode: 'R/W', min: '-10', max: '10' }, opts, true);
    assert.strictEqual(num.component, 'number');
    assert.strictEqual(num.payload.command_topic, 'nibe/47011/set');
    assert.strictEqual(num.payload.default_entity_id, 'number.nibe_heat_offset_s1');
    assert.strictEqual(num.payload.min, -10);
    assert.strictEqual(num.payload.max, 10);
    assert.strictEqual(num.payload.step, 1);
    assert.strictEqual(num.payload.mode, 'box');
    assert.strictEqual(num.payload.entity_category, 'config');
    assert.strictEqual('state_class' in num.payload, false);
    const temp = ha.discoveryEntity({ register: '47398', titel: 'Room sensor setpoint S1', unit: '°C', size: 's16', factor: 10, mode: 'R/W', min: '50', max: '300' }, opts, true);
    assert.strictEqual(temp.payload.device_class, 'temperature');
    assert.strictEqual(temp.payload.unit_of_measurement, '°C');
    assert.strictEqual(temp.payload.min, 5);
    assert.strictEqual(temp.payload.step, 0.1);
    const sw = ha.discoveryEntity({ register: '40881', titel: '=+Adjust Affect system8', unit: '', size: 'u8', factor: 1, mode: 'R/W', min: '0', max: '1' }, opts, true);
    assert.strictEqual(sw.component, 'switch');
    assert.strictEqual(sw.payload.payload_on, '1');
    assert.strictEqual(sw.payload.state_off, '0');
    const sel = ha.discoveryEntity({ register: '47260', titel: 'Fan Mode', unit: '', size: 'u8', factor: 1, mode: 'R/W', min: '0', max: '2', map: [{ 0: 'Normal' }, { 1: 'Speed 1' }, { 2: 'Speed 2' }] }, opts, true);
    assert.strictEqual(sel.component, 'select');
    assert.deepStrictEqual(sel.payload.options, ['Normal', 'Speed 1', 'Speed 2']);
    assert.strictEqual(sel.payload.command_template, '{{ {"Normal":0,"Speed 1":1,"Speed 2":2}[value] }}');
    const ro = ha.discoveryEntity({ register: '47011', titel: 'Heat Offset S1', unit: '', size: 's8', factor: 1, mode: 'R/W' }, opts, false);
    assert.strictEqual(ro.component, 'sensor');
    assert.strictEqual('command_topic' in ro.payload, false);
    assert.strictEqual(ha.discoveryTopic('abc', { register: '47011' }, 'number'), 'homeassistant/number/nibepi_abc/47011/config');
});

test('duplicated titles get unique entity ids and names', () => {
    const regs = [
        { register: '48665', titel: 'Cut off frequency activated 2', mode: 'R/W', size: 'u8', factor: 1, min: '0', max: '1' },
        { register: '49389', titel: 'Cut off frequency activated 2', mode: 'R/W', size: 'u8', factor: 1, min: '0', max: '1' },
        { register: '40004', titel: 'BT1 Outdoor Temperature', mode: 'R', size: 's16', factor: 10, unit: '°C' },
    ];
    const dups = ha.duplicateTitles(regs);
    assert.equal(dups.size, 1);
    const opts = { topic: 'nibe/', systemId: 'abc', version: 'x', duplicates: dups };
    const a = ha.discoveryEntity(regs[0], opts, true).payload;
    const b = ha.discoveryEntity(regs[1], opts, true).payload;
    assert.notEqual(a.default_entity_id, b.default_entity_id);
    assert.match(b.default_entity_id, /_49389$/);
    assert.equal(b.name, 'Cut off frequency activated 2 (49389)');
    const c = ha.discoveryPayload(regs[2], opts);
    assert.equal(c.default_entity_id, 'sensor.nibe_bt1_outdoor_temperature');
});

test('ha_options make a select with numeric state and command', () => {
    const reg = { register: '47137', titel: 'Operational mode', mode: 'R/W', size: 'u8', factor: 1, min: '0', max: '2',
        ha_options: { 0: 'Auto', 1: 'Manual', 2: 'Add. heat only' } };
    const e = ha.discoveryEntity(reg, { topic: 'nibe/', systemId: 'abc', version: 'x' }, true);
    assert.equal(e.component, 'select');
    assert.deepEqual(e.payload.options, ['Auto', 'Manual', 'Add. heat only']);
    assert.match(e.payload.value_template, /"1":"Manual"/);
    assert.equal(e.payload.command_template, '{{ {"Auto":0,"Manual":1,"Add. heat only":2}[value] }}');
    assert.equal(e.payload.unit_of_measurement, undefined);
    // Not writable: stays a numeric sensor.
    assert.equal(ha.discoveryEntity(reg, { topic: 'nibe/', systemId: 'abc', version: 'x' }, false).component, 'sensor');
    // Broken option lists are ignored.
    assert.equal(ha.writableComponent({ ...reg, ha_options: [] }), 'number');
    assert.equal(ha.writableComponent({ ...reg, ha_options: { x: 'a' } }), 'number');
});
