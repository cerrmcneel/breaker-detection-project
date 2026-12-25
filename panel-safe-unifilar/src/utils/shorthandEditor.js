/**
 * Pure, immutable shorthand manipulation utilities for no-syntax circuit editing.
 *
 * All mutation helpers accept either:
 *   - raw PanelSafe shorthand text (string), OR
 *   - an array of circuit objects/strings (Array),
 * returning the updated value without mutating the input.
 */

const DEFAULT_FALLBACK_SPEC = {
  mcb: '16A',
  cable: '2.5mm²',
  tube: '20mm',
  power: '3450',
  length: '15',
};

const PIA_TOKEN_RE = /^\[(PIA|MCB)(?::[^\]]*)?\]$/i;
const CABLE_TOKEN_RE = /^[\d.,]+(?:mm²?)$/i;
const TUBE_TOKEN_RE = /^T\d+$/i;
const LENGTH_TOKEN_RE = /^L?(\d+(?:[.,]\d+)?)m$/i;
const POWER_TOKEN_RE = /^\d+(?:[.,]\d+)?W$/i;
const VOLTAGE_TOKEN_RE = /^\d+V$/i;

function normalizeCableToken(cable) {
  if (!cable) return '2.5mm';
  const cleaned = String(cable).trim().replace(/mm²/i, 'mm');
  return /mm$/i.test(cleaned) ? cleaned : `${cleaned}mm`;
}

function normalizeTubeToken(tube) {
  if (!tube) return 'T20';
  const cleaned = String(tube).trim();
  if (/^T\d+$/i.test(cleaned)) return cleaned.toUpperCase();
  const num = cleaned.match(/\d+/);
  return num ? `T${num[0]}` : 'T20';
}

function formatPreservedLength(rawLength) {
  const num = Number.parseFloat(String(rawLength ?? '15').replace(',', '.'));
  const base = Number.isFinite(num) && num > 0 ? num : 15;
  return String(Math.round(base * 10) / 10);
}

function parsePositiveDecimal(raw, unitSuffixRe = null) {
  if (raw === null || raw === undefined || raw === '') return null;
  let cleaned = String(raw).trim().replace(',', '.');
  if (unitSuffixRe) cleaned = cleaned.replace(unitSuffixRe, '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? cleaned : null;
}

function parsePositiveInteger(raw, prefixRe = null, suffixRe = null) {
  if (raw === null || raw === undefined || raw === '') return null;
  let cleaned = String(raw).trim();
  if (prefixRe) cleaned = cleaned.replace(prefixRe, '').trim();
  if (suffixRe) cleaned = cleaned.replace(suffixRe, '').trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 10);
  return Number.isFinite(num) && num > 0 ? String(num) : null;
}

function upsertPiaToken(parts, tokenRe, newToken) {
  const idx = parts.findIndex((p, i) => i > 0 && tokenRe.test(p));
  if (idx >= 0) {
    parts[idx] = newToken;
  } else {
    parts.push(newToken);
  }
}

function updatePiaLineSpecs(line, override) {
  if (!override || typeof override !== 'object') return line;
  const segments = line.trim().split('->').map((s) => s.trim());
  const firstSeg = segments[0];
  const match = firstSeg.match(/^\[(.*)\]$/);
  if (!match) return line;

  const parts = match[1].split(':').map((p) => p.trim());

  if ('section' in override) {
    const val = parsePositiveDecimal(override.section, /mm²?$/i);
    if (val) upsertPiaToken(parts, CABLE_TOKEN_RE, `${val}mm`);
  }
  if ('tube' in override) {
    const val = parsePositiveInteger(override.tube, /^T/i, /mm$/i);
    if (val) upsertPiaToken(parts, TUBE_TOKEN_RE, `T${val}`);
  }
  if ('length' in override) {
    const val = parsePositiveDecimal(override.length, /m$/i);
    if (val) upsertPiaToken(parts, LENGTH_TOKEN_RE, `${val}m`);
  }
  if ('power' in override) {
    const val = parsePositiveDecimal(override.power, /W$/i);
    if (val) upsertPiaToken(parts, POWER_TOKEN_RE, `${val}W`);
  }
  if ('voltage' in override) {
    const val = parsePositiveInteger(override.voltage, null, /V$/i);
    if (val) upsertPiaToken(parts, VOLTAGE_TOKEN_RE, `${val}V`);
  }

  segments[0] = `[${parts.join(':')}]`;
  return segments.join(' -> ');
}

function stripBakedOverrides(override) {
  if (!override || typeof override !== 'object') return undefined;
  const remaining = { __reviewed: true };

  if ('usage' in override) {
    remaining.usage = override.usage;
  }
  if ('section' in override && !parsePositiveDecimal(override.section, /mm²?$/i)) {
    remaining.section = override.section;
  }
  if ('tube' in override && !parsePositiveInteger(override.tube, /^T/i, /mm$/i)) {
    remaining.tube = override.tube;
  }
  if ('length' in override && !parsePositiveDecimal(override.length, /m$/i)) {
    remaining.length = override.length;
  }
  if ('power' in override && !parsePositiveDecimal(override.power, /W$/i)) {
    remaining.power = override.power;
  }
  if ('voltage' in override && !parsePositiveInteger(override.voltage, null, /V$/i)) {
    remaining.voltage = override.voltage;
  }

  return remaining;
}

/**
 * Persists per-circuit table overrides (`section`, `tube`, `length`, `power`, `voltage`)
 * directly into the matching `[PIA:...]` tokens of the shorthand text.
 */
export function syncCircuitOverrides(textCode, overridesByIndex = []) {
  if (!overridesByIndex || overridesByIndex.length === 0) {
    return String(textCode || '');
  }
  const hasAny = overridesByIndex.some(
    (o) => o && typeof o === 'object' && Object.keys(o).some((k) => k !== '__reviewed')
  );
  if (!hasAny) {
    return String(textCode || '');
  }

  const lines = normalizeShorthandLines(textCode);
  const piaIndices = findPiaLineIndices(lines);
  const nextLines = [...lines];

  piaIndices.forEach((lineIdx, idx) => {
    const override = overridesByIndex[idx];
    if (override && typeof override === 'object') {
      nextLines[lineIdx] = updatePiaLineSpecs(nextLines[lineIdx], override);
    }
  });

  return nextLines.join('\n');
}

/** Applies a move, split or delete to a list with one entry per circuit. */
function applyCircuitAction(entries, action = {}, copyOnSplit = true) {
  const nextEntries = [...entries];

  if (action.type === 'move') {
    const { fromIndex, toIndex } = action;
    if (
      fromIndex >= 0 &&
      toIndex >= 0 &&
      fromIndex < nextEntries.length &&
      toIndex < nextEntries.length &&
      fromIndex !== toIndex
    ) {
      const [moved] = nextEntries.splice(fromIndex, 1);
      nextEntries.splice(toIndex, 0, moved);
    }
  } else if (action.type === 'split') {
    const { index } = action;
    if (index >= 0 && index < nextEntries.length) {
      const orig = nextEntries[index];
      const dup = copyOnSplit && orig ? { ...orig } : undefined;
      nextEntries.splice(index + 1, 0, dup);
    }
  } else if (action.type === 'delete') {
    const { index } = action;
    if (index >= 0 && index < nextEntries.length) {
      nextEntries.splice(index, 1);
    }
  }
  return nextEntries;
}

/**
 * Remaps `manualValues` (keyed by parser node IDs) onto new node IDs after a move,
 * split, or delete operation so non-shorthand edits (e.g. custom `usage`) and reviewed
 * status follow their circuit instead of being erased or shifting to the wrong row.
 */
export function remapManualValues(oldIds, newIds, manualValues = {}, action = {}) {
  const entries = (oldIds || []).map((id) => manualValues[id]);
  const nextEntries = applyCircuitAction(entries, action);

  const nextManual = {};
  (newIds || []).forEach((id, idx) => {
    const entry = stripBakedOverrides(nextEntries[idx]);
    if (entry) {
      nextManual[id] = entry;
    }
  });
  return nextManual;
}

/**
 * Same for dragged label positions (`pia-<node id>`, `rcd-<node id>`). The other half of
 * a split circuit starts at the default position, and labels of deleted circuits are
 * dropped. RCDs keep their order in all three operations.
 */
export function remapNodeOffsets({
  offsets = {}, oldPiaIds = [], newPiaIds = [], oldRcdIds = [], newRcdIds = [], action = {},
}) {
  const next = {};
  Object.entries(offsets).forEach(([key, value]) => {
    if (!/^(?:pia|rcd)-/.test(key)) next[key] = value;
  });
  const pias = applyCircuitAction(oldPiaIds.map((id) => offsets[`pia-${id}`]), action, false);
  newPiaIds.forEach((id, idx) => {
    if (pias[idx]) next[`pia-${id}`] = pias[idx];
  });
  newRcdIds.forEach((id, idx) => {
    const moved = offsets[`rcd-${oldRcdIds[idx]}`];
    if (moved) next[`rcd-${id}`] = moved;
  });
  return next;
}

/**
 * Node IDs contain the line number (`node-<line>-<segment>`), so adding or removing a
 * line in the editor would hand typed values and label positions to another circuit.
 * This shifts the keys of the lines below the edit, and drops those of removed lines.
 * Returns the same object when nothing has to change.
 */
export function remapLineKeys(entries, oldText, newText) {
  const keys = Object.keys(entries || {});
  const before = String(oldText || '').split('\n');
  const after = String(newText || '').split('\n');
  const shift = after.length - before.length;
  if (keys.length === 0 || shift === 0) return entries;

  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1;
  }
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1;
    endAfter -= 1;
  }

  const next = {};
  keys.forEach((key) => {
    const match = key.match(/^((?:pia-|rcd-)?node-)(\d+)(-\d+)$/);
    if (!match) {
      next[key] = entries[key];
      return;
    }
    const line = Number(match[2]);
    if (line >= endBefore) {
      next[`${match[1]}${line + shift}${match[3]}`] = entries[key];
    } else if (line < start || line < endAfter) {
      next[key] = entries[key];
    }
  });
  return next;
}

/**
 * Normalizes shorthand text so every `[PIA:...]` / `[MCB:...]` lives on its own line
 * (splitting inline chains like `[RCD:40A:30mA:2P] -> [PIA:16A] -> C2` into two lines
 * without losing any upstream IGA/SPD/RCD headers).
 */
function normalizeShorthandLines(rawText) {
  if (!rawText) return [];
  const rawLines = String(rawText).split('\n');
  const out = [];

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) {
      out.push(line);
      continue;
    }

    const segments = trimmed.split('->').map((s) => s.trim());
    const piaIdx = segments.findIndex((seg) => PIA_TOKEN_RE.test(seg));
    if (piaIdx > 0) {
      out.push(segments.slice(0, piaIdx).join(' -> '));
      out.push(segments.slice(piaIdx).join(' -> '));
    } else {
      out.push(line);
    }
  }

  return out;
}

function findPiaLineIndices(lines) {
  const indices = [];
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) return;
    const firstSeg = trimmed.split('->')[0].trim();
    if (PIA_TOKEN_RE.test(firstSeg)) {
      indices.push(idx);
    }
  });
  return indices;
}

function updatePiaLineLength(line, newLength) {
  const segments = line.trim().split('->').map((s) => s.trim());
  const firstSeg = segments[0];
  const match = firstSeg.match(/^\[(.*)\]$/);
  if (!match) return line;

  const parts = match[1].split(':').map((p) => p.trim());
  const lenIdx = parts.findIndex((p, i) => i > 0 && LENGTH_TOKEN_RE.test(p));
  const lenToken = `${newLength}m`;
  if (lenIdx >= 0) {
    parts[lenIdx] = lenToken;
  } else {
    parts.push(lenToken);
  }
  segments[0] = `[${parts.join(':')}]`;
  return segments.join(' -> ');
}

function extractPiaLineLength(line) {
  const firstSeg = line.trim().split('->')[0].trim();
  const match = firstSeg.match(/^\[(.*)\]$/);
  if (!match) return 15;
  const parts = match[1].split(':').map((p) => p.trim());
  for (let i = 1; i < parts.length; i += 1) {
    const lm = parts[i].match(LENGTH_TOKEN_RE);
    if (lm) {
      const parsed = Number.parseFloat(lm[1].replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 15;
}

function buildSplitTargetName(existingTarget, allLines) {
  const clean = (existingTarget || 'C2').trim();
  const auxMatch = clean.match(/^([A-Za-z]+\d+)_Aux_(\d+)$/i);
  const canonicalMatch = clean.match(/^(C(?:1[0-3]|[1-9])|FV\d+|M\d+|EM\d+|VE\d+)(?:\s*\([^)]*\))?$/i);

  const existingTargets = new Set(
    allLines.map((l) => {
      const segs = l.trim().split('->').map((s) => s.trim());
      return segs.length > 1 ? segs[1].toLowerCase() : '';
    })
  );

  if (auxMatch || canonicalMatch) {
    const base = (auxMatch ? auxMatch[1] : canonicalMatch[1]).toUpperCase();
    let n = auxMatch ? Number.parseInt(auxMatch[2], 10) + 1 : 2;
    while (existingTargets.has(`${base}_aux_${n}`.toLowerCase())) {
      n += 1;
    }
    return `${base}_Aux_${n}`;
  }

  let n = 2;
  while (existingTargets.has(`${clean} (${n})`.toLowerCase())) {
    n += 1;
  }
  return `${clean} (${n})`;
}

/**
 * Moves a circuit from `fromIndex` to `toIndex` (0-based among circuit entries).
 */
export function moveCircuit(circuits, fromIndex, toIndex, overridesByIndex = null) {
  if (Array.isArray(circuits)) {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= circuits.length ||
      toIndex >= circuits.length ||
      fromIndex === toIndex
    ) {
      return [...circuits];
    }
    const copy = [...circuits];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);
    return copy;
  }

  const synced = overridesByIndex ? syncCircuitOverrides(circuits, overridesByIndex) : circuits;
  const lines = normalizeShorthandLines(synced);
  const piaIndices = findPiaLineIndices(lines);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= piaIndices.length ||
    toIndex >= piaIndices.length ||
    fromIndex === toIndex
  ) {
    return String(synced || '');
  }

  const piaLines = piaIndices.map((lineIdx) => lines[lineIdx]);
  const [moved] = piaLines.splice(fromIndex, 1);
  piaLines.splice(toIndex, 0, moved);

  const nextLines = [...lines];
  piaIndices.forEach((lineIdx, pos) => {
    nextLines[lineIdx] = piaLines[pos];
  });
  return nextLines.join('\n');
}

/**
 * Splits a circuit row at `index`, duplicating it right after itself while preserving
 * the original cable length on both halves (safer for voltage drop).
 */
export function splitCircuit(circuits, index, currentLength = null, overridesByIndex = null) {
  if (Array.isArray(circuits)) {
    if (index < 0 || index >= circuits.length) {
      return [...circuits];
    }
    const copy = [...circuits];
    const target = copy[index];
    if (typeof target === 'object' && target !== null) {
      const origLen = currentLength ?? target.length ?? 15;
      const keptStr = formatPreservedLength(origLen);
      const keptVal = typeof target.length === 'number' ? Number(keptStr) : keptStr;
      const updatedOrig = { ...target, length: keptVal };
      const dupLabel = target.label
        ? `${target.label}_2`
        : (target.name ? `${target.name} (2)` : undefined);
      const duplicated = {
        ...target,
        ...(dupLabel && target.label ? { label: dupLabel } : {}),
        ...(dupLabel && !target.label && target.name ? { name: dupLabel } : {}),
        length: keptVal,
      };
      copy.splice(index, 1, updatedOrig, duplicated);
      return copy;
    }
    copy.splice(index + 1, 0, target);
    return copy;
  }

  const synced = overridesByIndex ? syncCircuitOverrides(circuits, overridesByIndex) : circuits;
  const lines = normalizeShorthandLines(synced);
  const piaIndices = findPiaLineIndices(lines);
  if (index < 0 || index >= piaIndices.length) {
    return String(synced || '');
  }

  const lineIdx = piaIndices[index];
  const origLine = lines[lineIdx];
  const origLen = currentLength != null && currentLength !== ''
    ? currentLength
    : extractPiaLineLength(origLine);
  const keptLen = formatPreservedLength(origLen);

  const updatedOrigLine = updatePiaLineLength(origLine, keptLen);
  const segments = updatedOrigLine.split('->').map((s) => s.trim());
  const existingTarget = segments.length > 1 ? segments[1] : `C${index + 1}`;
  const splitTarget = buildSplitTargetName(existingTarget, lines);
  const dupLine = `${segments[0]} -> ${splitTarget}`;

  const nextLines = [...lines];
  nextLines.splice(lineIdx, 1, updatedOrigLine, dupLine);
  return nextLines.join('\n');
}

/**
 * Adds a new circuit with the given `typeCode` (e.g. 'C1', 'C2', 'FV1', 'VE1', 'M1', 'EM1').
 */
export function addCircuit(circuits, typeCode = 'C2', rebtConfig = {}) {
  const code = String(typeCode || 'C2').trim() || 'C2';
  const spec = rebtConfig[code] || rebtConfig[code.toUpperCase()] || DEFAULT_FALLBACK_SPEC;
  const mcb = spec.mcb || DEFAULT_FALLBACK_SPEC.mcb;
  const cable = normalizeCableToken(spec.cable || DEFAULT_FALLBACK_SPEC.cable);
  const tube = normalizeTubeToken(spec.tube || DEFAULT_FALLBACK_SPEC.tube);
  const poles = spec.poles ? `:${spec.poles}` : '';
  const length = spec.length || DEFAULT_FALLBACK_SPEC.length;

  if (Array.isArray(circuits)) {
    return [
      ...circuits,
      {
        code,
        name: spec.name || code,
        mcb,
        poles: spec.poles || '2P',
        power: spec.power || DEFAULT_FALLBACK_SPEC.power,
        voltage: spec.voltage || '230',
        section: cable.replace(/mm$/i, ''),
        tube: tube.replace(/^T/i, ''),
        length: String(length),
      },
    ];
  }

  const newLine = `[PIA:${mcb}${poles}:${cable}:${tube}:${length}m] -> ${code}`;
  const trimmed = String(circuits || '').trimEnd();
  if (!trimmed) {
    return `[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]\n${newLine}`;
  }
  return `${trimmed}\n${newLine}`;
}

/**
 * Deletes the circuit at `index` (0-based among circuit entries).
 */
export function deleteCircuit(circuits, index, overridesByIndex = null) {
  if (Array.isArray(circuits)) {
    if (index < 0 || index >= circuits.length) {
      return [...circuits];
    }
    return circuits.filter((_, i) => i !== index);
  }

  const synced = overridesByIndex ? syncCircuitOverrides(circuits, overridesByIndex) : circuits;
  const lines = normalizeShorthandLines(synced);
  const piaIndices = findPiaLineIndices(lines);
  if (index < 0 || index >= piaIndices.length) {
    return String(synced || '');
  }

  const lineIdx = piaIndices[index];
  const nextLines = lines.filter((_, idx) => idx !== lineIdx);
  return nextLines.join('\n');
}

/**
 * Parses `[FV:...]` solar photovoltaic autoconsumption tokens from shorthand text.
 *
 * Example: `[FV:5kW:25A:2P] -> FV1`
 * Returns null if no `[FV:...]` entry exists.
 */
export function parseFvData(text) {
  if (!text || typeof text !== 'string') return null;

  const entries = [];
  const lines = text.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;

    const segments = trimmed.split('->').map((s) => s.trim());
    for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
      const match = segments[sIdx].match(/^\[FV(?::([^\]]*))?\]$/i);
      if (!match) continue;

      const rawParams = match[1] ? match[1].split(':').map((p) => p.trim()).filter(Boolean) : [];
      let powerKw = null;
      let powerLabel = '';
      let rating = '';
      let poles = '';
      let cable = '';
      let tube = '';

      for (const part of rawParams) {
        if (/^\d+(?:[.,]\d+)?kW$/i.test(part)) {
          powerLabel = part.replace(',', '.');
          powerKw = Number.parseFloat(powerLabel);
        } else if (/^\d+A$/i.test(part)) {
          rating = `${Number.parseInt(part, 10)}A`;
        } else if (/^(?:1P\+N|3P\+N|\d+P)$/i.test(part)) {
          poles = part.toUpperCase();
        } else if (/^[\d.]+(?:mm²?)$/i.test(part)) {
          cable = part;
        } else if (/^(?:T\d+|\d+mm)$/i.test(part)) {
          tube = part;
        }
      }

      const nextSeg = segments[sIdx + 1];
      const target = nextSeg && !nextSeg.startsWith('[') ? nextSeg : 'FV1';

      entries.push({
        raw: segments[sIdx],
        powerKw,
        powerLabel,
        rating,
        poles,
        cable,
        tube,
        target,
      });
    }
  }

  if (entries.length === 0) return null;

  const primary = entries[0];
  const numericPowers = entries.map((e) => e.powerKw).filter((v) => v !== null && Number.isFinite(v));
  const totalPowerKw = numericPowers.length > 0
    ? Math.round(numericPowers.reduce((acc, v) => acc + v, 0) * 100) / 100
    : null;

  return {
    ...primary,
    totalPowerKw,
    under10kW: totalPowerKw === null ? true : totalPowerKw < 10,
    bidirectional: true,
    regulation: 'RD 244/2019',
    entries,
  };
}
