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
const LENGTH_TOKEN_RE = /^L?(\d+(?:[.,]\d+)?)m$/i;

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

function formatHalfLength(rawLength) {
  const num = Number.parseFloat(String(rawLength ?? '15').replace(',', '.'));
  const base = Number.isFinite(num) && num > 0 ? num : 15;
  const half = Math.max(1, Math.round((base / 2) * 10) / 10);
  return String(half);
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
export function moveCircuit(circuits, fromIndex, toIndex) {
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

  const lines = normalizeShorthandLines(circuits);
  const piaIndices = findPiaLineIndices(lines);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= piaIndices.length ||
    toIndex >= piaIndices.length ||
    fromIndex === toIndex
  ) {
    return String(circuits || '');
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
 * Splits a circuit row at `index`, duplicating it right after itself with half the length.
 */
export function splitCircuit(circuits, index, currentLength = null) {
  if (Array.isArray(circuits)) {
    if (index < 0 || index >= circuits.length) {
      return [...circuits];
    }
    const copy = [...circuits];
    const target = copy[index];
    if (typeof target === 'object' && target !== null) {
      const origLen = currentLength ?? target.length ?? 15;
      const halfStr = formatHalfLength(origLen);
      const halfVal = typeof target.length === 'number' ? Number(halfStr) : halfStr;
      const updatedOrig = { ...target, length: halfVal };
      const dupLabel = target.label
        ? `${target.label}_2`
        : (target.name ? `${target.name} (2)` : undefined);
      const duplicated = {
        ...target,
        ...(dupLabel && target.label ? { label: dupLabel } : {}),
        ...(dupLabel && !target.label && target.name ? { name: dupLabel } : {}),
        length: halfVal,
      };
      copy.splice(index, 1, updatedOrig, duplicated);
      return copy;
    }
    copy.splice(index + 1, 0, target);
    return copy;
  }

  const lines = normalizeShorthandLines(circuits);
  const piaIndices = findPiaLineIndices(lines);
  if (index < 0 || index >= piaIndices.length) {
    return String(circuits || '');
  }

  const lineIdx = piaIndices[index];
  const origLine = lines[lineIdx];
  const origLen = currentLength != null && currentLength !== ''
    ? currentLength
    : extractPiaLineLength(origLine);
  const halfLen = formatHalfLength(origLen);

  const updatedOrigLine = updatePiaLineLength(origLine, halfLen);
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
export function deleteCircuit(circuits, index) {
  if (Array.isArray(circuits)) {
    if (index < 0 || index >= circuits.length) {
      return [...circuits];
    }
    return circuits.filter((_, i) => i !== index);
  }

  const lines = normalizeShorthandLines(circuits);
  const piaIndices = findPiaLineIndices(lines);
  if (index < 0 || index >= piaIndices.length) {
    return String(circuits || '');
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
