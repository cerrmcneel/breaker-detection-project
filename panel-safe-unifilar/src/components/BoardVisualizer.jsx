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
  resolveCircuitSpecs,
} from '../utils/diagramI18n';
import {
  calculateDiSummary,
  calculateVoltageDrop,
  evaluatePanelCompliance,
  parseNumericValue,
} from '../utils/rebtCalculator';
import {
  addCircuit,
  deleteCircuit,
  moveCircuit,
  parseFvData,
  remapManualValues,
  splitCircuit,
} from '../utils/shorthandEditor';

const WARNING_KEY_MAP = {
  di_min_section: 'warn_di_min_section',
  di_vdrop: 'warn_di_vdrop',
  di_ampacity: 'warn_di_ampacity',
  circuit_vdrop: 'warn_circuit_vdrop',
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

  const getDraggableProps = (nodeKey) => {
    const offset = nodeOffsets[nodeKey] || { x: 0, y: 0 };
    const isDraggingThis = draggingKey === nodeKey;
    return {
      className: `svg-draggable-label${isDraggingThis ? ' dragging' : ''}`,
      'data-testid': `draggable-${nodeKey}`,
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
      material: mainFeedData.material,
      insulation: 'PVC',
    });
    return [pia.id, { ...merged, vdropPercent: circuitVdrop ? circuitVdrop.percent : null }];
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
      interiorVdropLimit: 3.0,
    },
    rcdGroups,
    circuitResults: pias.map((p) => ({
      label: circuitData[p.id]?.label || p.id,
      vdropPercent: circuitData[p.id]?.vdropPercent ?? null,
    })),
    fvData,
  });

  const handleCellChange = (id, field, value) => {
    setManualValues(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  };

  const handleMainFeedChange = (field, value) => {
    setMainFeedData(prev => ({ ...prev, [field]: value }));
  };

  const getOverridesByIndex = () => pias.map((p) => manualValues[p.id]);

  const applyCircuitMutation = (nextCode, action) => {
    const nextGroups = groupCircuitsByRcd(parseUnifilarText(nextCode)).filter((g) => g.children.length > 0);
    const nextPias = nextGroups.flatMap((g) => g.children);
    const oldIds = pias.map((p) => p.id);
    const newIds = nextPias.map((p) => p.id);
    setManualValues((prev) => remapManualValues(oldIds, newIds, prev, action));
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

  const renderIecIcon = (icon, x, y, testId) => {
    const { tag, attrs, shape } = icon;
    return (
      <g transform={`translate(${x}, ${y})`} data-testid={testId} data-shape={shape}>
        {tag === 'circle' && <circle {...attrs} />}
        {tag === 'rect' && <rect {...attrs} />}
        {tag === 'polygon' && <polygon {...attrs} />}
      </g>
    );
  };

  // 3. LAYOUT MATHEMATICS (keep svgHeight = 930 for 1-page A4 landscape @media print)
  const totalPiasCount = pias.length || 1;
  const colWidth = 160;
  const tableXStart = 150;
  const svgWidth = Math.max(1000, tableXStart + totalPiasCount * colWidth + 50);
  const svgHeight = 930;

  const drawConductorSlashes = (x, y) => (
    <g stroke="#000000" strokeWidth="1.5">
      <line x1={x - 6} y1={y - 3} x2={x + 6} y2={y + 3} />
      <line x1={x - 6} y1={y} x2={x + 6} y2={y + 6} />
    </g>
  );

  const drawGroundSymbol = (x, y) => (
    <g stroke="#000000" strokeWidth="1.5">
      <line x1={x} y1={y} x2={x} y2={y + 12} />
      <line x1={x - 10} y1={y + 12} x2={x + 10} y2={y + 12} />
      <line x1={x - 6} y1={y + 15} x2={x + 6} y2={y + 15} />
      <line x1={x - 2} y1={y + 18} x2={x + 2} y2={y + 18} />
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
  const titleBlockX = Math.max(440, svgWidth - 550);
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
          <div className="diagram-editor-table" style={{ overflowX: 'auto', background: '#100e16', padding: '16px', borderRadius: '8px' }}>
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
                  style={{ ...COMPACT_INPUT_STYLE, width: '150px' }}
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
                  const vdropWarn = data.vdropPercent !== null && data.vdropPercent > 3.0;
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
                          style={{ ...COMPACT_INPUT_STYLE, width: '100%' }}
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
              initialScale={1}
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
              style={{ display: 'block', background: '#ffffff', fontFamily: 'Courier, monospaced', userSelect: 'none' }}
            >
              {/* White background card block */}
              <rect width="100%" height="100%" fill="#ffffff" />

              {/* 5A. MAIN INCOMING HEAD (CGP / kWh / D.I.) */}
              <g stroke="#000000" strokeWidth="2" fill="none">
                <circle cx={400} cy={24} r={4} fill="#000000" />
                <line x1={400} y1={24} x2={400} y2={90} />
              </g>
              {drawConductorSlashes(400, 48)}
              <g {...getDraggableProps('di')}>
                <rect x={412} y={26} width={215} height={50} fill="none" pointerEvents="all" className="svg-draggable-label" />
                <text x={385} y={24} fontSize="10" fontWeight="bold" textAnchor="end" fill="#000000" className="svg-draggable-label">
                  CGP {mainFeedData.cgpFuse || '63A'} · kWh
                </text>
                <text x={415} y={40} fontSize="11" fontWeight="bold" fill="#000000" className="svg-draggable-label">
                  {dStrings.diPrefix} ({conductorSpec}) mm² {mainFeedData.material}
                </text>
                <text x={415} y={55} fontSize="11" fill="#000000" className="svg-draggable-label">
                  {mainFeedData.cableType} · L={mainFeedData.lengthMeters || '15'}m
                </text>
                <text x={415} y={70} fontSize="11" fill="#000000" className="svg-draggable-label">
                  {dStrings.conduitPrefix}{mainFeedData.conduitDiameter}mm ({installationMethod})
                </text>
              </g>

              {/* IGA SWITCH */}
              <g stroke="#000000" strokeWidth="2" fill="none">
                <circle cx={400} cy={90} r={3} fill="#000000" />
                <circle cx={400} cy={130} r={3} />
                <line x1={400} y1={90} x2={385} y2={125} />
                <line x1={394} y1={110} x2={388} y2={116} />
                <line x1={388} y1={110} x2={394} y2={116} />
                <rect x={377} y={105} width={6} height={6} />
                <line x1={383} y1={108} x2={388} y2={108} strokeDasharray="2 2" />
                <line x1={400} y1={130} x2={400} y2={180} />
              </g>
              <g {...getDraggableProps('iga')}>
                <rect x={412} y={92} width={115} height={46} fill="none" pointerEvents="all" className="svg-draggable-label" />
                <text x={415} y={105} fontSize="11" fontWeight="bold" fill="#000000" className="svg-draggable-label">{dStrings.igaLabel}</text>
                <text x={415} y={120} fontSize="11" fill="#000000" className="svg-draggable-label">
                  {iga.rating || '40A'} / {iga.poles || (supplyPhase === 'three' ? '4P' : '2P')}
                </text>
                <text x={415} y={133} fontSize="9.5" fill="#000000" className="svg-draggable-label">
                  {igaCurve} · {igaBreakingKa}
                </text>
              </g>

              {/* SPD (Overvoltage Protector) + Earthing */}
              {spd && (
                <>
                  <g stroke="#000000" strokeWidth="2" fill="none">
                    <line x1={400} y1={155} x2={500} y2={155} />
                    <rect x={500} y={140} width={30} height={30} />
                    <line x1={500} y1={170} x2={530} y2={140} />
                    <line x1={515} y1={170} x2={515} y2={190} />
                  </g>
                  {drawGroundSymbol(515, 190)}
                  <g {...getDraggableProps('spd')}>
                    <rect x={536} y={142} width={185} height={68} fill="none" pointerEvents="all" className="svg-draggable-label" />
                    <text x={540} y={156} fontSize="10" fill="#000000" className="svg-draggable-label">{dStrings.spdLine1}</text>
                    <text x={540} y={168} fontSize="10" fill="#000000" className="svg-draggable-label">
                      {spd.subtype ? `${dStrings.spdLine2} · ${spd.subtype}` : dStrings.spdLine2}
                    </text>
                    <text x={540} y={205} fontSize="9.5" fill="#000000" className="svg-draggable-label">
                      {mainFeedData.earthingSystem}{mainFeedData.earthResistance ? ` ${mainFeedData.earthResistance}Ω` : ''} · PE {mainFeedData.peSpec}
                    </text>
                  </g>
                </>
              )}

              {/* 5A-FV. LEFT-SIDE AUTOCONSUMO SOLAR PV BRANCH (x = 95) */}
              {showFvBranch && (
                <g data-testid="svg-fv-branch">
                  <text x={95} y={24} fontSize="10" fontWeight="bold" textAnchor="middle" fill="#000000">
                    {dStrings.fvBranchTitle}
                  </text>
                  <text x={95} y={38} fontSize="9.5" textAnchor="middle" fill="#000000">
                    {dStrings.fvLabel}{fvData?.powerLabel ? ` · ${fvData.powerLabel}` : ''}
                  </text>
                  <line x1={95} y1={66} x2={95} y2={180} stroke="#000000" strokeWidth="2" />
                  <circle cx={95} cy={180} r={4} fill="#000000" />
                  {renderIecIcon(getIecIcon('triangle', '#000000'), 95, 58, 'svg-fv-icon')}
                  <text x={110} y={62} fontSize="10" fontWeight="bold" fill="#000000">
                    {fvData?.target || 'FV1'} ({dStrings.fvShort})
                  </text>
                  {fvData && (
                    <g data-testid="svg-fv-bidirectional">
                      <rect x={75} y={92} width={40} height={24} fill="#ffffff" stroke="#000000" strokeWidth="1.5" />
                      <text x={95} y={108} fontSize="9" fontWeight="bold" textAnchor="middle" fill="#000000">
                        ⇄ kWh
                      </text>
                      <text x={122} y={103} fontSize="9.5" fontWeight="bold" fill="#000000">
                        {dStrings.fvBidirectional}
                      </text>
                      <text x={122} y={116} fontSize="9" fill="#000000">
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
                      <line x1={rcdX} y1={180} x2={rcdX} y2={220} stroke="#000000" strokeWidth="2" />

                      <g stroke="#000000" strokeWidth="2" fill="none">
                        <circle cx={rcdX} cy={220} r={3} fill="#000000" />
                        <circle cx={rcdX} cy={260} r={3} />
                        <line x1={rcdX} y1={220} x2={rcdX - 15} y2={255} />
                        <ellipse cx={rcdX} cy={240} rx={12} ry={6} />
                        <path d={`M ${rcdX - 12} 240 C ${rcdX - 25} 240, ${rcdX - 25} 220, ${rcdX - 15} 225`} />
                        <rect x={rcdX - 27} y={218} width={6} height={6} />
                        <line x1={rcdX} y1={260} x2={rcdX} y2={290} />
                      </g>
                      <g {...getDraggableProps(`rcd-${groupIdx}`)}>
                        <rect x={rcdX + 12} y={219} width={130} height={34} fill="none" pointerEvents="all" className="svg-draggable-label" />
                        <text x={rcdX + 15} y={232} fontSize="11" fontWeight="bold" fill="#000000" className="svg-draggable-label">{rcdLabel}</text>
                        <text x={rcdX + 15} y={247} fontSize="11" fill="#000000" className="svg-draggable-label">{rcdDetail}</text>
                      </g>

                      <line x1={startX} y1={290} x2={endX} y2={290} stroke="#000000" strokeWidth="4" />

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
                            <line x1={cX} y1={290} x2={cX} y2={320} stroke="#000000" strokeWidth="2" />

                            <g stroke="#000000" strokeWidth="2" fill="none">
                              <circle cx={cX} cy={320} r={3} fill="#000000" />
                              <circle cx={cX} cy={360} r={3} />
                              <line x1={cX} y1={320} x2={cX - 15} y2={355} />
                              <line x1={cX - 11} y1={340} x2={cX - 5} y2={346} />
                              <line x1={cX - 5} y1={340} x2={cX - 11} y2={346} />
                              <rect x={cX - 23} y={335} width={6} height={6} />
                              <line x1={cX - 17} y1={338} x2={cX - 11} y2={338} strokeDasharray="2 2" />
                              <line x1={cX} y1={360} x2={cX} y2={600} />
                            </g>
                            {drawConductorSlashes(cX, 420)}
                            <g {...getDraggableProps(`pia-${pia.id}`)} data-pia-index={globalIdx}>
                              <rect x={cX + 9} y={319} width={92} height={34} fill="none" pointerEvents="all" className="svg-draggable-label" />
                              <text x={cX + 12} y={332} fontSize="11" fontWeight="bold" fill="#000000" className="svg-draggable-label">{dStrings.piaLabel}</text>
                              <text x={cX + 12} y={347} fontSize="11" fill="#000000" className="svg-draggable-label">{piaDisplayRating}</text>
                            </g>

                            <text
                              x={cX - 8}
                              y={540}
                              transform={`rotate(-90, ${cX - 8}, 540)`}
                              fontSize="9.5"
                              fill="#000000"
                            >
                              {`(${polesCount}x${data.section || '?'})+${dStrings.earthConductor}x${data.section || '?'}mm²${mainFeedData.material}`}
                            </text>
                            <text
                              x={cX + 16}
                              y={540}
                              transform={`rotate(-90, ${cX + 16}, 540)`}
                              fontSize="9.5"
                              fill="#000000"
                            >
                              {`${dStrings.conduitPrefix}Ø${data.tube || '?'}mm`}
                            </text>

                            {renderIecIcon(getIecIcon(`${data.label} ${data.usage}`, '#000000'), cX, 570, `iec-load-icon-${globalIdx}`)}

                            <path d={`M ${cX - 4} 592 L ${cX} 600 L ${cX + 4} 592 Z`} fill="#000000" />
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

              {/* 5E. EMBEDDED SYMBOL LEGEND (Bottom-Left, y = 795..920) */}
              {showLegend && (
                <g data-testid="svg-legend">
                  <rect x={10} y={795} width={410} height={125} fill="#ffffff" stroke="#000000" strokeWidth="1.5" />
                  <line x1={10} y1={817} x2={420} y2={817} stroke="#000000" strokeWidth="1" />
                  <text x={20} y={810} fontSize="10" fontWeight="bold" fill="#000000">{dStrings.legendTitle}</text>

                  {/* Col 1 */}
                  <rect x={22} y={828} width={14} height={14} fill="none" stroke="#000000" strokeWidth="1.2" />
                  <line x1={22} y1={842} x2={36} y2={828} stroke="#000000" strokeWidth="1.2" />
                  <text x={44} y={839} fontSize="9" fill="#000000">{dStrings.legendIga}</text>

                  <ellipse cx={29} cy={860} rx={8} ry={4} fill="none" stroke="#000000" strokeWidth="1.2" />
                  <line x1={22} y1={864} x2={36} y2={854} stroke="#000000" strokeWidth="1.2" />
                  <text x={44} y={863} fontSize="9" fill="#000000">{dStrings.legendRcd}</text>

                  <line x1={22} y1={886} x2={36} y2={880} stroke="#000000" strokeWidth="1.2" />
                  <rect x={20} y={881} width={5} height={5} fill="none" stroke="#000000" strokeWidth="1" />
                  <text x={44} y={888} fontSize="9" fill="#000000">{dStrings.legendPia}</text>

                  {/* Col 2 */}
                  <rect x={230} y={828} width={14} height={14} fill="none" stroke="#000000" strokeWidth="1.2" />
                  <line x1={230} y1={842} x2={244} y2={828} stroke="#000000" strokeWidth="1.2" />
                  <text x={252} y={839} fontSize="9" fill="#000000">{dStrings.legendSpd}</text>

                  <line x1={237} y1={852} x2={237} y2={860} stroke="#000000" strokeWidth="1.2" />
                  <line x1={229} y1={860} x2={245} y2={860} stroke="#000000" strokeWidth="1.2" />
                  <line x1={232} y1={863} x2={242} y2={863} stroke="#000000" strokeWidth="1.2" />
                  <text x={252} y={863} fontSize="9" fill="#000000">{dStrings.legendGround}</text>

                  <line x1={229} y1={884} x2={245} y2={884} stroke="#000000" strokeWidth="1.2" />
                  <line x1={233} y1={880} x2={239} y2={888} stroke="#000000" strokeWidth="1.2" />
                  <text x={252} y={888} fontSize="9" fill="#000000">{dStrings.legendLine}</text>

                  <text x={20} y={910} fontSize="8.5" fill="#4b5563">
                    {dStrings.tbGround}: {mainFeedData.earthingSystem} · PE {mainFeedData.peSpec}
                  </text>
                </g>
              )}

              {/* 5F. EMBEDDED CAJETÍN / TITLE BLOCK (Bottom-Right, y = 795..920) */}
              {showTitleBlock && (
                <g data-testid="svg-title-block">
                  <rect x={titleBlockX} y={795} width={titleBlockW} height={125} fill="#ffffff" stroke="#000000" strokeWidth="1.5" />
                  <line x1={titleBlockX} y1={817} x2={titleBlockX + titleBlockW} y2={817} stroke="#000000" strokeWidth="1" />
                  <line x1={titleBlockX} y1={842} x2={titleBlockX + titleBlockW} y2={842} stroke="#000000" strokeWidth="1" />
                  <line x1={titleBlockX} y1={867} x2={titleBlockX + titleBlockW} y2={867} stroke="#000000" strokeWidth="1" />
                  <line x1={titleBlockX} y1={892} x2={titleBlockX + titleBlockW} y2={892} stroke="#000000" strokeWidth="1" />
                  <line x1={titleBlockX + titleBlockW * 0.56} y1={817} x2={titleBlockX + titleBlockW * 0.56} y2={920} stroke="#000000" strokeWidth="1" />

                  <text x={titleBlockX + 10} y={810} fontSize="10.5" fontWeight="bold" fill="#000000">
                    {dStrings.titleBlockTitle} · {supplyPhase === 'three' ? dStrings.tbThreePhase : dStrings.tbSinglePhase} · {mainFeedData.earthingSystem}
                  </text>
                  <text x={titleBlockX + titleBlockW - 10} y={810} fontSize="9.5" fontWeight="bold" textAnchor="end" fill="#000000">
                    {dStrings.tbMaxPower}: {diSummary.maxPowerKw !== null ? `${diSummary.maxPowerKw.toFixed(2)} kW` : '—'}
                  </text>

                  <text x={titleBlockX + 10} y={833} fontSize="9" fill="#000000">
                    {dStrings.tbHolder}: {titleBlockData.holder || '—'}
                  </text>
                  <text x={titleBlockX + titleBlockW * 0.56 + 10} y={833} fontSize="9" fill="#000000">
                    {dStrings.tbCups}: {titleBlockData.cups || '—'}
                  </text>

                  <text x={titleBlockX + 10} y={858} fontSize="9" fill="#000000">
                    {dStrings.tbAddress}: {(titleBlockData.address || '—').slice(0, 34)}
                  </text>
                  <text x={titleBlockX + titleBlockW * 0.56 + 10} y={858} fontSize="9" fill="#000000">
                    {dStrings.tbRegion}: {selectedRegion || '—'}
                  </text>

                  <text x={titleBlockX + 10} y={883} fontSize="9" fill="#000000">
                    {dStrings.tbInstaller}: {installerName || '—'}
                  </text>
                  <text x={titleBlockX + titleBlockW * 0.56 + 10} y={883} fontSize="9" fill="#000000">
                    {dStrings.tbReg}: {installerReg || '—'}
                  </text>

                  <text x={titleBlockX + 10} y={910} fontSize="9" fill="#000000">
                    {dStrings.tbDate}: {titleBlockData.date || '—'}
                  </text>
                  <text x={titleBlockX + titleBlockW - 10} y={910} fontSize="8.5" fontWeight="bold" textAnchor="end" fill="#4b5563">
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
