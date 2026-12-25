import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import {
  buildCieSummaryData,
  buildMtdScheduleRows,
  downloadMtdScheduleCsv,
  exportSvgToFile,
  exportSvgToImage,
  formatCieSummaryText,
  formatMtdScheduleTsv,
} from '../utils/Exporter';
import rebtDefaults from '../config/rebt_defaults.json';
import { useLanguage } from '../i18n.jsx';
import { groupCircuitsByRcd, parseUnifilarText } from '../parser/diagramParser';
import { DEFAULT_MAIN_FEED_DATA } from '../utils/projectPersistence';
import RebtTooltip from './RebtTooltip';
import {
  DEFAULT_DIAGRAM_LANG,
  DIAGRAM_LANGS,
  DIAGRAM_STRINGS,
  getIecIcon,
  is16A,
  isLightingCircuit,
  resolveCircuitSpecs,
} from '../utils/diagramI18n';
import {
  calculateDiSummary,
  calculateVoltageDrop,
  evaluatePanelCompliance,
  getInteriorAmpacity,
  getInteriorVdropLimit,
  parseNumericValue,
} from '../utils/rebtCalculator';
import {
  addCircuit,
  deleteCircuit,
  moveCircuit,
  parseFvData,
  remapManualValues,
  remapNodeOffsets,
  splitCircuit,
} from '../utils/shorthandEditor';

const WARNING_KEY_MAP = {
  di_min_section: 'warn_di_min_section',
  di_vdrop: 'warn_di_vdrop',
  di_ampacity: 'warn_di_ampacity',
  circuit_vdrop: 'warn_circuit_vdrop',
  circuit_ampacity: 'warn_circuit_ampacity',
  circuits_before_rcd: 'warn_circuits_before_rcd',
  rcd_assumed: 'warn_rcd_assumed',
  rcd_max_circuits: 'warn_rcd_max_circuits',
  iga_icc: 'warn_iga_icc',
  earth_touch_voltage: 'warn_earth_touch',
  fv_over_10kw: 'warn_fv_over_10kw',
};

const COMPACT_INPUT_STYLE = {
  background: '#191722',
  border: '1px solid rgba(255,255,255,0.1)',
  color: '#fff',
  padding: '4px 8px',
  borderRadius: '4px',
};

// A 10 px label, in points, once the drawing is fitted to an A4 landscape sheet
// (277 x 180 mm, see @media print). Under 5 pt it is hard to read on paper.
const MIN_PRINT_PT = 5;
function printedLabelPt(svgWidth, svgHeight) {
  const mmPerUnit = Math.min(277 / svgWidth, 180 / svgHeight);
  return 10 * mmPerUnit * (72 / 25.4);
}

const LABEL_COL_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  fontSize: '0.75rem',
  color: '#9ca3af',
  gap: '4px',
};

// NOTE: the SVG diagram ("esquema unifilar") defaults to Spanish ('es') for
// REBT / Industria compliance regardless of the surrounding UI language,
// while allowing the user to switch the diagram output between ES, EN, and FR.
export default function BoardVisualizer({
  parsedNodes,
  textCode = '',
  onTextChange = null,
  selectedRegion = '',
  metadataValues = {},
  titleBlockData = {},
  mainFeedData: controlledMainFeedData = null,
  onMainFeedDataChange = null,
  manualValues: controlledManualValues = null,
  onManualValuesChange = null,
  nodeOffsets: controlledNodeOffsets = null,
  onNodeOffsetsChange = null,
  onResetNodeOffsets = null,
}) {
  const { lang, t } = useLanguage();
  const svgRef = useRef(null);

  const [diagramLang, setDiagramLang] = useState(() => {
    const param = new URLSearchParams(window.location.search).get('outputLang');
    return DIAGRAM_LANGS.includes(param) ? param : DEFAULT_DIAGRAM_LANG;
  });
  const dStrings = DIAGRAM_STRINGS[diagramLang] || DIAGRAM_STRINGS[DEFAULT_DIAGRAM_LANG];

  // 1. FILTER AND GROUP NODES
  const iga = parsedNodes.find(n => n.type.toUpperCase() === 'IGA') || { type: 'IGA', rating: '40A', poles: '2P' };
  const spd = parsedNodes.find(n => n.type.toUpperCase() === 'SPD');
  const groups = groupCircuitsByRcd(parsedNodes);
  const rcdGroups = groups.filter(g => g.children.length > 0);
  const emptyRcdCount = groups.length - rcdGroups.length;
  const pias = rcdGroups.flatMap(g => g.children);
  const fvData = parseFvData(textCode);
  const hasFv1Circuit = pias.some((p) => /\bFV1\b/i.test(p.target || ''));
  const showFvBranch = hasFv1Circuit || Boolean(fvData);

  // 2. EDITABLE CIRCUIT CHARACTERISTICS, ENVELOPE & DRAGGABLE OFFSETS STATE
  const [internalManualValues, setInternalManualValues] = useState({});
  const [internalMainFeedData, setInternalMainFeedData] = useState({ ...DEFAULT_MAIN_FEED_DATA });
  const [internalNodeOffsets, setInternalNodeOffsets] = useState({});

  const manualValues = controlledManualValues ?? internalManualValues;
  const setManualValues = onManualValuesChange ?? setInternalManualValues;
  const mainFeedData = controlledMainFeedData ?? internalMainFeedData;
  const setMainFeedData = onMainFeedDataChange ?? setInternalMainFeedData;
  const nodeOffsets = controlledNodeOffsets ?? internalNodeOffsets;
  const setNodeOffsets = onNodeOffsetsChange ?? setInternalNodeOffsets;

  const [newCircuitType, setNewCircuitType] = useState('C2');
  const [mtdOpen, setMtdOpen] = useState(false);
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [cieOpen, setCieOpen] = useState(false);
  const [copiedCie, setCopiedCie] = useState(false);

  // Draggable SVG label offsets
  const dragStateRef = useRef(null);
  const [draggingKey, setDraggingKey] = useState(null);

  const toSvgCoords = useCallback((clientX, clientY) => {
    const svg = svgRef.current;
    if (!svg) return { x: clientX, y: clientY };
    const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    if (ctm && typeof svg.createSVGPoint === 'function') {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const transformed = pt.matrixTransform(ctm.inverse());
      return { x: transformed.x, y: transformed.y };
    }
    return { x: clientX, y: clientY };
  }, []);

  const updateDragPosition = useCallback((clientX, clientY) => {
    const active = dragStateRef.current;
    if (!active) return;
    const currentPt = toSvgCoords(clientX, clientY);
    const nextX = Math.round(active.initialOffset.x + (currentPt.x - active.startSvgPt.x));
    const nextY = Math.round(active.initialOffset.y + (currentPt.y - active.startSvgPt.y));
    setNodeOffsets((prev) => ({
      ...prev,
      [active.key]: { x: nextX, y: nextY },
    }));
  }, [setNodeOffsets, toSvgCoords]);

  const finishDrag = useCallback(() => {
    dragStateRef.current = null;
    setDraggingKey(null);
  }, []);

  useEffect(() => {
    if (!draggingKey) return undefined;
    const onWinMove = (event) => {
      if (!dragStateRef.current) return;
      updateDragPosition(event.clientX, event.clientY);
    };
    const onWinUp = () => {
      finishDrag();
    };
    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
    };
  }, [draggingKey, finishDrag, updateDragPosition]);

  const getDraggableProps = (nodeKey, testKey = nodeKey) => {
    const offset = nodeOffsets[nodeKey] || { x: 0, y: 0 };
    const isDraggingThis = draggingKey === nodeKey;
    return {
      className: `svg-draggable-label${isDraggingThis ? ' dragging' : ''}`,
      'data-testid': `draggable-${testKey}`,
      'data-offset-x': offset.x,
      'data-offset-y': offset.y,
      transform: `translate(${offset.x}, ${offset.y})`,
      style: { cursor: isDraggingThis ? 'grabbing' : 'grab' },
      onMouseDown: (e) => {
        e.stopPropagation();
      },
      onTouchStart: (e) => {
        e.stopPropagation();
      },
      onPointerDown: (e) => {
        e.stopPropagation();
        e.preventDefault();
        const startSvgPt = toSvgCoords(e.clientX, e.clientY);
        dragStateRef.current = {
          key: nodeKey,
          startSvgPt,
          initialOffset: { x: offset.x, y: offset.y },
        };
        setDraggingKey(nodeKey);
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture failures
        }
      },
      onPointerMove: (e) => {
        if (!dragStateRef.current || dragStateRef.current.key !== nodeKey) return;
        e.stopPropagation();
        updateDragPosition(e.clientX, e.clientY);
      },
      onPointerUp: (e) => {
        if (!dragStateRef.current || dragStateRef.current.key !== nodeKey) return;
        e.stopPropagation();
        try {
          e.currentTarget.releasePointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture release failures
        }
        finishDrag();
      },
    };
  };

  const handleResetPositions = () => {
    if (onResetNodeOffsets) {
      onResetNodeOffsets();
    } else {
      setNodeOffsets({});
    }
  };

  const supplyPhase = mainFeedData.supplyPhase ?? (/^[34]P/.test(iga.poles || '') ? 'three' : 'single');
  const supplyVoltage = supplyPhase === 'three' ? 400 : 230;
  const conductorSpec = mainFeedData.conductorSpec ?? (supplyPhase === 'three' ? '4x10' : '2x10');
  const installationMethod = mainFeedData.installationMethod ?? (supplyPhase === 'three' ? 'B2' : 'B1');
  const igaCurve = mainFeedData.igaCurve ?? (iga.curve || 'C');
  const igaBreakingKa = mainFeedData.igaBreakingKa ?? (iga.breakingCapacity || '6kA');

  const circuits16A = pias.filter(is16A);
  const circuitData = Object.fromEntries(pias.map((pia, idx) => {
    const base = resolveCircuitSpecs(pia, idx, diagramLang, rebtDefaults, circuits16A.indexOf(pia));
    const merged = {
      ...base,
      ...manualValues[pia.id],
      autoSuggested: !manualValues[pia.id],
    };
    const isThreePole = /^[34]P/.test(pia.poles || '');
    const circuitVdrop = calculateVoltageDrop({
      powerWatts: merged.power,
      voltage: merged.voltage,
      phase: isThreePole ? 'three' : 'single',
      lengthMeters: merged.length,
      sectionMm2: merged.section,
      material: 'Cu', // interior circuits are copper, whatever the D.I. is made of
      insulation: 'PVC',
    });
    const ampacity = getInteriorAmpacity({
      sectionMm2: merged.section,
      phase: isThreePole ? 'three' : 'single',
    });
    return [pia.id, {
      ...merged,
      vdropPercent: circuitVdrop ? circuitVdrop.percent : null,
      vdropLimit: getInteriorVdropLimit({
        installationUse: mainFeedData.installationUse,
        isLighting: isLightingCircuit(`${merged.label} ${merged.usage}`),
      }),
      ampacityAmps: ampacity ? ampacity.correctedAmps : null,
      ampacityMethod: ampacity ? ampacity.method : null,
    }];
  }));

  const diSummary = calculateDiSummary({
    phase: supplyPhase,
    voltage: supplyVoltage,
    igaAmps: parseNumericValue(iga.rating) || 40,
    conductorSpec,
    material: mainFeedData.material,
    cableType: mainFeedData.cableType,
    lengthMeters: mainFeedData.lengthMeters,
    installationMethod,
    meterLocation: mainFeedData.meterLocation,
  });

  const complianceWarnings = evaluatePanelCompliance({
    diSummary,
    supplyConfig: {
      presumedIccKa: metadataValues.icc,
      igaBreakingKa,
      earthResistanceOhm: mainFeedData.earthResistance,
    },
    rcdGroups,
    circuitResults: pias.map((p) => ({
      label: circuitData[p.id]?.label || p.id,
      vdropPercent: circuitData[p.id]?.vdropPercent ?? null,
      vdropLimit: circuitData[p.id]?.vdropLimit,
      ratingAmps: parseNumericValue(p.rating),
      sectionMm2: circuitData[p.id]?.section,
      ampacityAmps: circuitData[p.id]?.ampacityAmps ?? null,
      ampacityMethod: circuitData[p.id]?.ampacityMethod,
    })),
    fvData,
    circuitsBeforeRcd: (groups[0].beforeRcd || []).map((p) => circuitData[p.id]?.label || p.id),
    rcdAssumed: Boolean(groups[0].assumed) && pias.length > 0,
  });

  const handleCellChange = (id, field, value) => {
    setManualValues(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  };

  const handleMainFeedChange = (field, value) => {
    setMainFeedData(prev => ({ ...prev, [field]: value }));
  };

  const getOverridesByIndex = () => pias.map((p) => manualValues[p.id]);

  const applyCircuitMutation = (nextCode, action) => {
    const allNextGroups = groupCircuitsByRcd(parseUnifilarText(nextCode));
    const nextPias = allNextGroups.flatMap((g) => g.children);
    const oldIds = pias.map((p) => p.id);
    const newIds = nextPias.map((p) => p.id);
    setManualValues((prev) => remapManualValues(oldIds, newIds, prev, action));
    setNodeOffsets((prev) => remapNodeOffsets({
      offsets: prev,
      oldPiaIds: oldIds,
      newPiaIds: newIds,
      oldRcdIds: groups.map((g) => g.rcd.id),
      newRcdIds: allNextGroups.map((g) => g.rcd.id),
      action,
    }));
    onTextChange(nextCode);
  };

  const handleAddCircuit = () => {
    if (!onTextChange) return;
    onTextChange(addCircuit(textCode, newCircuitType, rebtDefaults));
  };

  const handleMoveCircuit = (fromIdx, toIdx) => {
    if (!onTextChange || Number.isNaN(toIdx) || fromIdx === toIdx) return;
    const nextCode = moveCircuit(textCode, fromIdx, toIdx, getOverridesByIndex());
    applyCircuitMutation(nextCode, { type: 'move', fromIndex: fromIdx, toIndex: toIdx });
  };

  const handleSplitCircuit = (idx, currentLength) => {
    if (!onTextChange) return;
    const nextCode = splitCircuit(textCode, idx, currentLength, getOverridesByIndex());
    applyCircuitMutation(nextCode, { type: 'split', index: idx });
  };

  const handleDeleteCircuit = (idx) => {
    if (!onTextChange) return;
    const nextCode = deleteCircuit(textCode, idx, getOverridesByIndex());
    applyCircuitMutation(nextCode, { type: 'delete', index: idx });
  };

  const mtdHeaders = [
    t('mtd_col_rcd'),
    t('mtd_col_circuit'),
    t('mtd_col_type'),
    t('mtd_col_power'),
    t('mtd_col_section'),
    t('mtd_col_tube'),
    t('mtd_col_length'),
    t('mtd_col_idn'),
    t('mtd_col_usage'),
  ];

  const copyTextToClipboard = async (text) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
  };

  const handleCopyTsv = async () => {
    const rows = buildMtdScheduleRows(rcdGroups, circuitData, dStrings.rcdShort);
    const tsv = formatMtdScheduleTsv(rows, mtdHeaders);
    await copyTextToClipboard(tsv);
    setCopiedTsv(true);
    setTimeout(() => setCopiedTsv(false), 2000);
  };

  const handleDownloadCsv = () => {
    const rows = buildMtdScheduleRows(rcdGroups, circuitData, dStrings.rcdShort);
    downloadMtdScheduleCsv(rows, mtdHeaders, 'tabla_circuitos_mtd.csv');
  };

  const cieSummary = buildCieSummaryData({
    selectedRegion,
    metadataValues,
    titleBlockData,
    supplyPhase,
    supplyVoltage,
    conductorSpec,
    mainFeedData,
    installationMethod,
    iga,
    igaCurve,
    igaBreakingKa,
    spd,
    rcdGroups,
    pias,
    circuitData,
    diSummary,
    complianceWarnings,
    fvData,
    showFvBranch,
    rcdShortLabel: dStrings.rcdShort,
  });

  const handleCopyCie = async () => {
    const text = formatCieSummaryText(cieSummary, {
      title: t('cie_summary_title'),
      holder: t('tb_holder_label'),
      address: t('tb_address_label'),
      cups: t('tb_cups_label'),
      region: t('region_label').replace(/:$/, ''),
      date: t('tb_date_label'),
      installer: t('cie_installer_label'),
      reg: t('cie_reg_label'),
      supply: t('supply_type'),
      supplyValue: supplyPhase === 'three' ? t('supply_three') : t('supply_single'),
      maxPower: t('max_power_label'),
      di: t('main_feed_title'),
      diVdrop: t('di_vdrop_label'),
      diIz: t('di_ampacity_label'),
      cgp: t('cgp_fuse'),
      iga: 'IGA',
      icc: t('cie_icc_label'),
      spd: t('cie_spd_label'),
      spdNone: t('cie_spd_none'),
      rcds: t('cie_rcds_label'),
      earthing: t('pe_spec'),
      circuits: t('cie_circuits_count'),
      installedPower: t('cie_installed_power'),
      fv: t('cie_fv_label'),
      fvNone: t('cie_fv_none'),
      compliance: t('cie_compliance_label'),
      complianceValue: cieSummary.warningsCount === 0
        ? t('cie_compliance_ok')
        : t('cie_compliance_warnings', { count: cieSummary.warningsCount }),
    });
    await copyTextToClipboard(text);
    setCopiedCie(true);
    setTimeout(() => setCopiedCie(false), 2000);
  };

  const renderLoadSymbol = (icon, cx, cy, testId) => {
    const shape = icon?.shape || 'socket';
    return (
      <g transform={`translate(${cx}, ${cy})`} data-testid={testId} data-shape={shape}>
        {shape === 'lighting' && (
          <g>
            <circle cx={0} cy={0} r={10.5} fill="#ffffff" stroke="#111827" strokeWidth="1.7" />
            <line x1={-7.4} y1={-7.4} x2={7.4} y2={7.4} stroke="#111827" strokeWidth="1.6" />
            <line x1={7.4} y1={-7.4} x2={-7.4} y2={7.4} stroke="#111827" strokeWidth="1.6" />
          </g>
        )}
        {shape === 'socket' && (
          <g>
            <line x1={0} y1={-11} x2={0} y2={-6} stroke="#111827" strokeWidth="1.7" />
            <path d="M -10 5 A 10 10 0 0 1 10 5" fill="#ffffff" stroke="#111827" strokeWidth="1.8" />
            <circle cx={0} cy={5} r={1.8} fill="#111827" />
          </g>
        )}
        {shape === 'motor' && (
          <g>
            <circle cx={0} cy={0} r={10.5} fill="#ffffff" stroke="#111827" strokeWidth="1.7" />
            <text x={0} y={3.8} fontSize="10.5" fontWeight="bold" textAnchor="middle" fill="#111827">M</text>
          </g>
        )}
        {shape === 'emergency' && (
          <g>
            <circle cx={0} cy={0} r={10.5} fill="#ffffff" stroke="#15803d" strokeWidth="1.8" />
            <text x={0} y={3.8} fontSize="10.5" fontWeight="bold" textAnchor="middle" fill="#15803d">E</text>
          </g>
        )}
        {shape === 'ev' && (
          <g>
            <circle cx={0} cy={0} r={10.5} fill="#ffffff" stroke="#1d4ed8" strokeWidth="1.8" />
            <text x={0} y={3.2} fontSize="8.5" fontWeight="bold" textAnchor="middle" fill="#1d4ed8">VE</text>
          </g>
        )}
        {shape === 'pv' && (
          <g>
            <rect x={-12} y={-8} width={24} height={16} rx={1.5} fill="#ffffff" stroke="#d97706" strokeWidth="1.8" />
            <line x1={-4} y1={-8} x2={-4} y2={8} stroke="#d97706" strokeWidth="1.2" />
            <line x1={4} y1={-8} x2={4} y2={8} stroke="#d97706" strokeWidth="1.2" />
            <line x1={-12} y1={0} x2={12} y2={0} stroke="#d97706" strokeWidth="1.2" />
          </g>
        )}
      </g>
    );
  };

  // 3. LAYOUT MATHEMATICS (keep svgHeight = 930 for 1-page A4 landscape @media print)
  const totalPiasCount = pias.length || 1;
  const colWidth = 160;
  const tableXStart = 150;
  const svgWidth = Math.max(1000, tableXStart + totalPiasCount * colWidth + 50);
  const svgHeight = 930;
  const printPt = printedLabelPt(svgWidth, svgHeight);

  const drawConductorSlashes = (x, y, poles = 2) => {
    const count = poles >= 4 ? 4 : poles >= 3 ? 3 : 2;
    return (
      <g stroke="#111827" strokeWidth="1.5">
        {Array.from({ length: count }).map((_, idx) => {
          const dy = (idx - (count - 1) / 2) * 3.5;
          return <line key={idx} x1={x - 6} y1={y + dy - 3} x2={x + 6} y2={y + dy + 3} />;
        })}
      </g>
    );
  };

  const drawGroundSymbol = (x, y, color = '#15803d') => (
    <g stroke={color} strokeWidth="1.7" fill="none">
      <line x1={x} y1={y} x2={x} y2={y + 10} />
      <line x1={x - 10} y1={y + 10} x2={x + 10} y2={y + 10} />
      <line x1={x - 6} y1={y + 14} x2={x + 6} y2={y + 14} />
      <line x1={x - 2.5} y1={y + 18} x2={x + 2.5} y2={y + 18} />
    </g>
  );

  const drawCgpSymbol = (x, y, isThreePhase = false) => {
    const w = isThreePhase ? 34 : 20;
    const h = 22;
    const offsets = isThreePhase ? [-9, 0, 9] : [0];
    return (
      <g>
        <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={2} fill="#ffffff" stroke="#111827" strokeWidth="1.6" />
        {offsets.map((dx, idx) => (
          <g key={idx}>
            <line x1={x + dx} y1={y - h / 2} x2={x + dx} y2={y + h / 2} stroke="#111827" strokeWidth="1.1" />
            <rect x={x + dx - 2.5} y={y - 6} width={5} height={12} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
          </g>
        ))}
      </g>
    );
  };

  const drawMeterSymbol = (x, y, isBidir = false) => (
    <g>
      <circle cx={x} cy={y} r={12.5} fill="#ffffff" stroke={isBidir ? '#d97706' : '#111827'} strokeWidth="1.7" />
      <text x={x} y={y + 3.2} fontSize="8.5" fontWeight="bold" textAnchor="middle" fill={isBidir ? '#b45309' : '#111827'}>
        {isBidir ? '⇄kWh' : 'kWh'}
      </text>
    </g>
  );

  const drawEnclosedBreaker = (x, y, { poles = 2, kind = 'pia', selective = false } = {}) => {
    const w = poles >= 3 ? 36 : 26;
    const h = 34;
    const bladeCount = poles >= 4 ? 4 : poles === 3 ? 3 : 2;
    const span = w - 12;
    const step = bladeCount > 1 ? span / (bladeCount - 1) : 0;
    const startBx = x - span / 2;

    return (
      <g>
        {kind === 'rcd' && selective && (
          <text x={x - w / 2 - 11} y={y + 21} fontSize="11" fontWeight="bold" fill="#dc2626">S</text>
        )}
        <rect x={x - w / 2} y={y} width={w} height={h} rx={2} fill="#ffffff" stroke="#111827" strokeWidth="1.7" />
        <line x1={x - w / 2 + 4} y1={y + 15} x2={x + w / 2 - 4} y2={y + 15} stroke="#6b7280" strokeWidth="1" strokeDasharray="2 2" />
        {Array.from({ length: bladeCount }).map((_, idx) => {
          const bx = startBx + idx * step;
          return (
            <g key={idx} stroke="#111827" strokeWidth="1.5" strokeLinecap="round">
              <line x1={bx + 2} y1={y + 6} x2={bx - 3} y2={y + 21} />
              <line x1={bx - 3} y1={y + 21} x2={bx - 3} y2={y + 26} />
              {kind === 'iga' && (
                <>
                  <line x1={bx - 2} y1={y + 8} x2={bx + 2} y2={y + 12} strokeWidth="1.1" />
                  <line x1={bx + 2} y1={y + 8} x2={bx - 2} y2={y + 12} strokeWidth="1.1" />
                </>
              )}
            </g>
          );
        })}
        {(kind === 'iga' || kind === 'pia') && (
          <rect
            x={x - w / 2 + 3}
            y={y + h - 6}
            width={w - 6}
            height={3.2}
            fill={kind === 'iga' ? '#111827' : '#dc2626'}
            rx={0.5}
          />
        )}
        {kind === 'rcd' && (
          <path
            d={`M ${x - 11} ${y + h + 3} A 11 6 0 0 0 ${x + 11} ${y + h + 3}`}
            fill="none"
            stroke="#0284c7"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}
      </g>
    );
  };

  const drawSpdSymbol = (x, y) => (
    <g>
      <rect x={x - 12} y={y} width={24} height={28} rx={2} fill="#ffffff" stroke="#dc2626" strokeWidth="1.8" />
      <polygon
        points={`${x + 2},${y + 4} ${x - 5},${y + 15} ${x + 1},${y + 15} ${x - 2},${y + 24} ${x + 6},${y + 13} ${x},${y + 13}`}
        fill="#dc2626"
      />
    </g>
  );

  const triggerDownload = (format) => {
    if (!svgRef.current) return;
    if (format === 'svg') {
      exportSvgToFile(svgRef.current, dStrings.exportFilename);
      return;
    }
    exportSvgToImage(svgRef.current, dStrings.exportFilename, format, 2);
  };

  const triggerPrint = () => {
    window.print();
  };

  const installerName =
    metadataValues.installer_company || metadataValues.company_name || metadataValues.installer_name || '';
  const installerReg =
    metadataValues.reg_number || metadataValues.cert_number || metadataValues.installer_id
    || metadataValues.puds_code || metadataValues.installer_license || metadataValues.exp_number || '';
  const showTitleBlock = titleBlockData.showTitleBlock !== false;
  const showLegend = titleBlockData.showLegend !== false;
  const titleBlockX = Math.max(480, svgWidth - 520);
  const titleBlockW = svgWidth - 10 - titleBlockX;

  return (
    <div className="visualizer-container">
      <div className="visualizer-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '12px', flexWrap: 'wrap' }}>
        <h3 className="visualizer-title" style={{ margin: 0 }}>{t('visualizer_title')}</h3>

        <div className="diagram-actions-row" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <fieldset className="output-lang-fieldset" data-testid="output-lang-selector">
            <legend className="output-lang-legend">{t('output_lang_label')}</legend>
            <div className="output-lang-options">
              {DIAGRAM_LANGS.map((code) => (
                <div key={code} className="output-lang-option">
                  <input
                    type="radio"
                    name="diagram-output-lang"
                    id={`diagram-lang-${code}`}
                    value={code}
                    checked={diagramLang === code}
                    onChange={() => setDiagramLang(code)}
                    className="visually-hidden"
                  />
                  <label
                    htmlFor={`diagram-lang-${code}`}
                    className={`output-lang-pill${diagramLang === code ? ' active' : ''}`}
                  >
                    {t(`output_lang_${code}`)}
                  </label>
                </div>
              ))}
            </div>
          </fieldset>

          <button type="button" className="macro-btn main-head-btn" onClick={() => triggerDownload('png')}>
            {t('download_png')}
          </button>
          <button type="button" className="macro-btn main-head-btn" data-testid="download-svg-btn" onClick={() => triggerDownload('svg')}>
            {t('download_svg')}
          </button>
          <button type="button" className="macro-btn main-head-btn" style={{ background: '#3b82f6', color: '#fff', borderColor: '#2563eb' }} onClick={triggerPrint}>
            {t('print_pdf')}
          </button>
        </div>
      </div>

      {lang !== 'es' && diagramLang === 'es' && (
        <p className="output-lang-note">{t('output_lang_note')}</p>
      )}

      {pias.length > 0 && printPt < MIN_PRINT_PT && (
        <p className="output-lang-note" role="status" data-testid="print-size-note">
          {t('print_too_small', { count: pias.length, pt: printPt.toFixed(1) })}
        </p>
      )}

      {emptyRcdCount > 0 && (
        <p className="output-lang-note" role="status">{t('rcd_without_circuits', { count: emptyRcdCount })}</p>
      )}

      {pias.length === 0 ? (
        <div className="empty-visualizer-state">
          <p>{t('empty_state')}</p>
        </div>
      ) : (
        <div className="diagram-stack" style={{ display: 'flex', flexDirection: 'column', gap: '20px', background: '#1c1924', padding: '20px', borderRadius: '12px', border: '1px solid rgba(145, 55, 175, 0.2)' }}>

          {/* 4A. MAIN FEED / D.I. & HEADER ENVELOPE CONTROLS */}
          <div className="diagram-editor-table" style={{ background: '#100e16', padding: '16px', borderRadius: '8px' }}>
            <span className="macro-label" style={{ marginBottom: '12px' }}>{t('main_feed_title')}</span>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px' }}>
              <label htmlFor="supply-phase-select" style={LABEL_COL_STYLE}>
                <span className="label-with-tooltip">
                  <span>{t('supply_type')}</span>
                  <RebtTooltip
                    id="supply"
                    reference="ITC-BT-15 · ITC-BT-19"
                    text={t('tooltip_rebt_supply')}
                  />
                </span>
                <select
                  id="supply-phase-select"
                  value={supplyPhase}
                  onChange={(e) => handleMainFeedChange('supplyPhase', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '140px' }}
                >
                  <option value="single">{t('supply_single')}</option>
                  <option value="three">{t('supply_three')}</option>
                </select>
              </label>

              <label htmlFor="installation-use-select" style={LABEL_COL_STYLE}>
                {t('installation_use')}
                <select
                  id="installation-use-select"
                  value={mainFeedData.installationUse}
                  onChange={(e) => handleMainFeedChange('installationUse', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '190px' }}
                >
                  <option value="vivienda">{t('use_vivienda')}</option>
                  <option value="otros">{t('use_otros')}</option>
                </select>
              </label>

              <label htmlFor="main-feed-conductors" style={LABEL_COL_STYLE}>
                {t('main_feed_conductor')}
                <input
                  id="main-feed-conductors"
                  type="text"
                  value={conductorSpec}
                  onChange={(e) => handleMainFeedChange('conductorSpec', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '90px' }}
                />
              </label>

              <label htmlFor="di-material-select" style={LABEL_COL_STYLE}>
                {t('di_material')}
                <select
                  id="di-material-select"
                  value={mainFeedData.material}
                  onChange={(e) => handleMainFeedChange('material', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '68px' }}
                >
                  <option value="Cu">Cu</option>
                  <option value="Al">Al</option>
                </select>
              </label>

              <label htmlFor="main-feed-cable" style={LABEL_COL_STYLE}>
                {t('main_feed_cable')}
                <input
                  id="main-feed-cable"
                  type="text"
                  value={mainFeedData.cableType}
                  onChange={(e) => handleMainFeedChange('cableType', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '110px' }}
                />
              </label>

              <label htmlFor="main-feed-conduit" style={LABEL_COL_STYLE}>
                {t('main_feed_conduit')}
                <input
                  id="main-feed-conduit"
                  type="text"
                  value={mainFeedData.conduitDiameter}
                  onChange={(e) => handleMainFeedChange('conduitDiameter', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '70px' }}
                />
              </label>

              <label htmlFor="di-length-input" style={LABEL_COL_STYLE}>
                {t('di_length')}
                <input
                  id="di-length-input"
                  type="text"
                  inputMode="decimal"
                  value={mainFeedData.lengthMeters}
                  onChange={(e) => handleMainFeedChange('lengthMeters', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '72px' }}
                />
              </label>

              <label htmlFor="di-method-select" style={LABEL_COL_STYLE}>
                {t('di_method')}
                <select
                  id="di-method-select"
                  value={installationMethod}
                  onChange={(e) => handleMainFeedChange('installationMethod', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '76px' }}
                >
                  {['A1', 'B1', 'B2', 'C', 'E', 'F'].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>

              <label htmlFor="di-meter-select" style={LABEL_COL_STYLE}>
                {t('di_meter_loc')}
                <select
                  id="di-meter-select"
                  value={mainFeedData.meterLocation}
                  onChange={(e) => handleMainFeedChange('meterLocation', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '230px' }}
                >
                  <option value="cpm">{t('meter_cpm')}</option>
                  <option value="parcial">{t('meter_parcial')}</option>
                  <option value="centralizado">{t('meter_centralizado')}</option>
                </select>
              </label>

              <label htmlFor="cgp-fuse-input" style={LABEL_COL_STYLE}>
                {t('cgp_fuse')}
                <input
                  id="cgp-fuse-input"
                  type="text"
                  value={mainFeedData.cgpFuse}
                  onChange={(e) => handleMainFeedChange('cgpFuse', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '70px' }}
                />
              </label>

              <label htmlFor="earthing-system-select" style={LABEL_COL_STYLE}>
                <span className="label-with-tooltip">
                  <span>{t('earthing_system')}</span>
                  <RebtTooltip
                    id="spd"
                    reference="ITC-BT-23"
                    text={t('tooltip_rebt_spd')}
                  />
                </span>
                <select
                  id="earthing-system-select"
                  value={mainFeedData.earthingSystem}
                  onChange={(e) => handleMainFeedChange('earthingSystem', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '76px' }}
                >
                  <option value="TT">TT</option>
                  <option value="TN-S">TN-S</option>
                  <option value="IT">IT</option>
                </select>
              </label>

              <label htmlFor="earth-resistance-input" style={LABEL_COL_STYLE}>
                <span className="label-with-tooltip">
                  <span>{t('earth_resistance')}</span>
                  <RebtTooltip
                    id="rcd"
                    reference="ITC-BT-24 · ITC-BT-25"
                    text={t('tooltip_rebt_rcd')}
                  />
                </span>
                <input
                  id="earth-resistance-input"
                  type="text"
                  inputMode="decimal"
                  placeholder="37"
                  value={mainFeedData.earthResistance}
                  onChange={(e) => handleMainFeedChange('earthResistance', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '70px' }}
                />
              </label>

              <label htmlFor="pe-spec-input" style={LABEL_COL_STYLE}>
                {t('pe_spec')}
                <input
                  id="pe-spec-input"
                  type="text"
                  value={mainFeedData.peSpec}
                  onChange={(e) => handleMainFeedChange('peSpec', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '125px' }}
                />
              </label>

              <label htmlFor="iga-curve-select" style={LABEL_COL_STYLE}>
                <span className="label-with-tooltip">
                  <span>{t('iga_curve')}</span>
                  <RebtTooltip
                    id="iga"
                    reference="ITC-BT-17 · UNE-EN 60898"
                    text={t('tooltip_rebt_iga')}
                  />
                </span>
                <select
                  id="iga-curve-select"
                  value={igaCurve}
                  onChange={(e) => handleMainFeedChange('igaCurve', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '68px' }}
                >
                  <option value="C">C</option>
                  <option value="B">B</option>
                  <option value="D">D</option>
                </select>
              </label>

              <label htmlFor="iga-breaking-select" style={LABEL_COL_STYLE}>
                {t('iga_breaking')}
                <select
                  id="iga-breaking-select"
                  value={igaBreakingKa}
                  onChange={(e) => handleMainFeedChange('igaBreakingKa', e.target.value)}
                  style={{ ...COMPACT_INPUT_STYLE, width: '78px' }}
                >
                  <option value="4.5kA">4.5 kA</option>
                  <option value="6kA">6 kA</option>
                  <option value="10kA">10 kA</option>
                  <option value="15kA">15 kA</option>
                </select>
              </label>
            </div>
          </div>

          {/* 4B. LIVE REBT SUMMARY & COMPLIANCE WARNINGS */}
          <div className="diagram-editor-table no-print" data-testid="rebt-compliance-panel" style={{ background: '#100e16', padding: '14px 16px', borderRadius: '8px' }}>
            <span className="macro-label">{t('rebt_summary_title')}</span>
            <div className="rebt-metrics-row">
              <div className="rebt-metric-pill ok">
                <span>{t('max_power_label')}:</span>
                <strong>{diSummary.maxPowerKw !== null ? `${diSummary.maxPowerKw.toFixed(2)} kW` : '—'}</strong>
              </div>
              <div className={`rebt-metric-pill ${diSummary.vdropPercent !== null && diSummary.vdropPercent > diSummary.vdropLimit ? 'warn' : 'ok'}`}>
                <span>{t('di_vdrop_label')}:</span>
                <strong>
                  {diSummary.vdropPercent !== null
                    ? `${diSummary.vdropPercent.toFixed(2)}% / ${diSummary.vdropLimit.toFixed(1)}%`
                    : '—'}
                </strong>
              </div>
              <div className={`rebt-metric-pill ${diSummary.ampacityCorrectedAmps !== null && diSummary.ampacityCorrectedAmps < diSummary.igaAmps ? 'warn' : 'ok'}`}>
                <span>{t('di_ampacity_label')}:</span>
                <strong>
                  {diSummary.ampacityCorrectedAmps !== null
                    ? `${diSummary.ampacityCorrectedAmps.toFixed(1)} A ≥ ${diSummary.igaAmps} A`
                    : '—'}
                </strong>
              </div>
            </div>
            {complianceWarnings.length === 0 ? (
              <p className="rebt-ok-banner">{t('rebt_ok')}</p>
            ) : (
              <ul className="rebt-avisos-list" role="status">
                {complianceWarnings.map((w, idx) => (
                  <li key={`${w.key}-${idx}`}>
                    {t(WARNING_KEY_MAP[w.key] || w.key, { code: w.code, ...w.params })}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 4C. EDITABLE CIRCUITS TABLE (keep exact 6 <input>s per <tr>) */}
          <div className="diagram-editor-table" style={{ overflowX: 'auto', background: '#100e16', padding: '16px', borderRadius: '8px' }}>
            <span className="macro-label" style={{ marginBottom: '12px' }}>{t('table_title')}</span>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', color: '#e5e7eb', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_ref')}</th>
                  <th scope="col" style={{ padding: '8px' }}><span className="visually-hidden">{t('unreviewed_badge')}</span></th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_usage')}</th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_power')}</th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_voltage')}</th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_cable')}</th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_tube')}</th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_length')}</th>
                  <th scope="col" style={{ padding: '8px' }}>
                    <span className="label-with-tooltip">
                      <span>{t('col_vdrop')}</span>
                      <RebtTooltip
                        id="vdrop"
                        reference="ITC-BT-19"
                        text={t('tooltip_rebt_vdrop')}
                      />
                    </span>
                  </th>
                  <th scope="col" style={{ padding: '8px' }}>{t('col_actions')}</th>
                </tr>
              </thead>
              <tbody>
                {pias.map((pia, idx) => {
                  const data = circuitData[pia.id] || { label: '', usage: '', power: '', voltage: '230', section: '1.5', tube: '16', length: '15', vdropPercent: null };
                  const vdropWarn = data.vdropPercent !== null && data.vdropPercent > data.vdropLimit;
                  return (
                    <tr key={pia.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: data.autoSuggested ? 'rgba(234, 179, 8, 0.06)' : 'transparent' }}>
                      <td style={{ padding: '6px', fontWeight: 'bold', color: '#c084fc' }}>{data.label}</td>
                      <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>
                        {data.autoSuggested && (
                          <span title={t('unreviewed_tooltip')} style={{ fontSize: '0.7rem', color: '#eab308', border: '1px solid rgba(234,179,8,0.4)', borderRadius: '4px', padding: '2px 6px' }}>
                            ⚠ {t('unreviewed_badge')}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="text"
                          value={data.usage}
                          onChange={(e) => handleCellChange(pia.id, 'usage', e.target.value)}
                          style={{ ...COMPACT_INPUT_STYLE, width: '100%', minWidth: '215px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="number"
                          value={data.power}
                          onChange={(e) => handleCellChange(pia.id, 'power', e.target.value)}
                          style={{ ...COMPACT_INPUT_STYLE, width: '90px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="text"
                          value={data.voltage}
                          onChange={(e) => handleCellChange(pia.id, 'voltage', e.target.value)}
                          style={{ ...COMPACT_INPUT_STYLE, width: '60px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="text"
                          value={data.section}
                          onChange={(e) => handleCellChange(pia.id, 'section', e.target.value)}
                          style={{ ...COMPACT_INPUT_STYLE, width: '70px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="text"
                          value={data.tube}
                          onChange={(e) => handleCellChange(pia.id, 'tube', e.target.value)}
                          style={{ ...COMPACT_INPUT_STYLE, width: '70px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${t('col_length')} ${data.label}`}
                          value={data.length}
                          onChange={(e) => handleCellChange(pia.id, 'length', e.target.value)}
                          style={{ ...COMPACT_INPUT_STYLE, width: '70px' }}
                        />
                      </td>
                      <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>
                        <span
                          data-testid="circuit-vdrop"
                          className={`vdrop-badge ${vdropWarn ? 'warn' : 'ok'}`}
                        >
                          {data.vdropPercent !== null ? `${data.vdropPercent.toFixed(2)}%${vdropWarn ? ' !' : ''}` : '—'}
                        </span>
                      </td>
                      <td style={{ padding: '6px' }}>
                        <div className="circuit-row-actions">
                          <select
                            className="circuit-move-select"
                            data-testid={`move-circuit-${idx}`}
                            aria-label={`${t('move_to_placeholder')} ${data.label}`}
                            value=""
                            onChange={(e) => {
                              if (e.target.value !== '') {
                                handleMoveCircuit(idx, Number(e.target.value));
                              }
                            }}
                          >
                            <option value="">{t('move_to_placeholder')}</option>
                            {pias.map((_, pos) => (
                              <option key={pos} value={pos} disabled={pos === idx}>
                                {t('move_to_pos', { pos: pos + 1 })}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="circuit-action-btn"
                            data-testid={`split-circuit-${idx}`}
                            onClick={() => handleSplitCircuit(idx, data.length)}
                          >
                            {t('btn_split')}
                          </button>
                          <button
                            type="button"
                            className="circuit-action-btn circuit-delete-btn"
                            data-testid={`delete-circuit-${idx}`}
                            onClick={() => handleDeleteCircuit(idx)}
                          >
                            {t('btn_delete')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* No-syntax Add Circuit bar */}
            <div className="circuit-table-actions" data-testid="circuit-table-actions">
              <select
                className="add-circuit-select"
                data-testid="add-circuit-type-select"
                aria-label={t('select_circuit_type')}
                value={newCircuitType}
                onChange={(e) => setNewCircuitType(e.target.value)}
              >
                {Object.keys(rebtDefaults).map((code) => {
                  const label = rebtDefaults[code][`name_${lang}`] || rebtDefaults[code].name;
                  return (
                    <option key={code} value={code}>
                      {code} — {label} ({rebtDefaults[code].mcb})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                className="macro-btn main-head-btn"
                data-testid="add-circuit-btn"
                onClick={handleAddCircuit}
              >
                + {t('btn_add_circuit')}
              </button>
            </div>
          </div>

          {/* 4D. COLLAPSIBLE MTD CIRCUIT SCHEDULE EXPORT (collapsed by default, .no-print) */}
          <details
            className="diagram-editor-table no-print mtd-schedule-details"
            data-testid="mtd-schedule-details"
            open={mtdOpen}
            onToggle={(e) => setMtdOpen(e.currentTarget.open)}
          >
            <summary className="mtd-schedule-summary" data-testid="mtd-schedule-summary">
              <span>{t('mtd_schedule_title')}</span>
              <span className="mtd-schedule-count">({pias.length})</span>
            </summary>
            {mtdOpen && (
              <div className="mtd-schedule-body">
                <div className="mtd-export-actions">
                  <button
                    type="button"
                    className="macro-btn main-head-btn"
                    data-testid="mtd-copy-tsv-btn"
                    onClick={handleCopyTsv}
                  >
                    {copiedTsv ? t('mtd_copied_tsv') : t('mtd_copy_tsv')}
                  </button>
                  <button
                    type="button"
                    className="macro-btn main-head-btn"
                    data-testid="mtd-download-csv-btn"
                    onClick={handleDownloadCsv}
                  >
                    {t('mtd_download_csv')}
                  </button>
                </div>
                <table className="mtd-schedule-table" data-testid="mtd-schedule-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('mtd_col_circuit')}</th>
                      <th scope="col">{t('mtd_col_type')}</th>
                      <th scope="col">{t('mtd_col_power')}</th>
                      <th scope="col">{t('mtd_col_section')}</th>
                      <th scope="col">{t('mtd_col_tube')}</th>
                      <th scope="col">{t('mtd_col_length')}</th>
                      <th scope="col">{t('mtd_col_idn')}</th>
                      <th scope="col">{t('mtd_col_usage')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rcdGroups.map((group, groupIdx) => {
                      const isSi = group.rcd.type?.toUpperCase() === 'RCD_SI' || group.rcd.class === 'RCD_SI';
                      const sens = group.rcd.sensitivity || '30mA';
                      const rcdRating = group.rcd.rating || '40A';
                      const baseDetail = rcdRating.includes(sens) ? rcdRating : `${rcdRating} / ${sens}`;
                      const rcdTypeTag = [group.rcd.rcdType, group.rcd.selective ? 'S' : ''].filter(Boolean).join(' ');
                      const groupHeader = `${dStrings.rcdShort} ${groupIdx + 1}${isSi ? ' SI' : ''} — ${baseDetail}${rcdTypeTag ? ` (${rcdTypeTag})` : ''}`;

                      return (
                        <React.Fragment key={`mtd-group-${groupIdx}`}>
                          <tr className="mtd-rcd-group-row">
                            <td colSpan={8}>{groupHeader}</td>
                          </tr>
                          {group.children.map((pia) => {
                            const data = circuitData[pia.id] || {};
                            const curve = pia.curve || 'C';
                            const rating = pia.rating || '16A';
                            const poles = pia.poles || '2P';
                            const typeLabel = rating.startsWith(curve) ? `${rating} ${poles}` : `${curve}${rating} ${poles}`;
                            return (
                              <tr key={`mtd-${pia.id}`}>
                                <td>{data.label || pia.target || pia.id}</td>
                                <td>{typeLabel}</td>
                                <td>{data.power ? `${data.power} W` : '?'}</td>
                                <td>{data.section ? `${data.section} mm²` : '?'}</td>
                                <td>{data.tube ? `Ø${data.tube} mm` : '?'}</td>
                                <td>{data.length ? `${data.length} m` : '?'}</td>
                                <td>{sens}</td>
                                <td>{data.usage || ''}</td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </details>

          {/* 4E. COLLAPSIBLE FICHA RESUMEN CIE DRAWER (collapsed by default, .no-print) */}
          <details
            className="diagram-editor-table no-print cie-summary-details"
            data-testid="cie-summary-details"
            open={cieOpen}
            onToggle={(e) => setCieOpen(e.currentTarget.open)}
          >
            <summary className="mtd-schedule-summary" data-testid="cie-summary-toggle">
              <span>{t('cie_summary_title')}</span>
              <span className="mtd-schedule-count">
                {cieSummary.maxPowerKw} · {cieSummary.circuitCount}
              </span>
            </summary>
            {cieOpen && (
              <div className="cie-summary-body" data-testid="cie-summary-body">
                <div className="mtd-export-actions">
                  <button
                    type="button"
                    className="macro-btn main-head-btn"
                    data-testid="copy-cie-btn"
                    onClick={handleCopyCie}
                  >
                    {copiedCie ? t('cie_copied_btn') : t('cie_copy_btn')}
                  </button>
                </div>

                <div className="cie-sections-grid">
                  <div className="cie-section-card">
                    <h4 className="cie-section-heading">{t('cie_section_admin')}</h4>
                    <dl className="cie-fields-list">
                      <div><dt>{t('tb_holder_label')}</dt><dd>{cieSummary.holder || '—'}</dd></div>
                      <div><dt>{t('tb_address_label')}</dt><dd>{cieSummary.address || '—'}</dd></div>
                      <div><dt>{t('tb_cups_label')}</dt><dd>{cieSummary.cups || '—'}</dd></div>
                      <div><dt>{t('region_label').replace(/:$/, '')}</dt><dd>{cieSummary.region || '—'}</dd></div>
                      <div><dt>{t('tb_date_label')}</dt><dd>{cieSummary.date || '—'}</dd></div>
                      <div><dt>{t('cie_installer_label')}</dt><dd>{cieSummary.installerName || '—'}</dd></div>
                      <div><dt>{t('cie_reg_label')}</dt><dd>{cieSummary.installerReg || '—'}</dd></div>
                    </dl>
                  </div>

                  <div className="cie-section-card">
                    <h4 className="cie-section-heading">{t('cie_section_supply')}</h4>
                    <dl className="cie-fields-list">
                      <div><dt>{t('supply_type')}</dt><dd>{supplyPhase === 'three' ? t('supply_three') : t('supply_single')}</dd></div>
                      <div><dt>{t('max_power_label')}</dt><dd>{cieSummary.maxPowerKw}</dd></div>
                      <div><dt>{t('main_feed_conductor')}</dt><dd>{cieSummary.diSpec}</dd></div>
                      <div><dt>{t('di_vdrop_label')}</dt><dd>{cieSummary.diVdrop}</dd></div>
                      <div><dt>{t('di_ampacity_label')}</dt><dd>{cieSummary.diIz}</dd></div>
                      <div><dt>{t('cgp_fuse')}</dt><dd>{cieSummary.cgpFuse}</dd></div>
                    </dl>
                  </div>

                  <div className="cie-section-card">
                    <h4 className="cie-section-heading">{t('cie_section_protections')}</h4>
                    <dl className="cie-fields-list">
                      <div><dt>IGA</dt><dd>{cieSummary.igaSpec}</dd></div>
                      <div><dt>{t('cie_icc_label')}</dt><dd>{cieSummary.icc || '—'}</dd></div>
                      <div><dt>{t('cie_spd_label')}</dt><dd>{cieSummary.spdSpec || t('cie_spd_none')}</dd></div>
                      <div><dt>{t('cie_rcds_label')}</dt><dd>{cieSummary.rcdSummary || '—'}</dd></div>
                      <div><dt>{t('pe_spec')}</dt><dd>{cieSummary.earthSpec}</dd></div>
                    </dl>
                  </div>

                  <div className="cie-section-card">
                    <h4 className="cie-section-heading">{t('cie_section_circuits')}</h4>
                    <dl className="cie-fields-list">
                      <div><dt>{t('cie_circuits_count')}</dt><dd>{cieSummary.circuitCount}</dd></div>
                      <div>
                        <dt>{t('cie_installed_power')}</dt>
                        <dd>
                          {cieSummary.totalInstalledWatts > 0
                            ? `${cieSummary.totalInstalledWatts} W (${(cieSummary.totalInstalledWatts / 1000).toFixed(2)} kW)`
                            : '—'}
                        </dd>
                      </div>
                      <div><dt>{t('cie_fv_label')}</dt><dd>{cieSummary.fvSpec || t('cie_fv_none')}</dd></div>
                      <div>
                        <dt>{t('cie_compliance_label')}</dt>
                        <dd className={cieSummary.warningsCount === 0 ? 'cie-status-ok' : 'cie-status-warn'}>
                          {cieSummary.warningsCount === 0
                            ? t('cie_compliance_ok')
                            : t('cie_compliance_warnings', { count: cieSummary.warningsCount })}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </div>
            )}
          </details>

          {/* 5. Crisp, High-Contrast SVG Drawing (Black/White for submission) */}
          <div style={{ background: '#ffffff', padding: '16px', borderRadius: '8px', boxShadow: 'inset 0 0 10px rgba(0,0,0,0.1)' }}>
            <TransformWrapper
              minScale={0.25}
              maxScale={8}
              initialScale={0.68}
              centerOnInit
              wheel={{ step: 0.002 }}
              doubleClick={{ mode: 'reset' }}
              panning={{ excluded: ['svg-draggable-label'] }}
            >
              {({ zoomIn, zoomOut, resetTransform }) => (
                <>
                  <div className="diagram-zoom-controls" style={{ display: 'flex', gap: '8px', marginBottom: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="macro-btn" onClick={() => zoomIn()}>＋ {t('zoom_in')}</button>
                    <button type="button" className="macro-btn" onClick={() => zoomOut()}>－ {t('zoom_out')}</button>
                    <button type="button" className="macro-btn" onClick={() => resetTransform()}>⟲ {t('zoom_reset')}</button>
                    <button
                      type="button"
                      className="macro-btn no-print"
                      data-testid="reset-positions-btn"
                      onClick={handleResetPositions}
                    >
                      ↺ {t('btn_reset_positions')}
                    </button>
                    <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>
                      {t('zoom_hint')} · {t('drag_labels_hint')}
                    </span>
                  </div>
                  <TransformComponent wrapperStyle={{ width: '100%', height: '72vh', cursor: 'grab', background: '#ffffff', borderRadius: '6px', border: '1px solid rgba(0,0,0,0.08)' }}>
            <svg
              ref={svgRef}
              lang={diagramLang}
              role="img"
              aria-label={dStrings.svgAriaLabel}
              width={svgWidth}
              height={svgHeight}
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              style={{ display: 'block', background: '#ffffff', fontFamily: 'Inter, "Segoe UI", Arial, sans-serif', userSelect: 'none' }}
            >
              {/* White background card block */}
              <rect width="100%" height="100%" fill="#ffffff" />

              {/* 5A. MAIN INCOMING HEAD (CGP / kWh / D.I.) */}
              <line x1={400} y1={10} x2={400} y2={94} stroke="#111827" strokeWidth="2" />
              {drawCgpSymbol(400, 21, supplyPhase === 'three')}
              {drawMeterSymbol(400, 50, showFvBranch)}
              {drawConductorSlashes(400, 76, supplyPhase === 'three' ? 4 : 2)}
              <g {...getDraggableProps('di')}>
                <rect x={416} y={24} width={220} height={60} fill="none" pointerEvents="all" className="svg-draggable-label" />
                <text x={378} y={24} fontSize="10" fontWeight="bold" textAnchor="end" fill="#111827" className="svg-draggable-label">
                  CGP {mainFeedData.cgpFuse || '63A'}
                </text>
                <text x={422} y={42} fontSize="11" fontWeight="bold" fill="#111827" className="svg-draggable-label">
                  {dStrings.diPrefix} ({conductorSpec}) mm² {mainFeedData.material}
                </text>
                <text x={422} y={57} fontSize="10.5" fill="#374151" className="svg-draggable-label">
                  {mainFeedData.cableType} · L={mainFeedData.lengthMeters || '15'}m
                </text>
                <text x={422} y={72} fontSize="10.5" fill="#374151" className="svg-draggable-label">
                  {dStrings.conduitPrefix}{mainFeedData.conduitDiameter}mm ({installationMethod})
                </text>
              </g>

              {/* IGA SWITCH (Enclosed Breaker) */}
              <line x1={400} y1={128} x2={400} y2={180} stroke="#111827" strokeWidth="2" />
              {drawEnclosedBreaker(400, 94, { poles: supplyPhase === 'three' ? 4 : 2, kind: 'iga' })}
              <g {...getDraggableProps('iga')}>
                <rect x={420} y={92} width={125} height={46} fill="none" pointerEvents="all" className="svg-draggable-label" />
                <text x={426} y={105} fontSize="11" fontWeight="bold" fill="#111827" className="svg-draggable-label">{dStrings.igaLabel}</text>
                <text x={426} y={120} fontSize="11" fill="#111827" className="svg-draggable-label">
                  {iga.rating || '40A'} / {iga.poles || (supplyPhase === 'three' ? '4P' : '2P')}
                </text>
                <text x={426} y={133} fontSize="9.5" fill="#374151" className="svg-draggable-label">
                  {igaCurve} · {igaBreakingKa}
                </text>
              </g>

              {/* SPD (Overvoltage Protector) + Earthing */}
              {spd && (
                <>
                  <line x1={400} y1={154} x2={502} y2={154} stroke="#111827" strokeWidth="2" />
                  <line x1={514} y1={168} x2={514} y2={188} stroke="#15803d" strokeWidth="1.8" strokeDasharray="3 2" />
                  {drawSpdSymbol(514, 140)}
                  {drawGroundSymbol(514, 188, '#15803d')}
                  <g {...getDraggableProps('spd')}>
                    <rect x={532} y={140} width={190} height={68} fill="none" pointerEvents="all" className="svg-draggable-label" />
                    <text x={536} y={154} fontSize="10" fontWeight="bold" fill="#dc2626" className="svg-draggable-label">{dStrings.spdLine1}</text>
                    <text x={536} y={167} fontSize="10" fill="#111827" className="svg-draggable-label">
                      {spd.subtype ? `${dStrings.spdLine2} · ${spd.subtype}` : dStrings.spdLine2}
                    </text>
                    <text x={536} y={204} fontSize="9.5" fill="#15803d" className="svg-draggable-label">
                      {mainFeedData.earthingSystem}{mainFeedData.earthResistance ? ` ${mainFeedData.earthResistance}Ω` : ''} · PE {mainFeedData.peSpec}
                    </text>
                  </g>
                </>
              )}

              {/* 5A-FV. LEFT-SIDE AUTOCONSUMO SOLAR PV BRANCH (x = 95) */}
              {showFvBranch && (
                <g data-testid="svg-fv-branch">
                  <text x={95} y={24} fontSize="10" fontWeight="bold" textAnchor="middle" fill="#d97706">
                    {dStrings.fvBranchTitle}
                  </text>
                  <text x={95} y={38} fontSize="9.5" textAnchor="middle" fill="#374151">
                    {dStrings.fvLabel}{fvData?.powerLabel ? ` · ${fvData.powerLabel}` : ''}
                  </text>
                  <line x1={95} y1={68} x2={95} y2={180} stroke="#d97706" strokeWidth="2.2" />
                  <circle cx={95} cy={180} r={4} fill="#d97706" />
                  {renderLoadSymbol(getIecIcon('pv', '#d97706'), 95, 58, 'svg-fv-icon')}
                  <text x={114} y={62} fontSize="10" fontWeight="bold" fill="#111827">
                    {fvData?.target || 'FV1'} ({dStrings.fvShort})
                  </text>
                  {fvData && (
                    <g data-testid="svg-fv-bidirectional">
                      {drawEnclosedBreaker(95, 86, { poles: 2, kind: 'pia' })}
                      <text x={116} y={101} fontSize="9.5" fontWeight="bold" fill="#111827">
                        {dStrings.fvBidirectional}
                      </text>
                      <text x={116} y={115} fontSize="9" fill="#374151">
                        {dStrings.fvRegulation}{fvData.rating ? ` · ${fvData.rating}` : ''}
                      </text>
                    </g>
                  )}
                </g>
              )}

              {/* 5B. MAIN BUSBAR (Thick Horizontal Line) */}
              <line x1={80} y1={180} x2={svgWidth - 80} y2={180} stroke="#000000" strokeWidth="6" strokeLinecap="square" />

              {/* 5C. DIFFERENTIAL RCD GROUPS & SUB-BUSBARS */}
              {(() => {
                let piaIdx = 0;
                return rcdGroups.map((group, groupIdx) => {
                  const groupPiaCount = group.children.length;

                  const startX = tableXStart + piaIdx * colWidth;
                  const endX = tableXStart + (piaIdx + groupPiaCount - 1) * colWidth;
                  const rcdX = (startX + endX) / 2;

                  piaIdx += groupPiaCount;

                  const isSi = group.rcd.type?.toUpperCase() === 'RCD_SI' || group.rcd.class === 'RCD_SI';
                  const rcdLabel = rcdGroups.length > 1
                    ? `${dStrings.rcdShort} ${groupIdx + 1}${isSi ? ' SI' : ''}`
                    : (isSi ? dStrings.rcdSiLabel : dStrings.rcdLabel);
                  const sens = group.rcd.sensitivity || '30mA';
                  const rating = group.rcd.rating || '40A';
                  const baseDetail = rating.includes(sens) ? rating : `${rating} / ${sens}`;
                  const extraTags = [group.rcd.rcdType, group.rcd.selective ? 'S' : ''].filter(Boolean).join(' ');
                  const rcdDetail = extraTags ? `${baseDetail} (${extraTags})` : baseDetail;

                  return (
                    <g key={groupIdx}>
                      <line x1={rcdX} y1={180} x2={rcdX} y2={212} stroke="#111827" strokeWidth="2" />
                      <line x1={rcdX} y1={246} x2={rcdX} y2={290} stroke="#111827" strokeWidth="2" />
                      {drawEnclosedBreaker(rcdX, 212, {
                        poles: /^[34]P/.test(group.rcd.poles || '') ? 4 : 2,
                        kind: 'rcd',
                        selective: group.rcd.selective,
                      })}
                      <g {...getDraggableProps(`rcd-${group.rcd.id}`, `rcd-${groupIdx}`)}>
                        <rect x={rcdX + 20} y={214} width={135} height={36} fill="none" pointerEvents="all" className="svg-draggable-label" />
                        <text x={rcdX + 24} y={228} fontSize="11" fontWeight="bold" fill="#111827" className="svg-draggable-label">{rcdLabel}</text>
                        <text x={rcdX + 24} y={243} fontSize="10.5" fill="#374151" className="svg-draggable-label">{rcdDetail}</text>
                      </g>

                      <line x1={startX} y1={290} x2={endX} y2={290} stroke="#111827" strokeWidth="4" />

                      {group.children.map((pia) => {
                        const globalIdx = pias.indexOf(pia);
                        const cX = tableXStart + globalIdx * colWidth;
                        const data = circuitData[pia.id] || { label: '', usage: '', power: '', voltage: '230', section: '1.5', tube: '16', length: '15' };
                        const polesCount = /^[34]P/.test(pia.poles || '') ? 4 : 2;
                        const piaDisplayRating = pia.curve && pia.rating && !pia.rating.startsWith(pia.curve)
                          ? `${pia.curve}${pia.rating}`
                          : (pia.rating || '16A');

                        return (
                          <g key={pia.id}>
                            <line x1={cX} y1={290} x2={cX} y2={316} stroke="#111827" strokeWidth="2" />
                            <line x1={cX} y1={350} x2={cX} y2={556} stroke="#111827" strokeWidth="2" />
                            <line x1={cX} y1={580} x2={cX} y2={600} stroke="#111827" strokeWidth="1.8" />
                            {drawEnclosedBreaker(cX, 316, { poles: polesCount, kind: 'pia' })}
                            {drawConductorSlashes(cX, 392, polesCount)}
                            <g {...getDraggableProps(`pia-${pia.id}`)} data-pia-index={globalIdx}>
                              <rect x={cX + 16} y={316} width={96} height={36} fill="none" pointerEvents="all" className="svg-draggable-label" />
                              <text x={cX + 20} y={330} fontSize="11" fontWeight="bold" fill="#111827" className="svg-draggable-label">{dStrings.piaLabel}</text>
                              <text x={cX + 20} y={345} fontSize="10.5" fill="#374151" className="svg-draggable-label">{piaDisplayRating}</text>
                            </g>

                            <text
                              x={cX - 8}
                              y={538}
                              transform={`rotate(-90, ${cX - 8}, 538)`}
                              fontSize="9.5"
                              fill="#111827"
                            >
                              {`(${polesCount}x${data.section || '?'})+${dStrings.earthConductor}x${data.section || '?'}mm²Cu`}
                            </text>
                            <text
                              x={cX + 16}
                              y={538}
                              transform={`rotate(-90, ${cX + 16}, 538)`}
                              fontSize="9.5"
                              fill="#374151"
                            >
                              {`${dStrings.conduitPrefix}Ø${data.tube || '?'}mm`}
                            </text>

                            {renderLoadSymbol(getIecIcon(`${data.label} ${data.usage}`, '#111827'), cX, 568, `iec-load-icon-${globalIdx}`)}
                          </g>
                        );
                      })}
                    </g>
                  );
                });
              })()}

              {/* 5D. CHARACTERISTICS DATA TABLE */}
              {(() => {
                const tableY = 600;
                const rowH = 30;
                const labelW = 150;
                const rowTitles = dStrings.rowTitles;

                return (
                  <g stroke="#000000" strokeWidth="1.5">
                    {rowTitles.map((_, rIdx) => (
                      <line
                        key={rIdx}
                        x1={10}
                        y1={tableY + rIdx * rowH}
                        x2={svgWidth - 10}
                        y2={tableY + rIdx * rowH}
                      />
                    ))}
                    <line
                      x1={10}
                      y1={tableY + rowTitles.length * rowH}
                      x2={svgWidth - 10}
                      y2={tableY + rowTitles.length * rowH}
                    />

                    <line x1={10} y1={tableY} x2={10} y2={tableY + rowTitles.length * rowH} />
                    <line x1={labelW} y1={tableY} x2={labelW} y2={tableY + rowTitles.length * rowH} />

                    {pias.map((_, pIdx) => {
                      const x = labelW + pIdx * colWidth;
                      return (
                        <line
                          key={pIdx}
                          x1={x}
                          y1={tableY}
                          x2={x}
                          y2={tableY + rowTitles.length * rowH}
                        />
                      );
                    })}
                    <line
                      x1={svgWidth - 10}
                      y1={tableY}
                      x2={svgWidth - 10}
                      y2={tableY + rowTitles.length * rowH}
                    />

                    {rowTitles.map((title, rIdx) => (
                      <text
                        key={rIdx}
                        x={20}
                        y={tableY + rIdx * rowH + 20}
                        fontSize="10"
                        fontWeight="bold"
                        fill="#000000"
                        stroke="none"
                      >
                        {title}
                      </text>
                    ))}

                    {pias.map((pia, pIdx) => {
                      const data = circuitData[pia.id] || { label: '', usage: '', power: '', voltage: '230', section: '1.5', tube: '16', length: '15' };
                      const colX = labelW + pIdx * colWidth + colWidth / 2;

                      return (
                        <g key={pia.id} stroke="none" fill="#000000" fontSize="10" textAnchor="middle">
                          <text x={colX} y={tableY + 20}>
                            {data.usage.length > 24 ? data.usage.substring(0, 22) + '..' : data.usage}
                          </text>
                          <text x={colX} y={tableY + 1 * rowH + 20}>{data.power || '?'} W</text>
                          <text x={colX} y={tableY + 2 * rowH + 20}>{data.voltage} V</text>
                          <text x={colX} y={tableY + 3 * rowH + 20}>{data.section || '?'} mm²</text>
                          <text x={colX} y={tableY + 4 * rowH + 20}>Ø{data.tube || '?'} mm</text>
                          <text x={colX} y={tableY + 5 * rowH + 20}>{data.length || '?'} m</text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()}

              {/* 5E. EMBEDDED 10-ITEM SYMBOL LEGEND (Bottom-Left, y = 792..922) */}
              {showLegend && (
                <g data-testid="svg-legend">
                  <rect x={10} y={792} width={455} height={130} fill="#ffffff" stroke="#111827" strokeWidth="1.5" />
                  <line x1={10} y1={812} x2={465} y2={812} stroke="#111827" strokeWidth="1" />
                  <text x={20} y={806} fontSize="10" fontWeight="bold" fill="#111827">{dStrings.legendTitle}</text>

                  {/* Col 1 (5 items) */}
                  <rect x={22} y={818} width={12} height={12} rx={1} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <rect x={26} y={820} width={4} height={8} fill="#ffffff" stroke="#111827" strokeWidth="1" />
                  <text x={42} y={828} fontSize="8.8" fill="#111827">{dStrings.legendCgp}</text>

                  <circle cx={28} cy={844} r={6.5} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <text x={28} y={846.5} fontSize="5.5" fontWeight="bold" textAnchor="middle" fill="#111827">kWh</text>
                  <text x={42} y={847} fontSize="8.8" fill="#111827">{dStrings.legendMeter}</text>

                  <rect x={22} y={856} width={12} height={12} rx={1} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <line x1={25} y1={858} x2={24} y2={865} stroke="#111827" strokeWidth="1.1" />
                  <line x1={31} y1={858} x2={30} y2={865} stroke="#111827" strokeWidth="1.1" />
                  <rect x={23.5} y={865} width={9} height={2} fill="#111827" />
                  <text x={42} y={865} fontSize="8.8" fill="#111827">{dStrings.legendIga}</text>

                  <rect x={22} y={874} width={12} height={11} rx={1} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <path d="M 23 887 A 5 3 0 0 0 33 887" fill="none" stroke="#0284c7" strokeWidth="1.5" />
                  <text x={42} y={883} fontSize="8.8" fill="#111827">{dStrings.legendRcd}</text>

                  <rect x={22} y={893} width={12} height={12} rx={1} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <line x1={25} y1={895} x2={24} y2={901} stroke="#111827" strokeWidth="1.1" />
                  <line x1={31} y1={895} x2={30} y2={901} stroke="#111827" strokeWidth="1.1" />
                  <rect x={23.5} y={902} width={9} height={2} fill="#dc2626" />
                  <text x={42} y={902} fontSize="8.8" fill="#111827">{dStrings.legendPia}</text>

                  {/* Col 2 (5 items) */}
                  <rect x={238} y={818} width={12} height={12} rx={1} fill="#ffffff" stroke="#dc2626" strokeWidth="1.2" />
                  <polygon points="245,820 241,825 244,825 243,829 247,824 244,824" fill="#dc2626" />
                  <text x={258} y={828} fontSize="8.8" fill="#111827">{dStrings.legendSpd}</text>

                  <line x1={244} y1={837} x2={244} y2={843} stroke="#15803d" strokeWidth="1.2" />
                  <line x1={237} y1={843} x2={251} y2={843} stroke="#15803d" strokeWidth="1.2" />
                  <line x1={240} y1={846} x2={248} y2={846} stroke="#15803d" strokeWidth="1.2" />
                  <text x={258} y={847} fontSize="8.8" fill="#111827">{dStrings.legendGround}</text>

                  <circle cx={244} cy={862} r={6} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <line x1={240} y1={858} x2={248} y2={866} stroke="#111827" strokeWidth="1.1" />
                  <line x1={248} y1={858} x2={240} y2={866} stroke="#111827" strokeWidth="1.1" />
                  <text x={258} y={865} fontSize="8.8" fill="#111827">{dStrings.legendLight}</text>

                  <path d="M 238 884 A 6 6 0 0 1 250 884" fill="none" stroke="#111827" strokeWidth="1.3" />
                  <circle cx={244} cy={884} r={1.2} fill="#111827" />
                  <text x={258} y={883} fontSize="8.8" fill="#111827">{dStrings.legendSocket}</text>

                  <circle cx={244} cy={899} r={6} fill="#ffffff" stroke="#111827" strokeWidth="1.2" />
                  <text x={244} y={901.5} fontSize="6.5" fontWeight="bold" textAnchor="middle" fill="#111827">M</text>
                  <text x={258} y={902} fontSize="8.8" fill="#111827">{dStrings.legendSpecial}</text>

                  <text x={20} y={917} fontSize="8" fill="#4b5563">
                    {dStrings.tbGround}: {mainFeedData.earthingSystem} · PE {mainFeedData.peSpec}
                  </text>
                </g>
              )}

              {/* 5F. EMBEDDED CAJETÍN / TITLE BLOCK (Bottom-Right, y = 792..922) */}
              {showTitleBlock && (
                <g data-testid="svg-title-block">
                  <rect x={titleBlockX} y={792} width={titleBlockW} height={130} fill="#ffffff" stroke="#111827" strokeWidth="1.5" />
                  <line x1={titleBlockX} y1={814} x2={titleBlockX + titleBlockW} y2={814} stroke="#111827" strokeWidth="1" />
                  <line x1={titleBlockX} y1={841} x2={titleBlockX + titleBlockW} y2={841} stroke="#111827" strokeWidth="1" />
                  <line x1={titleBlockX} y1={868} x2={titleBlockX + titleBlockW} y2={868} stroke="#111827" strokeWidth="1" />
                  <line x1={titleBlockX} y1={895} x2={titleBlockX + titleBlockW} y2={895} stroke="#111827" strokeWidth="1" />
                  <line x1={titleBlockX + titleBlockW * 0.56} y1={814} x2={titleBlockX + titleBlockW * 0.56} y2={922} stroke="#111827" strokeWidth="1" />

                  <text x={titleBlockX + 10} y={807} fontSize="10" fontWeight="bold" fill="#111827">
                    {dStrings.titleBlockTitle} · {supplyPhase === 'three' ? dStrings.tbThreePhase : dStrings.tbSinglePhase} · {mainFeedData.earthingSystem}
                  </text>
                  <text x={titleBlockX + titleBlockW - 10} y={807} fontSize="9.5" fontWeight="bold" textAnchor="end" fill="#111827">
                    {dStrings.tbMaxPower}: {diSummary.maxPowerKw !== null ? `${diSummary.maxPowerKw.toFixed(2)} kW` : '—'}
                  </text>

                  <text x={titleBlockX + 10} y={831} fontSize="9" fill="#111827">
                    {dStrings.tbHolder}: {titleBlockData.holder || '—'}
                  </text>
                  <text x={titleBlockX + titleBlockW * 0.56 + 10} y={831} fontSize="9" fill="#111827">
                    {dStrings.tbCups}: {titleBlockData.cups || '—'}
                  </text>

                  <text x={titleBlockX + 10} y={858} fontSize="9" fill="#111827">
                    {dStrings.tbAddress}: {(titleBlockData.address || '—').slice(0, 34)}
                  </text>
                  <text x={titleBlockX + titleBlockW * 0.56 + 10} y={858} fontSize="9" fill="#111827">
                    {dStrings.tbRegion}: {selectedRegion || '—'}
                  </text>

                  <text x={titleBlockX + 10} y={885} fontSize="9" fill="#111827">
                    {dStrings.tbInstaller}: {installerName || '—'}
                  </text>
                  <text x={titleBlockX + titleBlockW * 0.56 + 10} y={885} fontSize="9" fill="#111827">
                    {dStrings.tbReg}: {installerReg || '—'}
                  </text>

                  <text x={titleBlockX + 10} y={912} fontSize="9" fill="#111827">
                    {dStrings.tbDate}: {titleBlockData.date || '—'}
                  </text>
                  <text x={titleBlockX + titleBlockW - 10} y={912} fontSize="8.5" fontWeight="bold" textAnchor="end" fill="#4b5563">
                    panelsafe.cv
                  </text>
                </g>
              )}
            </svg>
                  </TransformComponent>
                </>
              )}
            </TransformWrapper>
          </div>
        </div>
      )}
    </div>
  );
}
