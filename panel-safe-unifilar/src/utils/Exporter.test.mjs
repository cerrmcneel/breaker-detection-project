import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMtdScheduleRows,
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
