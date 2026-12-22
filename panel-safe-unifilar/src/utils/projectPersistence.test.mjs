import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HANDOFF_CODE_KEY,
  HANDOFF_TS_KEY,
  PROJECT_STORAGE_KEY,
  clearProjectStorage,
  createDefaultProject,
  discardSavedProject,
  loadProjectFromStorage,
  sanitizeNodeOffsets,
  saveProjectToStorage,
  serializeProject,
  validateAndNormalizeProject,
} from './projectPersistence.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

test('serializeProject and validateAndNormalizeProject round-trip full state', () => {
  const state = {
    ...createDefaultProject(),
    textCode: '[IGA:32A:2P] -> [SPD]\n[RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1',
    selectedRegion: 'Cataluña',
    metadataValues: { reg_number: 'REG-99', installer_company: 'Test SL', icc: '10 kA' },
    titleBlockData: {
      holder: 'Ana Pérez',
      address: 'C/ Mayor 12',
      cups: 'ES0021000000000001AA',
      date: '2026-12-22',
      showTitleBlock: true,
      showLegend: false,
    },
    mainFeedData: {
      supplyPhase: 'three',
      conductorSpec: '4x16',
      material: 'Cu',
      cableType: 'RZ1-K (AS)',
      conduitDiameter: '40',
      lengthMeters: '24',
      installationMethod: 'B2',
      meterLocation: 'centralizado',
      cgpFuse: '80A',
      earthingSystem: 'TT',
      earthResistance: '15',
      peSpec: '16mm² Cu / 3m',
      igaCurve: 'C',
      igaBreakingKa: '10kA',
    },
    manualValues: { node_1: { usage: 'Iluminación salón', power: '1800', length: '22' } },
    nodeOffsets: { di: { x: 12.6, y: -8.2 }, iga: { x: 4, y: 10 }, invalid: { x: 'bad', y: 3 } },
  };

  const payload = serializeProject(state, { savedAt: '2026-12-22T00:00:00.000Z' });
  assert.equal(payload.version, 1);
  assert.equal(payload.savedAt, '2026-12-22T00:00:00.000Z');
  assert.deepEqual(payload.nodeOffsets, { di: { x: 13, y: -8 }, iga: { x: 4, y: 10 } });

  const normalized = validateAndNormalizeProject(payload);
  assert.equal(normalized.ok, true);
  assert.equal(normalized.project.selectedRegion, 'Cataluña');
  assert.equal(normalized.project.titleBlockData.holder, 'Ana Pérez');
  assert.equal(normalized.project.titleBlockData.showLegend, false);
  assert.equal(normalized.project.mainFeedData.lengthMeters, '24');
  assert.equal(normalized.project.manualValues.node_1.usage, 'Iluminación salón');
  assert.deepEqual(normalized.project.nodeOffsets, { di: { x: 13, y: -8 }, iga: { x: 4, y: 10 } });
});

test('validateAndNormalizeProject rejects malformed inputs', () => {
  assert.equal(validateAndNormalizeProject(null).ok, false);
  assert.equal(validateAndNormalizeProject([]).ok, false);
  assert.equal(validateAndNormalizeProject({ selectedRegion: 'Madrid' }).ok, false);
  assert.deepEqual(sanitizeNodeOffsets({ ok: { x: 10, y: -5 }, bad: { x: NaN, y: 1 } }), { ok: { x: 10, y: -5 } });
});

test('loadProjectFromStorage stages saved project as pendingProject until confirmed', () => {
  const storage = createMemoryStorage();
  const state = {
    ...createDefaultProject(),
    textCode: '[IGA:25A:2P] -> [RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1',
    titleBlockData: { ...createDefaultProject().titleBlockData, holder: 'Carlos Ruiz' },
    nodeOffsets: { iga: { x: 20, y: -15 } },
  };
  saveProjectToStorage(storage, state);

  const loaded = loadProjectFromStorage(storage);
  assert.equal(loaded.hasPendingRestore, true);
  assert.equal(loaded.recovered, false);
  assert.equal(loaded.project.titleBlockData.holder, '');
  assert.equal(loaded.pendingProject.titleBlockData.holder, 'Carlos Ruiz');
  assert.deepEqual(loaded.pendingProject.nodeOffsets, { iga: { x: 20, y: -15 } });

  discardSavedProject(storage);
  assert.equal(storage.getItem(PROJECT_STORAGE_KEY), null);
});

test('loadProjectFromStorage preserves fresh panelsafe_unifilar_code handoff from analysis.html', () => {
  const storage = createMemoryStorage();
  const oldState = {
    ...createDefaultProject(),
    textCode: '[IGA:40A:2P] -> [RCD:40A:30mA:2P]\n[PIA:16A:2.5mm:T20] -> C2',
    titleBlockData: { ...createDefaultProject().titleBlockData, holder: 'Old Client' },
  };
  saveProjectToStorage(storage, oldState, { handoffCode: 'OLD_CODE', handoffTs: '1000' });

  // New analysis.html handoff writes a new panelsafe_unifilar_code
  const newCode = '[IGA:32A:2P] -> [SPD]\n[RCD:40A:30mA:2P]\n[PIA:10A:1.5mm:T18] -> C1';
  storage.setItem(HANDOFF_CODE_KEY, newCode);
  storage.setItem(HANDOFF_TS_KEY, '2000');

  const loaded = loadProjectFromStorage(storage);
  assert.equal(loaded.hasPendingRestore, false);
  assert.equal(loaded.recovered, false);
  assert.equal(loaded.project.textCode, newCode);
  assert.equal(loaded.project.titleBlockData.holder, '');

  // After user edits and auto-saves with the same handoffCode/ts, reload prompts to restore edits
  const edited = {
    ...loaded.project,
    titleBlockData: { ...loaded.project.titleBlockData, holder: 'New Client' },
  };
  saveProjectToStorage(storage, edited, { handoffCode: newCode, handoffTs: '2000' });

  const reloaded = loadProjectFromStorage(storage);
  assert.equal(reloaded.hasPendingRestore, true);
  assert.equal(reloaded.pendingProject.titleBlockData.holder, 'New Client');
});

test('clearProjectStorage removes saved project and handoff keys', () => {
  const storage = createMemoryStorage({
    [PROJECT_STORAGE_KEY]: '{}',
    [HANDOFF_CODE_KEY]: '[IGA:40A]',
    [HANDOFF_TS_KEY]: '1234',
  });
  clearProjectStorage(storage);
  assert.equal(storage.getItem(PROJECT_STORAGE_KEY), null);
  assert.equal(storage.getItem(HANDOFF_CODE_KEY), null);
  assert.equal(storage.getItem(HANDOFF_TS_KEY), null);
});
