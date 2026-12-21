import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addCircuit,
  deleteCircuit,
  moveCircuit,
  parseFvData,
  splitCircuit,
} from './shorthandEditor.js';
import { parseUnifilarText, groupCircuitsByRcd } from '../parser/diagramParser.js';
import { STARTER_TEMPLATES } from '../config/starterTemplates.js';

const rebtDefaults = JSON.parse(
  readFileSync(new URL('../config/rebt_defaults.json', import.meta.url), 'utf8')
);

const BASE_SHORTHAND = [
  '[IGA:40A:2P] -> [SPD]',
  '[RCD:40A:30mA:2P:A]',
  '[PIA:10A:1.5mm:T18:15m] -> C1',
  '[PIA:16A:2.5mm:T20:20m] -> C2',
  '[RCD:40A:30mA:2P:A]',
  '[PIA:25A:6mm:T25:25m] -> C3',
  '[PIA:20A:4mm:T20:18m] -> C4',
].join('\n');

test('addCircuit appends standard and new REBT circuits to shorthand text', () => {
  const withFv = addCircuit(BASE_SHORTHAND, 'FV1', rebtDefaults);
  const pias = parseUnifilarText(withFv).filter((n) => n.type === 'PIA');
  assert.equal(pias.length, 5);
  assert.equal(pias[4].target, 'FV1');
  assert.equal(pias[4].rating, '25A');
  assert.equal(pias[4].cable, '6mm');
  assert.equal(pias[4].tube, 'T25');

  const withMotor = addCircuit(BASE_SHORTHAND, 'M1', rebtDefaults);
  const motorPias = parseUnifilarText(withMotor).filter((n) => n.type === 'PIA');
  assert.equal(motorPias[4].target, 'M1');
  assert.equal(motorPias[4].poles, '3P+N');

  const fromEmpty = addCircuit('', 'VE1', rebtDefaults);
  const emptyNodes = parseUnifilarText(fromEmpty);
  assert.ok(emptyNodes.some((n) => n.type === 'IGA'));
  assert.ok(emptyNodes.some((n) => n.type === 'PIA' && n.target === 'VE1'));
});

test('moveCircuit reorders circuits in shorthand text across RCDs while preserving headers', () => {
  const moved = moveCircuit(BASE_SHORTHAND, 0, 2);
  const groups = groupCircuitsByRcd(parseUnifilarText(moved));
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.flatMap((g) => g.children.map((p) => p.target)),
    ['C2', 'C3', 'C1', 'C4']
  );

  // Moving backward
  const movedBack = moveCircuit(moved, 2, 0);
  assert.deepEqual(
    parseUnifilarText(movedBack).filter((n) => n.type === 'PIA').map((p) => p.target),
    ['C1', 'C2', 'C3', 'C4']
  );

  // Out-of-bounds and same-index are safe no-ops
  assert.equal(moveCircuit(BASE_SHORTHAND, 1, 1), BASE_SHORTHAND);
  assert.equal(moveCircuit(BASE_SHORTHAND, -1, 2), BASE_SHORTHAND);
  assert.equal(moveCircuit(BASE_SHORTHAND, 0, 99), BASE_SHORTHAND);
});

test('splitCircuit duplicates a circuit row with halved length', () => {
  const split = splitCircuit(BASE_SHORTHAND, 1); // C2 at 20m -> two rows at 10m
  const pias = parseUnifilarText(split).filter((n) => n.type === 'PIA');
  assert.equal(pias.length, 5);
  assert.equal(pias[1].target, 'C2');
  assert.equal(pias[1].length, '10');
  assert.equal(pias[2].target, 'C2_Aux_2');
  assert.equal(pias[2].length, '10');
  assert.equal(pias[2].rating, '16A');

  // Supports explicit currentLength override (e.g. edited in table cell)
  const splitCustom = splitCircuit(BASE_SHORTHAND, 0, '30');
  const customPias = parseUnifilarText(splitCustom).filter((n) => n.type === 'PIA');
  assert.equal(customPias[0].length, '15');
  assert.equal(customPias[1].length, '15');
  assert.equal(customPias[1].target, 'C1_Aux_2');
});

test('deleteCircuit removes target circuit and preserves inline RCD headers', () => {
  const deleted = deleteCircuit(BASE_SHORTHAND, 1);
  const targets = parseUnifilarText(deleted).filter((n) => n.type === 'PIA').map((p) => p.target);
  assert.deepEqual(targets, ['C1', 'C3', 'C4']);

  // Inline [RCD] -> [PIA] -> C1 must preserve the [RCD]
  const inline = '[IGA:40A:2P] -> [RCD:40A:30mA:2P] -> [PIA:10A:1.5mm:T18] -> C1\n[PIA:16A:2.5mm:T20] -> C2';
  const afterDel = deleteCircuit(inline, 0);
  const nodes = parseUnifilarText(afterDel);
  assert.ok(nodes.some((n) => n.type === 'RCD'));
  assert.deepEqual(nodes.filter((n) => n.type === 'PIA').map((p) => p.target), ['C2']);
});

test('array overloads for moveCircuit, splitCircuit, addCircuit, deleteCircuit are immutable', () => {
  const initial = [
    { code: 'C1', length: 20 },
    { code: 'C2', length: 16 },
  ];
  const added = addCircuit(initial, 'EM1', rebtDefaults);
  assert.equal(initial.length, 2);
  assert.equal(added.length, 3);
  assert.equal(added[2].code, 'EM1');

  const moved = moveCircuit(added, 2, 0);
  assert.equal(moved[0].code, 'EM1');

  const split = splitCircuit(initial, 0);
  assert.equal(split.length, 3);
  assert.equal(split[0].length, 10);
  assert.equal(split[1].length, 10);

  const deleted = deleteCircuit(initial, 0);
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].code, 'C2');
});

test('parseFvData extracts [FV:...] syntax and checks < 10 kW limit', () => {
  assert.equal(parseFvData(BASE_SHORTHAND), null);

  const fv5 = parseFvData('[IGA:40A:2P] -> [SPD]\n[FV:5kW:25A:2P] -> FV1\n[PIA:25A:6mm:T25] -> FV1');
  assert.ok(fv5);
  assert.equal(fv5.powerKw, 5);
  assert.equal(fv5.powerLabel, '5kW');
  assert.equal(fv5.rating, '25A');
  assert.equal(fv5.poles, '2P');
  assert.equal(fv5.target, 'FV1');
  assert.equal(fv5.bidirectional, true);
  assert.equal(fv5.regulation, 'RD 244/2019');
  assert.equal(fv5.under10kW, true);

  const fvLarge = parseFvData('[FV:12.5kW:32A:4P] -> FV1');
  assert.equal(fvLarge.powerKw, 12.5);
  assert.equal(fvLarge.under10kW, false);
});

test('all 6 starter templates parse cleanly with expected circuit counts and solar PV < 10 kW', () => {
  assert.equal(STARTER_TEMPLATES.length, 6);
  const expectedCounts = {
    vivienda_basica: 6,
    vivienda_elevada: 8,
    vivienda_fv: 10,
    vivienda_ve: 8,
    local_comercial: 7,
    trifasica_industrial: 9,
  };

  for (const tpl of STARTER_TEMPLATES) {
    const nodes = parseUnifilarText(tpl.code);
    const pias = nodes.filter((n) => n.type === 'PIA');
    assert.equal(pias.length, expectedCounts[tpl.id], `Template ${tpl.id} circuit count`);
    assert.equal(pias.length, tpl.circuitCount, `Template ${tpl.id} metadata circuitCount`);

    const fv = parseFvData(tpl.code);
    if (fv) {
      assert.ok(fv.powerKw < 10, `Template ${tpl.id} solar PV must be < 10 kW (got ${fv.powerKw})`);
      assert.equal(fv.under10kW, true);
    }
  }
});
