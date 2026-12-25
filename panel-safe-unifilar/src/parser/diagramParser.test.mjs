import test from 'node:test';
import assert from 'node:assert/strict';
import { groupCircuitsByRcd, parseUnifilarText } from './diagramParser.js';

test('parses backwards-compatible shorthand and groups multi-RCD lines', () => {
  const nodes = parseUnifilarText([
    '[IGA:40A:2P] -> [SPD]',
    '[RCD:40A:30mA:2P]',
    '[PIA:10A:1.5mm:T18] -> C1',
    '[RCD_SI:40A:30mA:2P]',
    '[PIA:16A:2.5mm:T20] -> C2',
  ].join('\n'));

  const groups = groupCircuitsByRcd(nodes);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].children.length, 1);
  assert.equal(groups[0].children[0].target, 'C1');
  assert.equal(groups[1].rcd.type, 'RCD_SI');
  assert.equal(groups[1].children[0].target, 'C2');
});

test('parses curve, breaking capacity, multi-pole, RCD type/S/SI, length, and PV power tokens', () => {
  const nodes = parseUnifilarText([
    '[IGA:C32A:2P:6kA] -> [SPD:Combi]',
    '[RCD:40A:30mA:2P:A:SI:S]',
    '[PIA:C16:1P+N:2.5mm:T20:22m] -> C2',
    '[PIA:D25A:3P+N:6mm:T25:L30m] -> M1',
    '[FV:5kW:25A:2P] -> FV1',
  ].join('\n'));

  const iga = nodes.find((n) => n.type === 'IGA');
  assert.equal(iga.curve, 'C');
  assert.equal(iga.rating, '32A');
  assert.equal(iga.breakingCapacity, '6kA');

  const spd = nodes.find((n) => n.type === 'SPD');
  assert.equal(spd.subtype, 'Combi');

  const rcd = nodes.find((n) => n.type === 'RCD_SI');
  assert.equal(rcd.sensitivity, '30mA');
  assert.equal(rcd.rcdType, 'A');
  assert.equal(rcd.selective, true);

  const pias = nodes.filter((n) => n.type === 'PIA');
  assert.equal(pias[0].curve, 'C');
  assert.equal(pias[0].rating, '16A');
  assert.equal(pias[0].poles, '1P+N');
  assert.equal(pias[0].length, '22');

  assert.equal(pias[1].curve, 'D');
  assert.equal(pias[1].rating, '25A');
  assert.equal(pias[1].poles, '3P+N');
  assert.equal(pias[1].length, '30');

  const fv = nodes.find((n) => n.type === 'FV');
  assert.equal(fv.powerKw, '5kW');
});

test('parses explicit power (W) and voltage (V) tokens on PIA nodes', () => {
  const nodes = parseUnifilarText('[PIA:16A:4mm:T25:22.5m:4200W:400V] -> C2');
  const pia = nodes.find((n) => n.type === 'PIA');
  assert.equal(pia.rating, '16A');
  assert.equal(pia.cable, '4mm');
  assert.equal(pia.tube, 'T25');
  assert.equal(pia.length, '22.5');
  assert.equal(pia.power, '4200');
  assert.equal(pia.voltage, '400');
});

test('groupCircuitsByRcd says which circuits came before the first RCD, and when the RCD is assumed', () => {
  const [first] = groupCircuitsByRcd(parseUnifilarText('[PIA:10A] -> C1\n[RCD:40A:30mA]\n[PIA:16A] -> C2'));
  assert.deepEqual(first.beforeRcd.map((p) => p.target), ['C1']);
  assert.equal(first.assumed, undefined);

  const [none] = groupCircuitsByRcd(parseUnifilarText('[PIA:10A] -> C1'));
  assert.equal(none.assumed, true);

  const [normal] = groupCircuitsByRcd(parseUnifilarText('[RCD:40A:30mA]\n[PIA:16A] -> C2'));
  assert.equal(normal.beforeRcd, undefined);
});
