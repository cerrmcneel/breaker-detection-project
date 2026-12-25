import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDiSummary,
  calculateMaxPowerKw,
  calculateVoltageDrop,
  evaluatePanelCompliance,
} from './rebtCalculator.js';

test('single-phase 32A D.I. 2x10mm2 Cu RZ1-K 17m yields 7.36 kW and <= 1.5% vdrop', () => {
  const di = calculateDiSummary({
    phase: 'single',
    voltage: 230,
    igaAmps: 32,
    conductorSpec: '2x10',
    material: 'Cu',
    cableType: 'RZ1-K (AS)',
    lengthMeters: 17,
    installationMethod: 'B1',
    meterLocation: 'cpm',
  });

  assert.equal(Number(di.maxPowerKw.toFixed(2)), 7.36);
  // 2 * 7360 * 17 / (44 * 10 * 230) = 2.47 V -> 1.07%
  assert.ok(di.vdropPercent > 1.0 && di.vdropPercent < 1.2);
  assert.equal(di.vdropLimit, 1.5);
  assert.equal(di.ampacityCorrectedAmps, 71);

  const warnings = evaluatePanelCompliance({ diSummary: di });
  assert.equal(warnings.length, 0);
});

test('three-phase 63A 400V calculates sqrt(3) * U * I max power', () => {
  const pKw = calculateMaxPowerKw({ phase: 'three', voltage: 400, igaAmps: 63 });
  assert.equal(Number(pKw.toFixed(2)), 43.65);
});

test('Al minimum section and > 1.5% D.I. voltage drop trigger ITC-BT-15 warnings', () => {
  const di = calculateDiSummary({
    phase: 'single',
    voltage: 230,
    igaAmps: 40,
    conductorSpec: '2x6',
    material: 'Al',
    cableType: 'RZ1-K (AS)',
    lengthMeters: 30,
    meterLocation: 'cpm',
  });

  const warnings = evaluatePanelCompliance({ diSummary: di });
  assert.ok(warnings.some((w) => w.key === 'di_min_section' && w.code === 'ITC-BT-15'));
  assert.ok(warnings.some((w) => w.key === 'di_vdrop' && w.code === 'ITC-BT-15'));
});

test('flags > 5 circuits per RCD (ITC-BT-25), Icc > IGA kA (ITC-BT-17), earth > 50V (ITC-BT-24), and circuit > 3% (ITC-BT-19)', () => {
  const vdropCircuit = calculateVoltageDrop({
    powerWatts: 3450,
    voltage: 230,
    phase: 'single',
    lengthMeters: 55,
    sectionMm2: 2.5,
    material: 'Cu',
    insulation: 'PVC',
  });
  assert.ok(vdropCircuit.percent > 3.0);

  const warnings = evaluatePanelCompliance({
    diSummary: calculateDiSummary({ igaAmps: 40, conductorSpec: '2x10', lengthMeters: 10 }),
    supplyConfig: {
      presumedIccKa: '10',
      igaBreakingKa: '6',
      earthResistanceOhm: '200',
    },
    rcdGroups: [
      {
        rcd: { sensitivity: '300mA' },
        children: new Array(6).fill({ id: 'p' }),
      },
    ],
    circuitResults: [{ label: 'C2', vdropPercent: vdropCircuit.percent }],
  });

  const keys = warnings.map((w) => w.key);
  assert.ok(keys.includes('rcd_max_circuits'));
  assert.ok(keys.includes('iga_icc'));
  assert.ok(keys.includes('earth_touch_voltage'));
  assert.ok(keys.includes('circuit_vdrop'));
});

test('flags FV generation >= 10 kW with ITC-BT-04 warning and passes < 10 kW', () => {
  const di = calculateDiSummary({ igaAmps: 40, conductorSpec: '2x10', lengthMeters: 10 });

  const warningsUnder = evaluatePanelCompliance({
    diSummary: di,
    fvData: { totalPowerKw: 5, under10kW: true },
  });
  assert.ok(!warningsUnder.some((w) => w.key === 'fv_over_10kw'));

  const warningsOver = evaluatePanelCompliance({
    diSummary: di,
    fvData: { totalPowerKw: 12.5, under10kW: false },
  });
  const fvWarn = warningsOver.find((w) => w.key === 'fv_over_10kw');
  assert.ok(fvWarn);
  assert.equal(fvWarn.code, 'ITC-BT-04');
  assert.equal(fvWarn.params.powerKw, 12.5);
});
