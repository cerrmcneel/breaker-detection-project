export const DEFAULT_DIAGRAM_LANG = 'es';
export const DIAGRAM_LANGS = ['es', 'en', 'fr'];

export const DIAGRAM_STRINGS = {
  es: {
    svgAriaLabel: 'Esquema unifilar eléctrico (UNE-EN 60617 / REBT)',
    exportFilename: 'esquema_unifilar_es',
    diPrefix: 'D.I.',
    conduitPrefix: 'BAJO TUBO=',
    igaLabel: 'IGA GEN',
    spdLine1: 'Prot. Sobretensiones',
    spdLine2: '(SPD)',
    rcdLabel: 'ID GEN',
    rcdSiLabel: 'ID GEN SI',
    rcdShort: 'ID',
    piaLabel: 'PIA',
    earthConductor: 'TT',
    fvBranchTitle: 'AUTOCONSUMO',
    fvLabel: 'Fotovoltaico',
    fvShort: 'FV',
    fvBidirectional: 'Bidireccional (FV)',
    fvRegulation: 'RD 244/2019',
    loadLabels: {
      FV: 'Fotovoltaico',
      FV1: 'Autoconsumo',
      M1: 'Motor',
      EM1: 'Electrodoméstico multifunción',
      VE1: 'VE',
    },
    rowTitles: ['CONSUMOS', 'Pcal (W)', 'Un (V)', 'Sf (mm²)', 'Tubo (mm)', 'LONGITUD (m)'],
    legendTitle: 'LEYENDA (UNE-EN 60617)',
    legendIga: 'IGA (Int. Gral. Automático)',
    legendRcd: 'ID (Int. Diferencial)',
    legendPia: 'PIA (Magnetotérmico)',
    legendSpd: 'SPD (Prot. Sobretensiones)',
    legendGround: 'Toma de Tierra',
    legendLine: 'Línea / Conductores',
    titleBlockTitle: 'ESQUEMA UNIFILAR',
    tbSinglePhase: 'Monofásico 230 V',
    tbThreePhase: 'Trifásico 400 V',
    tbMaxPower: 'Pmáx',
    tbHolder: 'TITULAR',
    tbAddress: 'EMPLAZAMIENTO',
    tbCups: 'CUPS',
    tbInstaller: 'INSTALADOR / EMPRESA',
    tbReg: 'REGISTRO / RII',
    tbRegion: 'COMUNIDAD',
    tbDate: 'FECHA',
    tbGround: 'TIERRA',
    usageByAmp: {
      '10A': 'Alumbrado',
      '16A': 'Tomas de uso general',
      '20A': 'Lavadora / Termo',
      '25A': 'Cocina y horno',
      '32A': 'Recarga V.E.',
    },
    usageSecond16A: 'Baño y cocina',
    auxTemplate: (baseName, n, baseCode) =>
      baseCode === 'C2' ? `Tomas uso gral. (${n})` : `${baseName} (${n})`,
    circuitPrefix: 'Circuito',
  },
  en: {
    svgAriaLabel: 'Single-line electrical diagram (UNE-EN 60617)',
    exportFilename: 'unifilar_diagram_en',
    diPrefix: 'Main Feed',
    conduitPrefix: 'IN CONDUIT=',
    igaLabel: 'MAIN BREAKER',
    spdLine1: 'Surge Protection',
    spdLine2: '(SPD)',
    rcdLabel: 'RCD MAIN',
    rcdSiLabel: 'RCD SI',
    rcdShort: 'RCD',
    piaLabel: 'MCB',
    earthConductor: 'PE',
    fvBranchTitle: 'AUTOCONSUMPTION',
    fvLabel: 'Photovoltaic',
    fvShort: 'PV',
    fvBidirectional: 'Bidirectional (PV)',
    fvRegulation: 'RD 244/2019',
    loadLabels: {
      FV: 'Photovoltaic',
      FV1: 'Autoconsumption',
      M1: 'Motor',
      EM1: 'Multi-function appliance',
      VE1: 'EV',
    },
    rowTitles: ['LOAD / CIRCUIT', 'Pcalc (W)', 'Un (V)', 'Cs (mm²)', 'Conduit (mm)', 'LENGTH (m)'],
    legendTitle: 'LEGEND (IEC 60617)',
    legendIga: 'Main Breaker (IGA)',
    legendRcd: 'RCD (Differential)',
    legendPia: 'MCB (Circuit Breaker)',
    legendSpd: 'SPD (Surge Protection)',
    legendGround: 'Protective Earth',
    legendLine: 'Feeder / Conductors',
    titleBlockTitle: 'SINGLE-LINE DIAGRAM',
    tbSinglePhase: 'Single-phase 230 V',
    tbThreePhase: 'Three-phase 400 V',
    tbMaxPower: 'Pmax',
    tbHolder: 'OWNER / CLIENT',
    tbAddress: 'SITE ADDRESS',
    tbCups: 'CUPS',
    tbInstaller: 'INSTALLER / COMPANY',
    tbReg: 'REG. / LICENSE',
    tbRegion: 'REGION',
    tbDate: 'DATE',
    tbGround: 'EARTHING',
    usageByAmp: {
      '10A': 'Lighting',
      '16A': 'General Purpose Sockets',
      '20A': 'Laundry / Water Heater',
      '25A': 'Kitchen & Oven',
      '32A': 'EV Charger',
    },
    usageSecond16A: 'Bathroom & Kitchen',
    auxTemplate: (baseName, n, baseCode) =>
      baseCode === 'C2' ? `General Sockets (${n})` : `${baseName} (${n})`,
    circuitPrefix: 'Circuit',
  },
  fr: {
    svgAriaLabel: 'Schéma électrique unifilaire (UNE-EN 60617)',
    exportFilename: 'schema_unifilaire_fr',
    diPrefix: 'Alim. Principale',
    conduitPrefix: 'SOUS CONDUIT=',
    igaLabel: 'AGCP / IGA',
    spdLine1: 'Parafoudre',
    spdLine2: '(SPD)',
    rcdLabel: 'ID GÉN',
    rcdSiLabel: 'ID GÉN SI',
    rcdShort: 'ID',
    piaLabel: 'Disj.',
    earthConductor: 'PE',
    fvBranchTitle: 'AUTOCONSOMMATION',
    fvLabel: 'Photovoltaïque',
    fvShort: 'PV',
    fvBidirectional: 'Bidirectionnel (PV)',
    fvRegulation: 'RD 244/2019',
    loadLabels: {
      FV: 'Photovoltaïque',
      FV1: 'Autoconsommation',
      M1: 'Moteur',
      EM1: 'Appareil multifonction',
      VE1: 'VÉ',
    },
    rowTitles: ['CIRCUITS / USAGES', 'Pcalc (W)', 'Un (V)', 'Section (mm²)', 'Conduit (mm)', 'LONGUEUR (m)'],
    legendTitle: 'LÉGENDE (CEI 60617)',
    legendIga: 'Disjoncteur Général (IGA)',
    legendRcd: 'Interrupteur Différentiel',
    legendPia: 'Disjoncteur Divisionnaire',
    legendSpd: 'Parafoudre (SPD)',
    legendGround: 'Prise de Terre',
    legendLine: 'Liaison / Conducteurs',
    titleBlockTitle: 'SCHÉMA UNIFILAIRE',
    tbSinglePhase: 'Monophasé 230 V',
    tbThreePhase: 'Triphasé 400 V',
    tbMaxPower: 'Pmax',
    tbHolder: 'TITULAIRE',
    tbAddress: 'ADRESSE DU SITE',
    tbCups: 'CUPS',
    tbInstaller: 'INSTALLATEUR / ENTREPRISE',
    tbReg: 'ENREGISTREMENT / RII',
    tbRegion: 'RÉGION',
    tbDate: 'DATE',
    tbGround: 'TERRE',
    usageByAmp: {
      '10A': 'Éclairage',
      '16A': 'Prises usage général',
      '20A': 'Lave-linge / Chauffe-eau',
      '25A': 'Cuisine et four',
      '32A': 'Recharge V.É.',
    },
    usageSecond16A: 'Salle de bain / Cuisine',
    auxTemplate: (baseName, n, baseCode) =>
      baseCode === 'C2' ? `Prises générales (${n})` : `${baseName} (${n})`,
    circuitPrefix: 'Circuit',
  },
};

const CANONICAL_REBT_RE = /^(C(?:1[0-3]|[1-9])|FV\d+|M\d+|EM\d+|VE\d+)(?:\s*\([^)]*\))?$/i;
const AUX_REBT_RE = /^(C(?:1[0-3]|[1-9])|FV\d+|M\d+|EM\d+|VE\d+)_Aux_(\d+)$/i;
const GENERIC_CIRCUIT_RE = /^(?:C\d+|C_Circuit_(\d+))$/i;

/**
 * Maps a circuit type, usage string, or explicit shape name to an IEC load icon shape:
 *   - 'triangle': FV1, FV2, FV3, Bidireccional, solar / PV
 *   - 'diamond':  VE1, VE2, C13, Ascensor, EV
 *   - 'pentagon': Acondicionador, Aire acondicionado, C9
 *   - 'circle':   M1, Compresor, Motores, Calefacción, C8, Tomacorriente
 *   - 'rect':     Iluminación, Alumbrado, Tomas, Cocina, Lavadora, Cuartos, Frío, EM1, etc.
 */
export function resolveIecShape(circuitOrType) {
  const raw = String(circuitOrType || '').trim();
  const lower = raw.toLowerCase();

  if (['rect', 'circle', 'triangle', 'diamond', 'pentagon'].includes(lower)) {
    return lower;
  }

  if (/\b(?:fv\d*|pv\d*)\b|bidireccional|bidirection|fotovolt|photovolt|autoconsum|solar/i.test(lower)) {
    return 'triangle';
  }
  if (/\b(?:ve\d*|c13|ev)\b|ascensor|elevator|veh[ií]culo|recarga|charger|recharge/i.test(lower)) {
    return 'diamond';
  }
  if (/\bc9\b|acondicionador|aire\s+acond|air\s+cond|climat/i.test(lower)) {
    return 'pentagon';
  }
  if (/\b(?:m\d+|c8)\b|compresor|compressor|motor|moteur|calefacci[oó]n|heating|chauffage|tomacorriente/i.test(lower)) {
    return 'circle';
  }
  return 'rect';
}

/**
 * Returns an SVG geometry descriptor for an IEC load icon centered at (0, 0).
 * Accepts either a shape name ('rect' | 'circle' | 'triangle' | 'diamond' | 'pentagon')
 * or a circuit code / load label (e.g. 'FV1', 'VE1', 'M1', 'Acondicionador').
 */
export function getIecIcon(shape, color = '#000000') {
  const resolved = resolveIecShape(shape);
  switch (resolved) {
    case 'circle':
      return {
        shape: 'circle',
        color,
        tag: 'circle',
        attrs: { cx: 0, cy: 0, r: 7, fill: '#ffffff', stroke: color, strokeWidth: 1.5 },
      };
    case 'triangle':
      return {
        shape: 'triangle',
        color,
        tag: 'polygon',
        attrs: { points: '0,-8 8,6 -8,6', fill: '#ffffff', stroke: color, strokeWidth: 1.5 },
      };
    case 'diamond':
      return {
        shape: 'diamond',
        color,
        tag: 'polygon',
        attrs: { points: '0,-8 8,0 0,8 -8,0', fill: '#ffffff', stroke: color, strokeWidth: 1.5 },
      };
    case 'pentagon':
      return {
        shape: 'pentagon',
        color,
        tag: 'polygon',
        attrs: { points: '0,-8 8,-2 5,7 -5,7 -8,-2', fill: '#ffffff', stroke: color, strokeWidth: 1.5 },
      };
    case 'rect':
    default:
      return {
        shape: 'rect',
        color,
        tag: 'rect',
        attrs: { x: -7, y: -6, width: 14, height: 12, fill: '#ffffff', stroke: color, strokeWidth: 1.5 },
      };
  }
}

// A circuit with no rating written is taken as 16 A. A rating we have no
// defaults for (40 A, 6 A...) returns null, so nothing is guessed for it.
function detectAmperage(pia) {
  const match = (pia.rating || '').match(/\d+/);
  if (!match) return '16A';
  return ['10', '16', '20', '25', '32'].includes(match[0]) ? `${match[0]}A` : null;
}

function defaultsForAmp(amp) {
  switch (amp) {
    case '10A':
      return { power: '2300', section: '1.5', tube: '18' };
    case '16A':
      return { power: '3450', section: '2.5', tube: '20' };
    case '20A':
      return { power: '4600', section: '4.0', tube: '20' };
    case '25A':
      return { power: '5750', section: '6.0', tube: '25' };
    case '32A':
      return { power: '7360', section: '10.0', tube: '32' };
    default:
      // Left blank for a person to fill in; the drawing shows "?".
      return { power: '', section: '', tube: '' };
  }
}

export function resolveCircuitUsage(pia, idx, diagramLang, rebtConfig = {}, idx16 = idx) {
  const lang = DIAGRAM_STRINGS[diagramLang] ? diagramLang : DEFAULT_DIAGRAM_LANG;
  const strings = DIAGRAM_STRINGS[lang];
  const targetKey = (pia.target || '').trim();
  const amp = detectAmperage(pia);

  const canonicalMatch = targetKey.match(CANONICAL_REBT_RE);
  if (canonicalMatch) {
    const code = canonicalMatch[1].toUpperCase();
    const known = rebtConfig[code];
    if (known) {
      return known[`name_${lang}`] || known.name;
    }
    if (strings.loadLabels && strings.loadLabels[code]) {
      return strings.loadLabels[code];
    }
  }

  const auxMatch = targetKey.match(AUX_REBT_RE);
  if (auxMatch) {
    const baseCode = auxMatch[1].toUpperCase();
    const auxNum = auxMatch[2];
    const baseName =
      rebtConfig[baseCode]?.[`name_${lang}`]
      || rebtConfig[baseCode]?.name
      || strings.loadLabels?.[baseCode]
      || strings.circuitPrefix;
    return strings.auxTemplate(baseName, auxNum, baseCode);
  }

  const isGeneric = !targetKey || (GENERIC_CIRCUIT_RE.test(targetKey) && !rebtConfig[targetKey.toUpperCase()]);
  if (isGeneric) {
    if (amp === '10A' || amp === '20A' || amp === '25A' || amp === '32A') {
      return strings.usageByAmp[amp];
    }
    if (amp === '16A' && idx16 === 0) return strings.usageByAmp['16A'];
    if (amp === '16A' && idx16 === 1) return strings.usageSecond16A;
    const circuitMatch = targetKey.match(/^C_Circuit_(\d+)$/i);
    const cleanId = circuitMatch ? `C${circuitMatch[1]}` : (targetKey || `C${idx + 1}`);
    return `${strings.circuitPrefix} ${cleanId}`;
  }

  // Custom user-typed destination in shorthand (e.g. "Piscina")
  return targetKey;
}

export function resolveCircuitSpecs(pia, idx, diagramLang, rebtConfig = {}, idx16 = idx) {
  const targetKey = (pia.target || '').trim();
  const amp = detectAmperage(pia);
  const ampDefaults = defaultsForAmp(amp);

  let label = targetKey || `C${idx + 1}`;
  let power = ampDefaults.power;
  let section = ampDefaults.section;
  let tube = ampDefaults.tube;
  let voltage = /^[34]P/.test(pia.poles || '') ? '400' : '230';

  const canonicalMatch = targetKey.match(CANONICAL_REBT_RE);
  if (canonicalMatch) {
    const code = canonicalMatch[1].toUpperCase();
    const known = rebtConfig[code];
    if (known) {
      if (code === 'C13' && amp === '32A') {
        power = '7360';
        section = '10.0';
        tube = '32';
      } else {
        power = known.power || power;
        section = known.cable ? known.cable.replace(/mm.*/i, '') : section;
        tube = known.tube ? known.tube.replace(/mm/i, '') : tube;
        if (known.voltage && !pia.poles) {
          voltage = String(known.voltage);
        }
      }
    }
  }

  if (pia.cable) {
    section = pia.cable.replace(/mm.*/i, '');
  }
  if (pia.tube) {
    tube = pia.tube.replace(/^T|mm$/gi, '');
  }
  if (pia.power) {
    power = pia.power;
  }
  if (pia.voltage) {
    voltage = pia.voltage;
  }

  return {
    label,
    usage: resolveCircuitUsage(pia, idx, diagramLang, rebtConfig, idx16),
    power,
    voltage,
    section,
    tube,
    length: pia.length || '15',
  };
}

export function is16A(pia) {
  return detectAmperage(pia) === '16A';
}
