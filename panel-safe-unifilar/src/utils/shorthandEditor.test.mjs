import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addCircuit,
  deleteCircuit,
  moveCircuit,
  parseFvData,
  remapLineKeys,
  remapManualValues,
  remapNodeOffsets,
  splitCircuit,
  syncCircuitOverrides,
} from './shorthandEditor.js';
import { parseUnifilarText, groupCircuitsByRcd } from '../parser/diagramParser.js';
import { resolveCircuitSpecs } from './diagramI18n.js';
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

test('splitCircuit duplicates a circuit row while preserving original length on both halves', () => {
  const split = splitCircuit(BASE_SHORTHAND, 1); // C2 at 20m -> two rows at 20m
  const pias = parseUnifilarText(split).filter((n) => n.type === 'PIA');
  assert.equal(pias.length, 5);
  assert.equal(pias[1].target, 'C2');
  assert.equal(pias[1].length, '20');
  assert.equal(pias[2].target, 'C2_Aux_2');
  assert.equal(pias[2].length, '20');
  assert.equal(pias[2].rating, '16A');

  // Supports explicit currentLength override (e.g. edited in table cell)
  const splitCustom = splitCircuit(BASE_SHORTHAND, 0, '30');
  const customPias = parseUnifilarText(splitCustom).filter((n) => n.type === 'PIA');
  assert.equal(customPias[0].length, '30');
  assert.equal(customPias[1].length, '30');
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
  assert.equal(split[0].length, 20);
  assert.equal(split[1].length, 20);

  const deleted = deleteCircuit(initial, 0);
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].code, 'C2');
});

test('syncCircuitOverrides and remapManualValues persist typed values across move, split, and delete', () => {
  const oldPias = groupCircuitsByRcd(parseUnifilarText(BASE_SHORTHAND)).flatMap((g) => g.children);
  const manual = {
    [oldPias[0].id]: { usage: 'Salón LED', power: '1800', section: '2.5', tube: '20', length: '28' },
    [oldPias[1].id]: { power: '4200', voltage: '230', length: '35' },
  };
  const overrides = oldPias.map((p) => manual[p.id]);

  // 1. Move circuit 0 (C1) to index 2
  const movedCode = moveCircuit(BASE_SHORTHAND, 0, 2, overrides);
  const movedPias = groupCircuitsByRcd(parseUnifilarText(movedCode)).flatMap((g) => g.children);
  const movedManual = remapManualValues(
    oldPias.map((p) => p.id),
    movedPias.map((p) => p.id),
    manual,
    { type: 'move', fromIndex: 0, toIndex: 2 }
  );

  // C1 is now at index 2 with its typed values baked into shorthand + custom usage preserved
  const c1Specs = {
    ...resolveCircuitSpecs(movedPias[2], 2, 'es', rebtDefaults),
    ...movedManual[movedPias[2].id],
  };
  assert.equal(movedPias[2].target, 'C1');
  assert.equal(c1Specs.usage, 'Salón LED');
  assert.equal(c1Specs.power, '1800');
  assert.equal(c1Specs.section, '2.5');
  assert.equal(c1Specs.tube, '20');
  assert.equal(c1Specs.length, '28');

  // C2 is now at index 0 with its typed values intact
  const c2Specs = {
    ...resolveCircuitSpecs(movedPias[0], 0, 'es', rebtDefaults),
    ...movedManual[movedPias[0].id],
  };
  assert.equal(movedPias[0].target, 'C2');
  assert.equal(c2Specs.power, '4200');
  assert.equal(c2Specs.length, '35');

  // 2. Split circuit 0 (C2) -> both halves preserve length 35 and power 4200
  const splitCode = splitCircuit(movedCode, 0, '35', movedPias.map((p) => movedManual[p.id]));
  const splitPias = groupCircuitsByRcd(parseUnifilarText(splitCode)).flatMap((g) => g.children);
  const splitManual = remapManualValues(
    movedPias.map((p) => p.id),
    splitPias.map((p) => p.id),
    movedManual,
    { type: 'split', index: 0 }
  );
  assert.equal(splitPias[0].length, '35');
  assert.equal(splitPias[1].length, '35');
  assert.equal(splitPias[0].power, '4200');
  assert.equal(splitPias[1].power, '4200');
  // C1 shifted to index 3 and still keeps custom usage
  assert.equal(splitManual[splitPias[3].id].usage, 'Salón LED');

  // 3. Delete circuit 0 -> C1 shifts to index 2 and still preserves typed values
  const deletedCode = deleteCircuit(splitCode, 0, splitPias.map((p) => splitManual[p.id]));
  const deletedPias = groupCircuitsByRcd(parseUnifilarText(deletedCode)).flatMap((g) => g.children);
  const deletedManual = remapManualValues(
    splitPias.map((p) => p.id),
    deletedPias.map((p) => p.id),
    splitManual,
    { type: 'delete', index: 0 }
  );
  assert.equal(deletedPias[2].target, 'C1');
  assert.equal(deletedPias[2].power, '1800');
  assert.equal(deletedPias[2].length, '28');
  assert.equal(deletedManual[deletedPias[2].id].usage, 'Salón LED');

  // syncCircuitOverrides is a safe no-op when empty
  assert.equal(syncCircuitOverrides(BASE_SHORTHAND, []), BASE_SHORTHAND);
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

test('all 6 starter templates parse cleanly with expected circuit counts, REBT compliance, and solar PV < 10 kW', () => {
  assert.equal(STARTER_TEMPLATES.length, 6);
  const expectedCounts = {
    vivienda_basica: 5,
    vivienda_elevada: 8,
    vivienda_fv: 8,
    vivienda_ve: 8,
    local_comercial: 7,
    trifasica_industrial: 8,
  };

  for (const tpl of STARTER_TEMPLATES) {
    assert.ok(!tpl.code.includes('ITC-BT-03'), `Template ${tpl.id} must not cite ITC-BT-03 for solar limits`);
    const nodes = parseUnifilarText(tpl.code);
    const pias = nodes.filter((n) => n.type === 'PIA');
    const targets = pias.map((p) => p.target);
    assert.equal(pias.length, expectedCounts[tpl.id], `Template ${tpl.id} circuit count`);
    assert.equal(pias.length, tpl.circuitCount, `Template ${tpl.id} metadata circuitCount`);

    if (tpl.id === 'vivienda_basica') {
      assert.ok(!targets.includes('C9'), 'Vivienda Básica must not include C9 (air conditioning)');
    }
    if (tpl.id === 'vivienda_elevada' || tpl.id === 'local_comercial') {
      assert.ok(targets.includes('C9'), `${tpl.id} should include C9`);
    }

    const fv = parseFvData(tpl.code);
    if (fv) {
      assert.ok(fv.powerKw < 10, `Template ${tpl.id} solar PV must be < 10 kW (got ${fv.powerKw})`);
      assert.equal(fv.under10kW, true);
      assert.ok(tpl.code.includes('ITC-BT-04'), `Solar template ${tpl.id} should cite ITC-BT-04`);
      assert.ok(!targets.includes('FV1'), `Solar template ${tpl.id} must not duplicate FV1 as a PIA circuit`);
      assert.ok(!targets.includes('Bidireccional'), `Solar template ${tpl.id} must not include Bidireccional meter as a PIA circuit`);
    }
  }
});

test('remapLineKeys keeps values with their circuit when lines are added or removed above it', () => {
  const text = '[RCD:40A]\n[PIA:10A] -> C1\n[PIA:16A] -> C2\n[PIA:25A] -> C3';
  const entries = { di: 'd', 'rcd-node-0-0': 'r', 'pia-node-2-0': 'c2', 'node-3-0': 'c3' };

  // A comment written above C2
  assert.deepEqual(
    remapLineKeys(entries, text, '[RCD:40A]\n[PIA:10A] -> C1\n// nota\n[PIA:16A] -> C2\n[PIA:25A] -> C3'),
    { di: 'd', 'rcd-node-0-0': 'r', 'pia-node-3-0': 'c2', 'node-4-0': 'c3' },
  );
  // The C2 line removed: its entry goes, C3 moves up
  assert.deepEqual(
    remapLineKeys(entries, text, '[RCD:40A]\n[PIA:10A] -> C1\n[PIA:25A] -> C3'),
    { di: 'd', 'rcd-node-0-0': 'r', 'node-2-0': 'c3' },
  );
  // Editing inside a line changes nothing, and gives back the same object
  assert.equal(remapLineKeys(entries, text, text.replace('16A', '20A')), entries);
});

test('remapNodeOffsets moves dragged labels with their circuit and drops deleted ones', () => {
  const ids = (code) => {
    const groups = groupCircuitsByRcd(parseUnifilarText(code));
    return { pia: groups.flatMap((g) => g.children).map((p) => p.id), rcd: groups.map((g) => g.rcd.id) };
  };
  const old = ids(BASE_SHORTHAND);
  const offsets = {
    di: { x: 1, y: 1 },
    [`pia-${old.pia[0]}`]: { x: 10, y: 0 },
    [`pia-${old.pia[3]}`]: { x: 40, y: 0 },
    [`rcd-${old.rcd[1]}`]: { x: 7, y: 7 },
  };
  const run = (code, action) => {
    const now = ids(code);
    const next = remapNodeOffsets({
      offsets, oldPiaIds: old.pia, newPiaIds: now.pia, oldRcdIds: old.rcd, newRcdIds: now.rcd, action,
    });
    assert.deepEqual(next.di, { x: 1, y: 1 });
    assert.deepEqual(next[`rcd-${now.rcd[1]}`], { x: 7, y: 7 });
    return { xs: now.pia.map((id) => next[`pia-${id}`]?.x ?? 0), size: Object.keys(next).length };
  };

  assert.deepEqual(run(moveCircuit(BASE_SHORTHAND, 0, 2), { type: 'move', fromIndex: 0, toIndex: 2 }).xs, [0, 0, 10, 40]);
  assert.deepEqual(run(splitCircuit(BASE_SHORTHAND, 0), { type: 'split', index: 0 }).xs, [10, 0, 0, 0, 40]);
  const deleted = run(deleteCircuit(BASE_SHORTHAND, 0), { type: 'delete', index: 0 });
  assert.deepEqual(deleted.xs, [0, 0, 40]);
  assert.equal(deleted.size, 3);
});
