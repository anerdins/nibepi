/*
Pure helpers for decoding, Home Assistant MQTT discovery and the automatic alarm reset.
Kept free of I/O so that they can be tested with `node --test`.
*/
'use strict';
const crypto = require('crypto');

// ---------------------------------------------------------------- decoding

// Values the NIBE sends for a missing or broken sensor.
const SENTINELS = {
    s16: [-32768],
    s32: [-2147483648],
};

const toSigned = (size, data) => {
    if (typeof data !== 'number' || !Number.isFinite(data)) return data;
    if (size === 's32') {
        data = data >>> 0;
        if (data >= 2147483648) data = data - 4294967296;
    } else if (size === 's16') {
        data = data & 0xFFFF;
        if (data >= 32768) data = data - 65536;
    } else if (size === 's8') {
        // s8 arrives either as one byte (0..255) or sign-extended to 16 bit (0..65535).
        data = data & 0xFFFF;
        if (data >= 32768) {
            data = data - 65536;
        } else if (data >= 128 && data <= 255) {
            data = data - 256;
        }
    } else if (size === 'u32') {
        data = data >>> 0;
    }
    return data;
};

const isSentinel = (size, signedRaw) => {
    const list = SENTINELS[size];
    return list !== undefined && list.includes(signedRaw);
};

// ---------------------------------------------------------------- MQTT

// A number from an MQTT payload, or undefined when it is not one ("unavailable", "", "abc").
const parseNumberPayload = (payload) => {
    if (payload === undefined || payload === null) return undefined;
    const text = payload.toString().trim().replace(/,/g, '.');
    if (text === '') return undefined;
    const value = Number(text);
    return Number.isFinite(value) ? value : undefined;
};

// Config values that were stored as a Node Buffer turn into {type:"Buffer",data:[...]} in JSON.
const coerceNumber = (value) => {
    if (value === undefined || value === null) return value;
    if (Buffer.isBuffer(value)) return parseNumberPayload(value);
    if (typeof value === 'object' && value.type === 'Buffer' && Array.isArray(value.data)) {
        return parseNumberPayload(Buffer.from(value.data));
    }
    if (typeof value === 'string') return parseNumberPayload(value);
    return value;
};

// Command topics are never executed from a retained message: a retained ".../set" would be
// written to the heat pump again on every reconnect.
const isCommandAllowed = (parts, retained, allowlist) => {
    const command = ['set', 'add', 'remove'].find(c => parts.includes(c));
    if (command === undefined) return true;
    if (retained === true) return false;
    if (command === 'set' && Array.isArray(allowlist) && allowlist.length !== 0) {
        return allowlist.map(String).includes(String(parts[0]));
    }
    return true;
};

// The configured base topic, used exactly as configured (other topics are built by appending).
const normaliseTopic = (topic) => {
    if (topic === undefined || topic === null || topic === '') return 'nibe/';
    return String(topic);
};

// ---------------------------------------------------------------- discovery

const UNIT_ALIASES = {
    '°C': '°C', 'ºC': '°C', '�C': '°C', 'C': '°C',
    'secs': 's', 'sec': 's', 's': 's',
    'min': 'min', 'Min': 'min', 'mins': 'min',
    'h': 'h', 'hrs': 'h',
    'days': 'd', 'dagar': 'd',
    'Months': 'months',
    'l/m': 'L/min',
    '%RH': '%',
};
const NO_UNIT = ['', '1', 'n/a'];

const isCounter = (reg) => (reg.size === 'u32' || reg.size === 's32');
const looksTotal = (title) => /(^|\W)(tot\.?|total|accumulated)(\W|$)|op\.?\s?time|operating time|heat meter|energy \d+$/i.test(title || '');

// Unit, device class and state class Home Assistant accepts for a register.
const describeUnit = (reg) => {
    // Registers with a value map publish text, not numbers.
    if (Array.isArray(reg.map) && reg.map.length !== 0) return {};
    let raw = (reg.unit === undefined || reg.unit === null) ? '' : String(reg.unit).trim();
    if (NO_UNIT.includes(raw)) return {};
    const unit = UNIT_ALIASES[raw] !== undefined ? UNIT_ALIASES[raw] : raw;
    const out = { unit: unit, state_class: 'measurement' };
    switch (unit) {
        case '°C': out.device_class = 'temperature'; break;
        case 'A': out.device_class = 'current'; break;
        case 'V': out.device_class = 'voltage'; break;
        case 'W': case 'kW': out.device_class = 'power'; break;
        case 'Hz': out.device_class = 'frequency'; break;
        case 'bar': case 'kPa': out.device_class = 'pressure'; break;
        case 'L/min': out.device_class = 'volume_flow_rate'; break;
        case '%': if (raw === '%RH') out.device_class = 'humidity'; break;
        case 'kWh': case 'Wh':
            if (isCounter(reg)) {
                out.device_class = 'energy';
                out.state_class = 'total_increasing';
            } else {
                // 16-bit "kWh"/"Wh" registers are settings (meter factors), not counters.
                delete out.state_class;
            }
            break;
        case 's': case 'min': case 'h': case 'd':
            out.device_class = 'duration';
            if (isCounter(reg) && looksTotal(reg.titel)) out.state_class = 'total_increasing';
            break;
        default: break;
    }
    return out;
};

const slug = (text) => String(text || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// Stable id of this NibePi, from the MAC address (same value the old cloud ping used).
const systemIdFromMac = (mac) => {
    if (mac === undefined || mac === null) return undefined;
    const tail = String(mac).substr(String(mac).length - 8);
    const hash = crypto.createHash('md5').update(tail).digest('hex');
    return hash.substr(hash.length - 10);
};

const COMPONENTS = ['sensor', 'number', 'switch', 'select'];
const legacyDiscoveryTopic = (reg) => `homeassistant/sensor/${reg.register}/config`;
const discoveryTopic = (systemId, reg, component = 'sensor') =>
    `homeassistant/${component}/nibepi_${systemId}/${reg.register}/config`;

// Raw value range of a register size.
const SIZE_RANGE = {
    u8: [0, 255], s8: [-128, 127], u16: [0, 65535], s16: [-32768, 32767],
    u32: [0, 4294967295], s32: [-2147483648, 2147483647],
};

// Whether a writable register gets a controllable entity.
// setting: false (none), true (all writable registers) or a list of register numbers.
// A non-empty set allowlist always limits it, because other writes would be refused.
const isWritableEntity = (reg, setting, allowlist) => {
    if (reg.mode !== 'R/W') return false;
    if (Array.isArray(allowlist) && allowlist.length !== 0 && !allowlist.map(String).includes(String(reg.register))) return false;
    if (setting === true) return true;
    if (Array.isArray(setting)) return setting.map(String).includes(String(reg.register));
    return false;
};

// The Home Assistant platform for a writable register.
// Value names for Home Assistant only ("ha_options": {"0": "Auto", ...} in a model file).
// Unlike "map", the MQTT state stays numeric, so existing flows keep working.
const haOptions = (reg) => {
    const o = reg && reg.ha_options;
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
    const entries = Object.entries(o).filter(([k, v]) => Number.isFinite(Number(k)) && String(v).trim() !== '');
    return entries.length !== 0 ? entries.map(([k, v]) => [Number(k), String(v).trim()]) : undefined;
};

const writableComponent = (reg) => {
    if (Array.isArray(reg.map) && reg.map.length !== 0) return 'select';
    if (haOptions(reg) !== undefined) return 'select';
    const factor = Number(reg.factor) || 1;
    if (String(reg.min) === '0' && String(reg.max) === '1' && factor === 1) return 'switch';
    return 'number';
};

const numberRange = (reg) => {
    const factor = Number(reg.factor) || 1;
    let min = Number(reg.min);
    let max = Number(reg.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || (min === 0 && max === 0) || min >= max) {
        const range = SIZE_RANGE[reg.size] || SIZE_RANGE.s16;
        min = range[0];
        max = range[1];
    }
    return { min: min / factor, max: max / factor, step: 1 / factor };
};

// Titles that occur more than once in a register list (e.g. VVM500 has several
// "Night cooling" registers). Their entity ids and names get the register number.
const duplicateTitles = (registers) => {
    const seen = new Map();
    for (const r of (Array.isArray(registers) ? registers : [])) {
        const t = slug(r && (r.titel || r.register));
        seen.set(t, (seen.get(t) || 0) + 1);
    }
    return new Set([...seen].filter(([, n]) => n > 1).map(([t]) => t));
};

const isDuplicate = (reg, opts) => opts.duplicates instanceof Set && opts.duplicates.has(slug(reg.titel || reg.register));

// The entity id part after "nibe_", unique for duplicated titles.
const entitySlug = (reg, opts) => {
    const base = slug(reg.titel || reg.register);
    return isDuplicate(reg, opts) ? `${base}_${reg.register}` : base;
};

// The discovery payload for one register.
const discoveryPayload = (reg, opts) => {
    const topic = normaliseTopic(opts.topic);
    const systemId = opts.systemId;
    const model = opts.model || 'NibePi';
    const u = describeUnit(reg);
    const payload = {
        name: String(reg.titel || reg.register).trim() + (isDuplicate(reg, opts) ? ` (${reg.register})` : ''),
        unique_id: `nibepi_${systemId}_${reg.register}`,
        default_entity_id: `sensor.nibe_${entitySlug(reg, opts)}`,
        state_topic: topic + reg.register,
        availability_topic: topic + 'status',
        payload_available: 'online',
        payload_not_available: 'offline',
        device: {
            identifiers: [`nibepi_${systemId}`],
            name: `NIBE ${model}`,
            manufacturer: 'NIBE',
            model: model,
        },
        origin: { name: 'nibepi', sw_version: opts.version },
    };
    if (opts.firmware !== undefined && opts.firmware !== '') payload.device.sw_version = String(opts.firmware);
    if (u.unit !== undefined) payload.unit_of_measurement = u.unit;
    if (u.device_class !== undefined) payload.device_class = u.device_class;
    if (u.state_class !== undefined) payload.state_class = u.state_class;
    return payload;
};

// Component and payload for a register; writable registers become number, switch or select.
const discoveryEntity = (reg, opts, writable) => {
    const payload = discoveryPayload(reg, opts);
    if (writable !== true || reg.mode !== 'R/W') return { component: 'sensor', payload: payload };
    const topic = normaliseTopic(opts.topic);
    const component = writableComponent(reg);
    const name = entitySlug(reg, opts);
    payload.default_entity_id = `${component}.nibe_${name}`;
    payload.command_topic = topic + reg.register + '/set';
    payload.entity_category = 'config';
    delete payload.state_class;
    if (component === 'switch') {
        delete payload.unit_of_measurement;
        delete payload.device_class;
        Object.assign(payload, { payload_on: '1', payload_off: '0', state_on: '1', state_off: '0' });
    } else if (component === 'select') {
        delete payload.unit_of_measurement;
        delete payload.device_class;
        const options = [];
        const values = {};
        const numeric = !(Array.isArray(reg.map) && reg.map.length !== 0);
        const pairs = numeric ? haOptions(reg)
            : reg.map.map((entry) => { const key = Object.keys(entry)[0]; return [Number(key), String(entry[key])]; });
        for (const [key, label] of pairs) {
            if (!options.includes(label)) {
                options.push(label);
                values[label] = key;
            }
        }
        payload.options = options;
        if (numeric) {
            // The state topic carries the number; show its name (unknown values as they are).
            const names = {};
            for (const [label, key] of Object.entries(values)) names[String(key)] = label;
            payload.value_template = `{% set m = ${JSON.stringify(names)} %}{{ m[value | int(value) | string] if (value | int(value) | string) in m else value }}`;
        }
        // HA sends the option text; nibepi expects the number.
        payload.command_template = `{{ ${JSON.stringify(values)}[value] }}`;
    } else {
        Object.assign(payload, numberRange(reg), { mode: 'box' });
        // Number entities only know a subset of the sensor device classes; keep the safe ones.
        if (!['temperature', 'power', 'current', 'voltage', 'frequency', 'pressure', 'duration', 'humidity'].includes(payload.device_class)) {
            delete payload.device_class;
        }
    }
    return { component: component, payload: payload };
};

// ---------------------------------------------------------------- alarm reset

// Decides whether a reset of the current alarm may be sent now.
// state: {attempts: [timestamps]}; returns {reset, reason}.
const alarmResetDecision = (alarm, now, state, opts) => {
    const ids = (opts.ids || [251]).map(Number);
    const maxPerHour = opts.maxPerHour !== undefined ? opts.maxPerHour : 10;
    const minIntervalMs = opts.minIntervalMs !== undefined ? opts.minIntervalMs : 120000;
    if (alarm === undefined || alarm === null || Number(alarm) === 0) {
        state.attempts = [];
        return { reset: false, reason: 'no_alarm' };
    }
    if (!ids.includes(Number(alarm))) return { reset: false, reason: 'not_in_list' };
    state.attempts = (state.attempts || []).filter(t => now - t < 3600000);
    const last = state.attempts.length ? state.attempts[state.attempts.length - 1] : undefined;
    if (last !== undefined && now - last < minIntervalMs) return { reset: false, reason: 'too_soon' };
    if (state.attempts.length >= maxPerHour) return { reset: false, reason: 'limit' };
    state.attempts.push(now);
    return { reset: true, reason: 'reset' };
};

// Model names come from the bus or the config and go into require(); allow only plain names.
const safeModelName = (name) => (typeof name === 'string' && /^[A-Za-z0-9_]+$/.test(name)) ? name : undefined;

module.exports = {
    duplicateTitles,
    toSigned, isSentinel, parseNumberPayload, coerceNumber, isCommandAllowed, normaliseTopic,
    describeUnit, slug, systemIdFromMac, legacyDiscoveryTopic, discoveryTopic, discoveryPayload,
    COMPONENTS, isWritableEntity, writableComponent, numberRange, discoveryEntity,
    alarmResetDecision, safeModelName,
};
