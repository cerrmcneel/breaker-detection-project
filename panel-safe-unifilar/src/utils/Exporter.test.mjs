import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCieSummaryData,
  buildMtdScheduleRows,
  formatCieSummaryText,
  formatMtdScheduleCsv,
  formatMtdScheduleTsv,
} from './Exporter.js';

const SAMPLE_GROUPS = [
  {
    rcd: { type: 'RCD', rating: '40A / 30mA', sensitivity: '30mA', rcdType: 'A' },
    children: [
      { id: 'p1', target: 'C1', rating: '10A', poles: '2P', curve: 'C' },
      { id: 'p2', target: 'C2', rating: '16A', poles: '2P', curve: 'C' },
    ],
  },
  {
    rcd: { type: 'RCD_SI', rating: '40A', sensitivity: '30mA', rcdType: 'A', selective: true },
    children: [
      { id: 'p3', target: 'C9', rating: '25A', poles: '2P', curve: 'C' },
    ],
  },
];

const SAMPLE_CIRCUIT_DATA = {
  p1: { label: 'C1', usage: 'Alumbrado', power: '2300', section: '1.5', tube: '18', length: '15' },
  p2: { label: 'C2', usage: 'Tomas; salón', power: '3450', section: '2.5', tube: '20', length: '20' },
  p3: { label: 'C9', usage: 'Aire acondicionado', power: '5750', section: '6', tube: '25', length: '15' },
};

const HEADERS = ['Diferencial', 'Circuito', 'Tipo', 'Potencia', 'Sección', 'Tubo', 'Longitud', 'IΔn', 'Uso'];

test('buildMtdScheduleRows includes non-duplicated differential grouping info', () => {
  const rows = buildMtdScheduleRows(SAMPLE_GROUPS, SAMPLE_CIRCUIT_DATA, 'ID');
  assert.equal(rows.length, 3);
  assert.equal(rows[0].rcdGroup, 'ID 1 — 40A / 30mA (A)');
  assert.equal(rows[1].rcdGroup, 'ID 1 — 40A / 30mA (A)');
  assert.equal(rows[2].rcdGroup, 'ID 2 SI — 40A / 30mA (A S)');
});

test('formatMtdScheduleTsv includes differential column in every row', () => {
  const rows = buildMtdScheduleRows(SAMPLE_GROUPS, SAMPLE_CIRCUIT_DATA, 'ID');
  const tsv = formatMtdScheduleTsv(rows, HEADERS);
  const lines = tsv.split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], HEADERS.join('\t'));
  assert.ok(lines[1].startsWith('ID 1 — 40A / 30mA (A)\tC1\t'));
  assert.ok(lines[3].startsWith('ID 2 SI — 40A / 30mA (A S)\tC9\t'));
});

test('formatMtdScheduleCsv uses UTF-8 BOM, semicolons for Spanish Excel, and includes differential column', () => {
  const rows = buildMtdScheduleRows(SAMPLE_GROUPS, SAMPLE_CIRCUIT_DATA, 'ID');
  const csv = formatMtdScheduleCsv(rows, HEADERS);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'Diferencial;Circuito;Tipo;Potencia;Sección;Tubo;Longitud;IΔn;Uso');
  assert.ok(lines[1].startsWith('ID 1 — 40A / 30mA (A);C1;C10A 2P;2300 W;1.5 mm²;Ø18 mm;15 m;30mA;Alumbrado'));
  // Semicolon in usage must be quoted
  assert.ok(lines[2].endsWith(';"Tomas; salón"'));
  assert.ok(lines[3].startsWith('ID 2 SI — 40A / 30mA (A S);C9;'));
});

test('buildCieSummaryData and formatCieSummaryText include all legalization fields', () => {
  const pias = SAMPLE_GROUPS.flatMap((g) => g.children);
  const summary = buildCieSummaryData({
    selectedRegion: 'Comunidad Valenciana',
    metadataValues: {
      installer_company: 'Instalaciones Levante S.L.',
      reg_number: '10-B-000123',
      icc: '6 kA',
    },
    titleBlockData: {
      holder: 'Laura Gómez',
      address: 'Av. del Puerto 42, Valencia',
      cups: 'ES0021000012345678AB',
      date: '2026-12-22',
    },
    supplyPhase: 'single',
    supplyVoltage: 230,
    conductorSpec: '2x10',
    mainFeedData: {
      material: 'Cu',
      cableType: 'RZ1-K (AS)',
      conduitDiameter: '32',
      lengthMeters: '15',
      cgpFuse: '63A',
      earthingSystem: 'TT',
      earthResistance: '18',
      peSpec: '16mm² Cu / 3m',
    },
    installationMethod: 'B1',
    iga: { rating: '40A', poles: '2P' },
    igaCurve: 'C',
    igaBreakingKa: '6kA',
    spd: { subtype: 'Tipo 2' },
    rcdGroups: SAMPLE_GROUPS,
    pias,
    circuitData: SAMPLE_CIRCUIT_DATA,
    diSummary: { maxPowerKw: 9.2, vdropPercent: 0.91, vdropLimit: 1.5, ampacityCorrectedAmps: 50 },
    complianceWarnings: [],
    fvData: { target: 'FV1', powerLabel: '5kW' },
    showFvBranch: true,
    rcdShortLabel: 'ID',
  });

  assert.equal(summary.holder, 'Laura Gómez');
  assert.equal(summary.cups, 'ES0021000012345678AB');
  assert.equal(summary.maxPowerKw, '9.20 kW');
  assert.equal(summary.circuitCount, 3);
  assert.equal(summary.totalInstalledWatts, 11500);
  assert.match(summary.rcdSummary, /ID 1: 40A \/ 30mA \(A\) \[2\]/);
  assert.match(summary.fvSpec, /FV1 · 5kW/);

  const text = formatCieSummaryText(summary);
  assert.ok(text.includes('Laura Gómez'));
  assert.ok(text.includes('ES0021000012345678AB'));
  assert.ok(text.includes('Instalaciones Levante S.L.'));
  assert.ok(text.includes('9.20 kW'));
  assert.ok(text.includes('40A / 2P · C · 6kA'));
  assert.ok(text.includes('Tipo 2'));
  assert.ok(text.includes('11500 W (11.50 kW)'));
  assert.ok(text.includes('OK (0 avisos)'));
});
