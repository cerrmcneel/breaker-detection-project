export const PROJECT_STORAGE_KEY = 'panelsafe_unifilar_project_v1';
export const HANDOFF_CODE_KEY = 'panelsafe_unifilar_code';
export const HANDOFF_TS_KEY = 'panelsafe_unifilar_handoff_ts';

export const DEFAULT_REGION = 'Comunidad Valenciana';

export const DEFAULT_SHORTHAND_CODE = (
  `// PanelSafe Shorthand Code - Esquema Unifilar\n` +
  `// Formato: [TIPO:RATING:CABLE:TUBO] -> Destino\n\n` +
  `[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]\n\n` +
  `// Circuitos de protección individual (REBT)\n` +
  `[PIA:10A:1.5mm:T18] -> C1\n` +
  `[PIA:16A:2.5mm:T20] -> C2\n` +
  `[PIA:25A:6mm:T25] -> C3\n` +
  `[PIA:20A:4mm:T20] -> C4\n` +
  `[PIA:16A:2.5mm:T20] -> C5\n` +
  `[PIA:16A:2.5mm:T25] -> C13`
);

export const DEFAULT_MAIN_FEED_DATA = {
  supplyPhase: null, // null = auto from IGA poles ('single' | 'three')
  conductorSpec: null,
  material: 'Cu',
  cableType: 'RZ1-K (AS)',
  conduitDiameter: '32',
  lengthMeters: '15',
  installationMethod: null,
  meterLocation: 'cpm',
  cgpFuse: '63A',
  earthingSystem: 'TT',
  earthResistance: '',
  peSpec: '16mm² Cu / 3m',
  igaCurve: null,
  igaBreakingKa: null,
};

export function createDefaultMetadataValues(partner = null) {
  if (partner === 'electromarjal') {
    return {
      reg_number: '10-B-D00-12059653',
      installer_company: 'Marjal Instalaciones Eléctricas',
      icc: '6 kA',
      voltage_drop: '1.5%',
    };
  }
  return {
    reg_number: '',
    installer_company: '',
    icc: '6 kA',
    voltage_drop: '1.5%',
  };
}

export function createDefaultTitleBlockData(dateStr = new Date().toISOString().slice(0, 10)) {
  return {
    holder: '',
    address: '',
    cups: '',
    date: dateStr,
    showTitleBlock: true,
    showLegend: true,
  };
}

export function createDefaultProject(partner = null, codeOverride = null) {
  return {
    textCode: typeof codeOverride === 'string' && codeOverride.length > 0
      ? codeOverride
      : DEFAULT_SHORTHAND_CODE,
    selectedRegion: DEFAULT_REGION,
    metadataValues: createDefaultMetadataValues(partner),
    titleBlockData: createDefaultTitleBlockData(),
    mainFeedData: { ...DEFAULT_MAIN_FEED_DATA },
    manualValues: {},
    nodeOffsets: {},
    savedAt: null,
  };
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function sanitizeNodeOffsets(raw) {
  if (!isPlainObject(raw)) return {};
  const cleaned = {};
  for (const [key, offset] of Object.entries(raw)) {
    if (!isPlainObject(offset)) continue;
    const x = Number(offset.x);
    const y = Number(offset.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      cleaned[key] = { x: Math.round(x), y: Math.round(y) };
    }
  }
  return cleaned;
}

export function sanitizeManualValues(raw) {
  if (!isPlainObject(raw)) return {};
  const cleaned = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!isPlainObject(entry)) continue;
    const nextEntry = {};
    for (const [field, val] of Object.entries(entry)) {
      if (typeof val === 'string' || typeof val === 'number') {
        nextEntry[field] = String(val);
      }
    }
    if (Object.keys(nextEntry).length > 0) {
      cleaned[id] = nextEntry;
    }
  }
  return cleaned;
}

export function serializeProject(state, meta = {}) {
  const payload = {
    version: 1,
    textCode: typeof state.textCode === 'string' ? state.textCode : DEFAULT_SHORTHAND_CODE,
    selectedRegion: typeof state.selectedRegion === 'string' ? state.selectedRegion : DEFAULT_REGION,
    metadataValues: isPlainObject(state.metadataValues) ? { ...state.metadataValues } : {},
    titleBlockData: {
      ...createDefaultTitleBlockData(),
      ...(isPlainObject(state.titleBlockData) ? state.titleBlockData : {}),
    },
    mainFeedData: {
      ...DEFAULT_MAIN_FEED_DATA,
      ...(isPlainObject(state.mainFeedData) ? state.mainFeedData : {}),
    },
    manualValues: sanitizeManualValues(state.manualValues),
    nodeOffsets: sanitizeNodeOffsets(state.nodeOffsets),
    savedAt: meta.savedAt || new Date().toISOString(),
  };
  if (typeof meta.handoffCode === 'string' && meta.handoffCode.length > 0) {
    payload.handoffCode = meta.handoffCode;
  }
  if (typeof meta.handoffTs === 'string' && meta.handoffTs.length > 0) {
    payload.handoffTs = meta.handoffTs;
  }
  return payload;
}

export function validateAndNormalizeProject(raw, partner = null) {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Invalid project format: expected JSON object' };
  }
  if (typeof raw.textCode !== 'string') {
    return { ok: false, error: 'Invalid project format: missing textCode' };
  }

  const defaultMeta = createDefaultMetadataValues(partner);
  const rawMeta = isPlainObject(raw.metadataValues) ? raw.metadataValues : {};
  const mergedMeta = { ...defaultMeta, ...rawMeta };
  if (partner === 'electromarjal' && !mergedMeta.reg_number && !mergedMeta.installer_company) {
    mergedMeta.reg_number = defaultMeta.reg_number;
    mergedMeta.installer_company = defaultMeta.installer_company;
  }

  const defaultTb = createDefaultTitleBlockData();
  const rawTb = isPlainObject(raw.titleBlockData) ? raw.titleBlockData : {};

  const project = {
    textCode: raw.textCode,
    selectedRegion: typeof raw.selectedRegion === 'string' ? raw.selectedRegion : DEFAULT_REGION,
    metadataValues: mergedMeta,
    titleBlockData: {
      ...defaultTb,
      ...rawTb,
      showTitleBlock: rawTb.showTitleBlock !== false,
      showLegend: rawTb.showLegend !== false,
    },
    mainFeedData: {
      ...DEFAULT_MAIN_FEED_DATA,
      ...(isPlainObject(raw.mainFeedData) ? raw.mainFeedData : {}),
    },
    manualValues: sanitizeManualValues(raw.manualValues),
    nodeOffsets: sanitizeNodeOffsets(raw.nodeOffsets),
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : null,
  };

  return {
    ok: true,
    project,
    handoffCode: typeof raw.handoffCode === 'string' ? raw.handoffCode : null,
    handoffTs: typeof raw.handoffTs === 'string' ? raw.handoffTs : null,
  };
}

export function loadProjectFromStorage(storage, partner = null) {
  const safeGet = (key) => {
    try {
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  };

  const handoffCode = safeGet(HANDOFF_CODE_KEY);
  const handoffTs = safeGet(HANDOFF_TS_KEY);
  const savedRaw = safeGet(PROJECT_STORAGE_KEY);

  if (savedRaw) {
    try {
      const parsed = JSON.parse(savedRaw);
      const result = validateAndNormalizeProject(parsed, partner);
      if (result.ok) {
        const isFreshHandoff = Boolean(handoffCode) && (
          handoffCode !== result.handoffCode
          || (Boolean(handoffTs) && handoffTs !== result.handoffTs)
        );
        if (!isFreshHandoff) {
          return {
            project: createDefaultProject(partner, handoffCode),
            pendingProject: result.project,
            hasPendingRestore: true,
            recovered: false,
            handoffCode: handoffCode || result.handoffCode,
            handoffTs: handoffTs || result.handoffTs,
          };
        }
      }
    } catch {
      // Ignore corrupt storage entry and fall through to handoff/default
    }
  }

  return {
    project: createDefaultProject(partner, handoffCode),
    pendingProject: null,
    hasPendingRestore: false,
    recovered: false,
    handoffCode: handoffCode || null,
    handoffTs: handoffTs || null,
  };
}

export function discardSavedProject(storage) {
  if (!storage) return;
  try {
    storage.removeItem(PROJECT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function saveProjectToStorage(storage, state, meta = {}) {
  if (!storage) return false;
  try {
    const payload = serializeProject(state, meta);
    storage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearProjectStorage(storage) {
  if (!storage) return;
  try {
    storage.removeItem(PROJECT_STORAGE_KEY);
    storage.removeItem(HANDOFF_CODE_KEY);
    storage.removeItem(HANDOFF_TS_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function exportProjectToJsonFile(state, filename) {
  const payload = serializeProject(state);
  const datePart = (state.titleBlockData?.date || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  const outName = filename || `panelsafe_proyecto_${datePart || 'unifilar'}.json`;
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.download = outName.endsWith('.json') ? outName : `${outName}.json`;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
