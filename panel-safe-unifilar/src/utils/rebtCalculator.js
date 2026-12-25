/**
 * REBT electrical calculation & compliance helper.
 * Tables and formulas ported from Calculadora_Cable_REBT (ITC-BT-15, ITC-BT-19, UNE-HD 60364-5-52).
 */

export const CONDUCTIVITY = {
  Cu: {
    XLPE: 44, // 90C operating temperature
    PVC: 48,  // 70C operating temperature (polyolefin 70C)
  },
  Al: {
    XLPE: 26.3,
    PVC: 28.7,
  },
};

export const MIN_DI_SECTION = {
  Cu: 6,
  Al: 10,
};

// ITC-BT-15 section 3. The stricter limit is for meters spread over several places,
// because there the LGA is allowed 1% (ITC-BT-14); with all meters together it is 0.5%.
export const DI_VDROP_LIMITS = {
  cpm: 1.5, // single user, no LGA
  parcial: 0.5, // meters concentrated in more than one place
  centralizado: 1.0, // meters totally concentrated
};

// ITC-BT-19 section 2.2.2: 3% for every circuit in a dwelling; elsewhere 3% for lighting
// and 5% for the rest.
export function getInteriorVdropLimit({ installationUse = 'vivienda', isLighting = false } = {}) {
  return installationUse === 'otros' && !isLighting ? 5.0 : 3.0;
}

export const BASE_AMPACITIES = {
  Cu: {
    XLPE: {
      A1: { 1.5: 19.5, 2.5: 26, 4: 35, 6: 45, 10: 61, 16: 81, 25: 106, 35: 131, 50: 158, 70: 200, 95: 242, 120: 280, 150: 321, 185: 368, 240: 432 },
      B1: { 1.5: 22, 2.5: 30, 4: 40, 6: 52, 10: 71, 16: 94, 25: 124, 35: 153, 50: 185, 70: 235, 95: 285, 120: 330, 150: 378, 185: 434, 240: 511 },
      C:  { 1.5: 24, 2.5: 33, 4: 45, 6: 58, 10: 80, 16: 107, 25: 141, 35: 176, 50: 213, 70: 270, 95: 330, 120: 382, 150: 440, 185: 506, 240: 599 },
      E:  { 1.5: 26, 2.5: 36, 4: 49, 6: 63, 10: 86, 16: 115, 25: 152, 35: 189, 50: 228, 70: 289, 95: 352, 120: 406, 150: 467, 185: 536, 240: 634 },
      A2: { 1.5: 17.5, 2.5: 23, 4: 31, 6: 40, 10: 54, 16: 72, 25: 94, 35: 117, 50: 141, 70: 179, 95: 216, 120: 249, 150: 285, 185: 326, 240: 381 },
      B2: { 1.5: 19, 2.5: 26, 4: 35, 6: 45, 10: 61, 16: 80, 25: 105, 35: 130, 50: 157, 70: 200, 95: 242, 120: 279, 150: 319, 185: 364, 240: 427 },
      F:  { 1.5: 22, 2.5: 30, 4: 40, 6: 52, 10: 71, 16: 96, 25: 126, 35: 156, 50: 189, 70: 240, 95: 292, 120: 337, 150: 387, 185: 443, 240: 521 },
    },
    PVC: {
      A1: { 1.5: 14.5, 2.5: 19.5, 4: 26, 6: 34, 10: 46, 16: 61, 25: 80, 35: 99, 50: 119, 70: 151, 95: 182, 120: 210, 150: 240, 185: 273, 240: 321 },
      B1: { 1.5: 16.5, 2.5: 23, 4: 30, 6: 40, 10: 54, 16: 72, 25: 95, 35: 117, 50: 141, 70: 179, 95: 217, 120: 250, 150: 286, 185: 327, 240: 385 },
      C:  { 1.5: 18.5, 2.5: 25, 4: 34, 6: 44, 10: 60, 16: 80, 25: 106, 35: 131, 50: 159, 70: 202, 95: 244, 120: 282, 150: 324, 185: 371, 240: 439 },
      E:  { 1.5: 20, 2.5: 28, 4: 37, 6: 48, 10: 66, 16: 88, 25: 117, 35: 144, 50: 175, 70: 222, 95: 269, 120: 310, 150: 356, 185: 407, 240: 480 },
      A2: { 1.5: 13, 2.5: 17.5, 4: 23, 6: 29, 10: 40, 16: 53, 25: 69, 35: 86, 50: 103, 70: 130, 95: 156, 120: 180, 150: 205, 185: 233, 240: 272 },
      B2: { 1.5: 15, 2.5: 20, 4: 27, 6: 35, 10: 48, 16: 63, 25: 83, 35: 102, 50: 124, 70: 158, 95: 191, 120: 220, 150: 251, 185: 286, 240: 335 },
      F:  { 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 99, 35: 122, 50: 149, 70: 188, 95: 228, 120: 263, 150: 300, 185: 343, 240: 402 },
    },
  },
  Al: {
    XLPE: {
      A1: { 6: 35, 10: 47, 16: 63, 25: 83, 35: 102, 50: 124, 70: 157, 95: 190, 120: 220, 150: 253, 185: 291, 240: 343 },
      B1: { 6: 41, 10: 55, 16: 74, 25: 97, 35: 120, 50: 146, 70: 186, 95: 227, 120: 263, 150: 302, 185: 349, 240: 413 },
      C:  { 6: 45, 10: 62, 16: 83, 25: 110, 35: 137, 50: 167, 70: 213, 95: 260, 120: 302, 150: 349, 185: 403, 240: 479 },
      E:  { 6: 49, 10: 67, 16: 90, 25: 120, 35: 149, 50: 181, 70: 231, 95: 283, 120: 328, 150: 379, 185: 437, 240: 520 },
      A2: { 6: 31, 10: 42, 16: 56, 25: 73, 35: 91, 50: 110, 70: 140, 95: 170, 120: 196, 150: 225, 185: 258, 240: 302 },
      B2: { 6: 35, 10: 48, 16: 62, 25: 82, 35: 101, 50: 123, 70: 157, 95: 191, 120: 220, 150: 252, 185: 288, 240: 338 },
      F:  { 6: 40, 10: 55, 16: 74, 25: 97, 35: 121, 50: 147, 70: 188, 95: 229, 120: 265, 150: 306, 185: 351, 240: 415 },
    },
    PVC: {
      A1: { 6: 26, 10: 36, 16: 48, 25: 63, 35: 78, 50: 94, 70: 119, 95: 144, 120: 167, 150: 191, 185: 218, 240: 258 },
      B1: { 6: 31, 10: 42, 16: 57, 25: 75, 35: 93, 50: 112, 70: 143, 95: 174, 120: 201, 150: 231, 185: 265, 240: 313 },
      C:  { 6: 34, 10: 46, 16: 62, 25: 83, 35: 102, 50: 124, 70: 158, 95: 192, 120: 222, 150: 256, 185: 294, 240: 349 },
      E:  { 6: 37, 10: 51, 16: 68, 25: 91, 35: 112, 50: 137, 70: 174, 95: 211, 120: 244, 150: 281, 185: 323, 240: 383 },
      A2: { 6: 23, 10: 31, 16: 41, 25: 54, 35: 67, 50: 81, 70: 102, 95: 123, 120: 142, 150: 162, 185: 185, 240: 216 },
      B2: { 6: 27, 10: 37, 16: 49, 25: 65, 35: 80, 50: 97, 70: 124, 95: 150, 120: 173, 150: 198, 185: 226, 240: 266 },
      F:  { 6: 32, 10: 44, 16: 59, 25: 77, 35: 96, 50: 117, 70: 149, 95: 181, 120: 209, 150: 240, 185: 275, 240: 323 },
    },
  },
};

export const TEMP_CORRECTION_FACTORS = {
  XLPE: { 10: 1.15, 15: 1.12, 20: 1.08, 25: 1.04, 30: 1.00, 35: 0.96, 40: 0.91, 45: 0.87, 50: 0.82, 55: 0.76, 60: 0.71, 65: 0.65, 70: 0.58 },
  PVC:  { 10: 1.22, 15: 1.17, 20: 1.12, 25: 1.06, 30: 1.00, 35: 0.94, 40: 0.87, 45: 0.79, 50: 0.71, 55: 0.61 },
};

export function inferInsulationFromCableType(cableType = '') {
  const upper = String(cableType).toUpperCase();
  if (upper.includes('RZ1-K') || upper.includes('RV-K') || upper.includes('XLPE')) {
    return 'XLPE';
  }
  return 'PVC';
}

export function getTempCorrectionFactor(insulation = 'XLPE', temp = 30) {
  const factors = TEMP_CORRECTION_FACTORS[insulation] || TEMP_CORRECTION_FACTORS.XLPE;
  const temps = Object.keys(factors).map(Number).sort((a, b) => a - b);
  if (temp <= temps[0]) return factors[temps[0]];
  if (temp >= temps[temps.length - 1]) return factors[temps[temps.length - 1]];
  for (const t of temps) {
    if (temp <= t) return factors[t];
  }
  return 1.0;
}

export function parseNumericValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

export function parseConductorSectionMm2(conductorSpec = '') {
  const str = String(conductorSpec || '').replace(',', '.');
  const multi = str.match(/\d+\s*[xX×]\s*(\d+(?:\.\d+)?)/);
  if (multi) return Number(multi[1]);
  return parseNumericValue(str);
}

export function calculateMaxPowerKw({ phase = 'single', voltage, igaAmps, cosPhi = 1 }) {
  const amps = parseNumericValue(igaAmps);
  const u = parseNumericValue(voltage) || (phase === 'three' ? 400 : 230);
  if (!amps || amps <= 0 || !u || u <= 0) return null;
  const watts = phase === 'three'
    ? Math.sqrt(3) * u * amps * cosPhi
    : u * amps * cosPhi;
  return watts / 1000;
}

export function calculateVoltageDrop({
  powerWatts,
  voltage,
  phase = 'single',
  lengthMeters,
  sectionMm2,
  material = 'Cu',
  insulation = 'XLPE',
}) {
  const p = parseNumericValue(powerWatts);
  const u = parseNumericValue(voltage);
  const l = parseNumericValue(lengthMeters);
  const s = parseNumericValue(sectionMm2);
  if (!p || p <= 0 || !u || u <= 0 || !l || l <= 0 || !s || s <= 0) {
    return null;
  }

  const mat = material === 'Al' ? 'Al' : 'Cu';
  const ins = insulation === 'PVC' ? 'PVC' : 'XLPE';
  const sigma = CONDUCTIVITY[mat][ins];

  const volts = phase === 'three'
    ? (p * l) / (sigma * s * u)
    : (2 * p * l) / (sigma * s * u);
  const percent = (volts / u) * 100;
  return { volts, percent };
}

export function getAmpacity({
  material = 'Cu',
  insulation = 'XLPE',
  method = 'B1',
  sectionMm2,
  ambientTemp = 30,
  phase = 'single',
}) {
  const s = parseNumericValue(sectionMm2);
  if (!s) return null;
  const mat = material === 'Al' ? 'Al' : 'Cu';
  const ins = insulation === 'PVC' ? 'PVC' : 'XLPE';
  const matTable = BASE_AMPACITIES[mat][ins];

  let resolvedMethod = method;
  if (!matTable[resolvedMethod]) {
    resolvedMethod = phase === 'three' ? 'B2' : 'B1';
  }
  const base = matTable[resolvedMethod]?.[s];
  if (!base) return null;

  const ft = getTempCorrectionFactor(ins, ambientTemp);
  return {
    baseAmps: base,
    correctedAmps: base * ft,
    tempFactor: ft,
    method: resolvedMethod,
  };
}

/**
 * Current a circuit's cable can carry, on the assumptions used for every interior
 * circuit: copper, PVC, 30 C, method B1 (B2 when three-phase).
 */
export function getInteriorAmpacity({ sectionMm2, phase = 'single' }) {
  return getAmpacity({
    material: 'Cu',
    insulation: 'PVC',
    method: phase === 'three' ? 'B2' : 'B1',
    sectionMm2,
    phase,
  });
}

export function calculateDiSummary(diConfig = {}) {
  const {
    phase = 'single',
    voltage = phase === 'three' ? 400 : 230,
    igaAmps = 40,
    cosPhi = 1,
    conductorSpec = phase === 'three' ? '4x10' : '2x10',
    material = 'Cu',
    cableType = 'RZ1-K (AS)',
    lengthMeters = 15,
    installationMethod = phase === 'three' ? 'B2' : 'B1',
    meterLocation = 'cpm',
    ambientTemp = 30,
  } = diConfig;

  const u = parseNumericValue(voltage) || (phase === 'three' ? 400 : 230);
  const amps = parseNumericValue(igaAmps) || 0;
  const sectionMm2 = parseConductorSectionMm2(conductorSpec);
  const insulation = inferInsulationFromCableType(cableType);
  const maxPowerKw = calculateMaxPowerKw({ phase, voltage: u, igaAmps: amps, cosPhi });
  const maxPowerWatts = maxPowerKw ? maxPowerKw * 1000 : null;
  const vdrop = calculateVoltageDrop({
    powerWatts: maxPowerWatts,
    voltage: u,
    phase,
    lengthMeters,
    sectionMm2,
    material,
    insulation,
  });
  const vdropLimit = DI_VDROP_LIMITS[meterLocation] ?? 1.5;
  const ampacity = getAmpacity({
    material,
    insulation,
    method: installationMethod,
    sectionMm2,
    ambientTemp,
    phase,
  });

  return {
    phase,
    voltage: u,
    igaAmps: amps,
    material,
    insulation,
    sectionMm2,
    lengthMeters: parseNumericValue(lengthMeters),
    maxPowerKw,
    vdropPercent: vdrop ? vdrop.percent : null,
    vdropVolts: vdrop ? vdrop.volts : null,
    vdropLimit,
    ampacityBaseAmps: ampacity ? ampacity.baseAmps : null,
    ampacityCorrectedAmps: ampacity ? ampacity.correctedAmps : null,
    minSectionRequired: MIN_DI_SECTION[material === 'Al' ? 'Al' : 'Cu'],
  };
}

export function evaluatePanelCompliance({
  diSummary,
  supplyConfig = {},
  rcdGroups = [],
  circuitResults = [],
  fvData = null,
  circuitsBeforeRcd = [],
  rcdAssumed = false,
} = {}) {
  const warnings = [];

  if (diSummary) {
    if (diSummary.sectionMm2 && diSummary.sectionMm2 < diSummary.minSectionRequired) {
      warnings.push({
        code: 'ITC-BT-15',
        severity: 'error',
        key: 'di_min_section',
        params: {
          section: diSummary.sectionMm2,
          material: diSummary.material,
          min: diSummary.minSectionRequired,
        },
      });
    }

    if (diSummary.vdropPercent !== null && diSummary.vdropPercent > diSummary.vdropLimit) {
      warnings.push({
        code: 'ITC-BT-15',
        severity: 'warning',
        key: 'di_vdrop',
        params: {
          vdrop: diSummary.vdropPercent.toFixed(2),
          limit: diSummary.vdropLimit.toFixed(1),
        },
      });
    }

    if (
      diSummary.ampacityCorrectedAmps !== null
      && diSummary.igaAmps > 0
      && diSummary.ampacityCorrectedAmps < diSummary.igaAmps
    ) {
      warnings.push({
        code: 'ITC-BT-15',
        severity: 'error',
        key: 'di_ampacity',
        params: {
          iz: diSummary.ampacityCorrectedAmps.toFixed(1),
          iga: diSummary.igaAmps,
        },
      });
    }
  }

  const interiorLimit = supplyConfig.interiorVdropLimit ?? 3.0;
  circuitResults.forEach((c) => {
    const limit = c.vdropLimit ?? interiorLimit;
    if (c.vdropPercent !== null && c.vdropPercent > limit) {
      warnings.push({
        code: 'ITC-BT-19',
        severity: 'warning',
        key: 'circuit_vdrop',
        params: {
          label: c.label,
          vdrop: c.vdropPercent.toFixed(2),
          limit: limit.toFixed(1),
        },
      });
    }
    if (c.ratingAmps && c.ampacityAmps && c.ratingAmps > c.ampacityAmps) {
      warnings.push({
        code: 'ITC-BT-22',
        severity: 'error',
        key: 'circuit_ampacity',
        params: {
          label: c.label,
          rating: c.ratingAmps,
          section: c.sectionMm2,
          iz: c.ampacityAmps.toFixed(1),
          method: c.ampacityMethod,
        },
      });
    }
  });

  if (rcdAssumed) {
    warnings.push({ code: 'ITC-BT-24', severity: 'error', key: 'rcd_assumed', params: {} });
  } else if (circuitsBeforeRcd.length > 0) {
    warnings.push({
      code: 'ITC-BT-24',
      severity: 'error',
      key: 'circuits_before_rcd',
      params: { labels: circuitsBeforeRcd.join(', ') },
    });
  }

  rcdGroups.forEach((g, idx) => {
    const count = g.children?.length || 0;
    if (count > 5) {
      warnings.push({
        code: 'ITC-BT-25',
        severity: 'warning',
        key: 'rcd_max_circuits',
        params: {
          rcdIndex: idx + 1,
          count,
        },
      });
    }
  });

  const presumedIcc = parseNumericValue(supplyConfig.presumedIccKa);
  const igaBreakingKa = parseNumericValue(supplyConfig.igaBreakingKa);
  if (presumedIcc && igaBreakingKa && presumedIcc > igaBreakingKa) {
    warnings.push({
      code: 'ITC-BT-17',
      severity: 'error',
      key: 'iga_icc',
      params: {
        icc: presumedIcc,
        breaking: igaBreakingKa,
      },
    });
  }

  const earthOhm = parseNumericValue(supplyConfig.earthResistanceOhm);
  if (earthOhm && earthOhm > 0 && rcdGroups.length > 0) {
    let maxSensA = 0.03;
    rcdGroups.forEach((g) => {
      const sensMa = parseNumericValue(g.rcd?.sensitivity || g.rcd?.rating?.match(/\d+\s*mA/i)?.[0]) || 30;
      maxSensA = Math.max(maxSensA, sensMa / 1000);
    });
    const touchVoltage = earthOhm * maxSensA;
    if (touchVoltage > 50) {
      warnings.push({
        code: 'ITC-BT-24',
        severity: 'error',
        key: 'earth_touch_voltage',
        params: {
          ohms: earthOhm,
          sensMa: Math.round(maxSensA * 1000),
          volts: touchVoltage.toFixed(1),
        },
      });
    }
  }

  if (fvData && fvData.under10kW === false && fvData.totalPowerKw !== null) {
    warnings.push({
      code: 'ITC-BT-04',
      severity: 'warning',
      key: 'fv_over_10kw',
      params: {
        powerKw: fvData.totalPowerKw,
      },
    });
  }

  return warnings;
}
