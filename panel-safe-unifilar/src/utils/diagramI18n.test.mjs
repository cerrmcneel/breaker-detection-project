import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_DIAGRAM_LANG,
  DIAGRAM_STRINGS,
  getIecIcon,
  resolveCircuitSpecs,
  resolveCircuitUsage,
} from './diagramI18n.js';

const rebtDefaults = JSON.parse(
  readFileSync(new URL('../config/rebt_defaults.json', import.meta.url), 'utf8')
);

test('DEFAULT_DIAGRAM_LANG is Spanish (es)', () => {
  assert.equal(DEFAULT_DIAGRAM_LANG, 'es');
});

test('analysis.html shorthand targets resolve in es, en, and fr', () => {
  const pias = [
    { id: 'p1', target: 'C2 (Tomas de Corriente)', rating: '16A', cable: '2.5mm', tube: 'T20' },
    { id: 'p2', target: 'C3 (Cocina y Horno)', rating: '25A', cable: '6mm', tube: 'T25' },
    { id: 'p3', target: 'C2_Aux_2', rating: '16A', cable: '2.5mm', tube: 'T20' },
    { id: 'p4', target: 'C1 (Alumbrado)', rating: '10A', cable: '1.5mm', tube: 'T18' },
    { id: 'p5', target: 'C4 (Lavadora / Termo)', rating: '20A', cable: '4mm', tube: 'T20' },
    { id: 'p6', target: 'C2_Aux_5', rating: '16A', cable: '2.5mm', tube: 'T20' },
  ];

  const esUsages = pias.map((p, i) => resolveCircuitUsage(p, i, 'es', rebtDefaults));
  assert.deepEqual(esUsages, [
    'Tomas de uso general',
    'Cocina y horno',
    'Tomas uso gral. (2)',
    'Alumbrado',
    'Lavadora / Termo',
    'Tomas uso gral. (5)',
  ]);

  const enUsages = pias.map((p, i) => resolveCircuitUsage(p, i, 'en', rebtDefaults));
  assert.deepEqual(enUsages, [
    'General Purpose Sockets',
    'Kitchen & Oven',
    'General Sockets (2)',
    'Lighting',
    'Laundry / Water Heater',
    'General Sockets (5)',
  ]);

  const frUsages = pias.map((p, i) => resolveCircuitUsage(p, i, 'fr', rebtDefaults));
  assert.deepEqual(frUsages, [
    'Prises usage général',
    'Cuisine et four',
    'Prises générales (2)',
    'Éclairage',
    'Lave-linge / Chauffe-eau',
    'Prises générales (5)',
  ]);
});

test('custom user destinations are preserved across all output languages', () => {
  const customPia = { id: 'c1', target: 'Piscina', rating: '16A', cable: '2.5mm', tube: 'T20' };
  for (const lang of ['es', 'en', 'fr']) {
    assert.equal(resolveCircuitUsage(customPia, 0, lang, rebtDefaults), 'Piscina');
  }
});

test('explicit cable and tube from shorthand override defaults', () => {
  const pia = { id: 'p1', target: 'C13 (Vehículo Eléctrico)', rating: '32A', cable: '10mm', tube: 'T32' };
  const specs = resolveCircuitSpecs(pia, 0, 'es', rebtDefaults);
  assert.equal(specs.usage, 'Recarga V.E.');
  assert.equal(specs.power, '7360');
  assert.equal(specs.section, '10');
  assert.equal(specs.tube, '32');
});

test('expanded REBT catalog (FV1, M1, EM1, VE1) and FV labels resolve in es, en, fr', () => {
  const cases = [
    { target: 'FV1', es: 'Autoconsumo', en: 'Autoconsumption', fr: 'Autoconsommation' },
    { target: 'M1', es: 'Motor', en: 'Motor', fr: 'Moteur' },
    { target: 'EM1', es: 'Electrodoméstico multifunción', en: 'Multi-function appliance', fr: 'Appareil multifonction' },
    { target: 'VE1', es: 'VE', en: 'EV', fr: 'VÉ' },
  ];

  for (const c of cases) {
    const pia = { id: c.target, target: c.target, rating: '16A' };
    assert.equal(resolveCircuitUsage(pia, 0, 'es', rebtDefaults), c.es);
    assert.equal(resolveCircuitUsage(pia, 0, 'en', rebtDefaults), c.en);
    assert.equal(resolveCircuitUsage(pia, 0, 'fr', rebtDefaults), c.fr);
  }

  assert.equal(DIAGRAM_STRINGS.es.fvLabel, 'Fotovoltaico');
  assert.equal(DIAGRAM_STRINGS.en.fvLabel, 'Photovoltaic');
  assert.equal(DIAGRAM_STRINGS.fr.fvLabel, 'Photovoltaïque');

  const motorSpecs = resolveCircuitSpecs({ id: 'm1', target: 'M1', rating: '25A', poles: '3P+N' }, 0, 'es', rebtDefaults);
  assert.equal(motorSpecs.voltage, '400');
});

test('getIecIcon maps circuit types and shape names to expected SVG shapes', () => {
  assert.equal(getIecIcon('Iluminación', '#000').shape, 'rect');
  assert.equal(getIecIcon('Tomas', '#000').shape, 'rect');
  assert.equal(getIecIcon('Frío', '#000').shape, 'rect');
  assert.equal(getIecIcon('Compresor', '#000').shape, 'circle');
  assert.equal(getIecIcon('Motores', '#000').shape, 'circle');
  assert.equal(getIecIcon('Calefacción', '#000').shape, 'circle');
  assert.equal(getIecIcon('Tomacorriente', '#000').shape, 'circle');
  assert.equal(getIecIcon('FV1', '#000').shape, 'triangle');
  assert.equal(getIecIcon('Bidireccional', '#000').shape, 'triangle');
  assert.equal(getIecIcon('VE1', '#000').shape, 'diamond');
  assert.equal(getIecIcon('Ascensor', '#000').shape, 'diamond');
  assert.equal(getIecIcon('Acondicionador', '#000').shape, 'pentagon');
  assert.equal(getIecIcon('pentagon', '#123456').color, '#123456');
});
