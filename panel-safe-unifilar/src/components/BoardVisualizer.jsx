import React, { useState, useRef } from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { exportSvgToImage } from '../utils/Exporter';
import rebtDefaults from '../config/rebt_defaults.json';
import { useLanguage } from '../i18n.jsx';
import { groupCircuitsByRcd } from '../parser/diagramParser';
import {
  DEFAULT_DIAGRAM_LANG,
  DIAGRAM_LANGS,
  DIAGRAM_STRINGS,
  is16A,
  resolveCircuitSpecs,
} from '../utils/diagramI18n';

// NOTE: the SVG diagram ("esquema unifilar") defaults to Spanish ('es') for
// REBT / Industria compliance regardless of the surrounding UI language,
// while allowing the user to switch the diagram output between ES, EN, and FR.
export default function BoardVisualizer({ parsedNodes }) {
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
  // Circuits grouped under their differentials. Columns, table rows and names all
  // follow this order, so each sub-busbar spans exactly its own circuits.
  const groups = groupCircuitsByRcd(parsedNodes);
  const rcdGroups = groups.filter(g => g.children.length > 0);
  const emptyRcdCount = groups.length - rcdGroups.length;
  const pias = rcdGroups.flatMap(g => g.children);

  // 2. EDITABLE CIRCUIT CHARACTERISTICS (THE BOTTOM TABLE DATA)
  // Only what a person typed into the table is state, keyed by node id.
  const [manualValues, setManualValues] = useState({});

  // Main incoming feed (Derivación Individual) spec -- was hardcoded text in
  // the SVG with no way to edit it. Defaults match the previous hardcoded
  // values so existing diagrams don't visually change until edited.
  const [mainFeedData, setMainFeedData] = useState({
    conductorSpec: null,
    cableType: 'RZ1-K (AS)',
    conduitDiameter: '32',
  });
  // Until someone types a value, single-phase (2P) has 2 conductors, three-phase 4.
  const conductorSpec = mainFeedData.conductorSpec ?? (/^[34]P$/.test(iga.poles || '') ? '4x10' : '2x10');

  // Everything else is worked out from the shorthand and the diagram language on
  // each render, so the table and the drawing can never lag behind either one.
  // HITL flag: a row is a system-generated suggestion until someone edits it.
  const circuits16A = pias.filter(is16A);
  const circuitData = Object.fromEntries(pias.map((pia, idx) => [
    pia.id,
    {
      ...resolveCircuitSpecs(pia, idx, diagramLang, rebtDefaults, circuits16A.indexOf(pia)),
      ...manualValues[pia.id],
      autoSuggested: !manualValues[pia.id],
    },
  ]));

  const handleCellChange = (id, field, value) => {
    setManualValues(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  };

  const handleMainFeedChange = (field, value) => {
    setMainFeedData(prev => ({ ...prev, [field]: value }));
  };

  // 3. LAYOUT MATHEMATICS
  const totalPiasCount = pias.length || 1;
  const colWidth = 160;
  const tableXStart = 150;
  const svgWidth = Math.max(1000, tableXStart + totalPiasCount * colWidth + 50);
  const svgHeight = 930;

  // Render SVG Symbol functions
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
    if (svgRef.current) {
      exportSvgToImage(svgRef.current, dStrings.exportFilename, format, 2);
    }
  };

  const triggerPrint = () => {
    window.print();
  };

  return (
    <div className="visualizer-container">
      <div className="visualizer-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '12px', flexWrap: 'wrap' }}>
        <h3 className="visualizer-title" style={{ margin: 0 }}>{t('visualizer_title')}</h3>

        <div className="diagram-actions-row" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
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

          {/* 4. INTERACTIVE SIDEBAR CONTROLS TO MANUALLY EDIT ATTRIBUTES */}
          <div className="diagram-editor-table" style={{ overflowX: 'auto', background: '#100e16', padding: '16px', borderRadius: '8px' }}>
            <span className="macro-label" style={{ marginBottom: '12px' }}>{t('main_feed_title')}</span>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px' }}>
              <label htmlFor="main-feed-conductors" style={{ display: 'flex', flexDirection: 'column', fontSize: '0.75rem', color: '#9ca3af', gap: '4px' }}>
                {t('main_feed_conductor')}
                <input
                  id="main-feed-conductors"
                  type="text"
                  value={conductorSpec}
                  onChange={(e) => handleMainFeedChange('conductorSpec', e.target.value)}
                  style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '90px' }}
                />
              </label>
              <label htmlFor="main-feed-cable" style={{ display: 'flex', flexDirection: 'column', fontSize: '0.75rem', color: '#9ca3af', gap: '4px' }}>
                {t('main_feed_cable')}
                <input
                  id="main-feed-cable"
                  type="text"
                  value={mainFeedData.cableType}
                  onChange={(e) => handleMainFeedChange('cableType', e.target.value)}
                  style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '110px' }}
                />
              </label>
              <label htmlFor="main-feed-conduit" style={{ display: 'flex', flexDirection: 'column', fontSize: '0.75rem', color: '#9ca3af', gap: '4px' }}>
                {t('main_feed_conduit')}
                <input
                  id="main-feed-conduit"
                  type="text"
                  value={mainFeedData.conduitDiameter}
                  onChange={(e) => handleMainFeedChange('conduitDiameter', e.target.value)}
                  style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '70px' }}
                />
              </label>
            </div>
          </div>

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
                </tr>
              </thead>
              <tbody>
                {pias.map((pia) => {
                  const data = circuitData[pia.id] || { label: '', usage: '', power: '', voltage: '230', section: '1.5', tube: '16' };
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
                          style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '100%' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input 
                          type="number" 
                          value={data.power} 
                          onChange={(e) => handleCellChange(pia.id, 'power', e.target.value)}
                          style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '90px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input 
                          type="text" 
                          value={data.voltage} 
                          onChange={(e) => handleCellChange(pia.id, 'voltage', e.target.value)}
                          style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '60px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input 
                          type="text" 
                          value={data.section} 
                          onChange={(e) => handleCellChange(pia.id, 'section', e.target.value)}
                          style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '70px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input 
                          type="text" 
                          value={data.tube} 
                          onChange={(e) => handleCellChange(pia.id, 'tube', e.target.value)}
                          style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '70px' }}
                        />
                      </td>
                      <td style={{ padding: '6px' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${t('col_length')} ${data.label}`}
                          value={data.length}
                          onChange={(e) => handleCellChange(pia.id, 'length', e.target.value)}
                          style={{ background: '#191722', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '4px 8px', borderRadius: '4px', width: '70px' }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 5. Crisp, High-Contrast SVG Drawing (Black/White for submission) */}
          <div style={{ background: '#ffffff', padding: '16px', borderRadius: '8px', boxShadow: 'inset 0 0 10px rgba(0,0,0,0.1)' }}>
            {/* react-zoom-pan-pinch multiplies `step` by the wheel event's raw deltaY
                (smooth mode, on by default) -- a single mouse-wheel notch reports
                deltaY around 100 in Chrome/Windows, so step=0.002 yields roughly a
                0.2 scale-unit change per notch instead of jumping several full
                scale units (verified live: step=0.03 jumped from scale 1 to 4 in
                one notch). */}
            <TransformWrapper minScale={0.25} maxScale={8} initialScale={1} centerOnInit wheel={{ step: 0.002 }} doubleClick={{ mode: 'reset' }}>
              {({ zoomIn, zoomOut, resetTransform }) => (
                <>
                  <div className="diagram-zoom-controls" style={{ display: 'flex', gap: '8px', marginBottom: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button className="macro-btn" onClick={() => zoomIn()}>＋ {t('zoom_in')}</button>
                    <button className="macro-btn" onClick={() => zoomOut()}>－ {t('zoom_out')}</button>
                    <button className="macro-btn" onClick={() => resetTransform()}>⟲ {t('zoom_reset')}</button>
                    <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>{t('zoom_hint')}</span>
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

              {/* 5A. MAIN INCOMING HEAD (LGA / DI) */}
              <g stroke="#000000" strokeWidth="2" fill="none">
                {/* Feeder circle origin */}
                <circle cx={400} cy={30} r={4} fill="#000000" />
                <line x1={400} y1={30} x2={400} y2={90} />
              </g>
              {drawConductorSlashes(400, 50)}
              <text x={415} y={45} fontSize="11" fontWeight="bold" fill="#000000">{dStrings.diPrefix} ({conductorSpec}) mm² Cu</text>
              <text x={415} y={60} fontSize="11" fill="#000000">{mainFeedData.cableType}</text>
              <text x={415} y={75} fontSize="11" fill="#000000">{dStrings.conduitPrefix}{mainFeedData.conduitDiameter}mm</text>

              {/* IGA SWITCH */}
              <g stroke="#000000" strokeWidth="2" fill="none">
                {/* Arm and terminals */}
                <circle cx={400} cy={90} r={3} fill="#000000" />
                <circle cx={400} cy={130} r={3} />
                <line x1={400} y1={90} x2={385} y2={125} />
                
                {/* Thermal-magnetic cross/release flags */}
                <line x1={394} y1={110} x2={388} y2={116} />
                <line x1={388} y1={110} x2={394} y2={116} />
                <rect x={377} y={105} width={6} height={6} />
                <line x1={383} y1={108} x2={388} y2={108} strokeDasharray="2 2" />
                
                <line x1={400} y1={130} x2={400} y2={180} />
              </g>
              <text x={415} y={105} fontSize="11" fontWeight="bold" fill="#000000">{dStrings.igaLabel}</text>
              <text x={415} y={120} fontSize="11" fill="#000000">{iga.rating || '40A'} / {iga.poles || '2P'}</text>

              {/* SPD (Overvoltage Protector) */}
              {spd && (
                <>
                  <g stroke="#000000" strokeWidth="2" fill="none">
                    <line x1={400} y1={155} x2={500} y2={155} />
                    <rect x={500} y={140} width={30} height={30} />
                    <line x1={500} y1={170} x2={530} y2={140} />
                    <line x1={515} y1={170} x2={515} y2={190} />
                  </g>
                  {drawGroundSymbol(515, 190)}
                  <text x={540} y={158} fontSize="10" fill="#000000">{dStrings.spdLine1}</text>
                  <text x={540} y={170} fontSize="10" fill="#000000">{dStrings.spdLine2}</text>
                </>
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

                  // Move running offset
                  piaIdx += groupPiaCount;

                  const isSi = group.rcd.type?.toUpperCase() === 'RCD_SI' || group.rcd.class === 'RCD_SI';
                  const rcdLabel = rcdGroups.length > 1
                    ? `${dStrings.rcdShort} ${groupIdx + 1}${isSi ? ' SI' : ''}`
                    : (isSi ? dStrings.rcdSiLabel : dStrings.rcdLabel);
                  const sens = group.rcd.sensitivity || '30mA';
                  const rating = group.rcd.rating || '40A';
                  const rcdDetail = rating.includes(sens) ? rating : `${rating} / ${sens}`;

                  return (
                    <g key={groupIdx}>
                      {/* Drop from main busbar */}
                      <line x1={rcdX} y1={180} x2={rcdX} y2={220} stroke="#000000" strokeWidth="2" />

                      {/* RCD Switch Symbol */}
                      <g stroke="#000000" strokeWidth="2" fill="none">
                        <circle cx={rcdX} cy={220} r={3} fill="#000000" />
                        <circle cx={rcdX} cy={260} r={3} />
                        <line x1={rcdX} y1={220} x2={rcdX - 15} y2={255} />
                        
                        {/* Summation current transformer loop (standard RCD mark) */}
                        <ellipse cx={rcdX} cy={240} rx={12} ry={6} />
                        <path d={`M ${rcdX - 12} 240 C ${rcdX - 25} 240, ${rcdX - 25} 220, ${rcdX - 15} 225`} />
                        <rect x={rcdX - 27} y={218} width={6} height={6} />
                        
                        <line x1={rcdX} y1={260} x2={rcdX} y2={290} />
                      </g>
                      <text x={rcdX + 15} y={232} fontSize="11" fontWeight="bold" fill="#000000">{rcdLabel}</text>
                      <text x={rcdX + 15} y={247} fontSize="11" fill="#000000">{rcdDetail}</text>

                      {/* Sub-busbar */}
                      <line x1={startX} y1={290} x2={endX} y2={290} stroke="#000000" strokeWidth="4" />

                      {/* Render individual branch circuits under sub-busbar */}
                      {group.children.map((pia, localIdx) => {
                        const globalIdx = pias.indexOf(pia);
                        const cX = tableXStart + globalIdx * colWidth;
                        const data = circuitData[pia.id] || { label: '', usage: '', power: '', section: '1.5', tube: '16' };

                        return (
                          <g key={pia.id}>
                            {/* Line from sub-busbar */}
                            <line x1={cX} y1={290} x2={cX} y2={320} stroke="#000000" strokeWidth="2" />

                            {/* PIA Switch Symbol */}
                            <g stroke="#000000" strokeWidth="2" fill="none">
                              <circle cx={cX} cy={320} r={3} fill="#000000" />
                              <circle cx={cX} cy={360} r={3} />
                              <line x1={cX} y1={320} x2={cX - 15} y2={355} />
                              
                              {/* Thermal release box & cross flags */}
                              <line x1={cX - 11} y1={340} x2={cX - 5} y2={346} />
                              <line x1={cX - 5} y1={340} x2={cX - 11} y2={346} />
                              <rect x={cX - 23} y={335} width={6} height={6} />
                              <line x1={cX - 17} y1={338} x2={cX - 11} y2={338} strokeDasharray="2 2" />

                              <line x1={cX} y1={360} x2={cX} y2={600} />
                            </g>
                            {drawConductorSlashes(cX, 420)}
                            <text x={cX + 12} y={332} fontSize="11" fontWeight="bold" fill="#000000">{dStrings.piaLabel}</text>
                            <text x={cX + 12} y={347} fontSize="11" fill="#000000">{pia.rating || '16A'}</text>

                            {/* Conductor properties vertical text */}
                            <text 
                              x={cX - 8} 
                              y={540} 
                              transform={`rotate(-90, ${cX - 8}, 540)`} 
                              fontSize="9.5" 
                              fill="#000000"
                            >
                              {`(2x${data.section || '?'})+${dStrings.earthConductor}x${data.section || '?'}mm²Cu`}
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

                            {/* Arrow at feeder termination */}
                            <path d={`M ${cX - 4} 592 L ${cX} 600 L ${cX + 4} 592 Z`} fill="#000000" />
                          </g>
                        );
                      })}
                    </g>
                  );
                });
              })()}

              {/* 5D. CHARACTERISTICS DATA TABLE (CAJETÍN) */}
              {(() => {
                const tableY = 600;
                const rowH = 30;
                const labelW = 150;
                const rowTitles = dStrings.rowTitles;

                return (
                  <g stroke="#000000" strokeWidth="1.5">
                    {/* Horizontal lines */}
                    {rowTitles.map((_, rIdx) => (
                      <line 
                        key={rIdx} 
                        x1={10} 
                        y1={tableY + rIdx * rowH} 
                        x2={svgWidth - 10} 
                        y2={tableY + rIdx * rowH} 
                      />
                    ))}
                    {/* Bottom boundary line */}
                    <line 
                      x1={10} 
                      y1={tableY + rowTitles.length * rowH} 
                      x2={svgWidth - 10} 
                      y2={tableY + rowTitles.length * rowH} 
                    />

                    {/* Vertical grid lines */}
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
                    {/* Right boundary line */}
                    <line 
                      x1={svgWidth - 10} 
                      y1={tableY} 
                      x2={svgWidth - 10} 
                      y2={tableY + rowTitles.length * rowH} 
                    />

                    {/* Table row headers */}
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

                    {/* Table dynamic cell values */}
                    {pias.map((pia, pIdx) => {
                      const data = circuitData[pia.id] || { label: '', usage: '', power: '', voltage: '230', section: '1.5', tube: '16' };
                      const colX = labelW + pIdx * colWidth + colWidth / 2;

                      return (
                        <g key={pia.id} stroke="none" fill="#000000" fontSize="10" textAnchor="middle">
                          {/* Row 1: Usage label (truncated if long) */}
                          <text x={colX} y={tableY + 0 * rowH + 20}>
                            {data.usage.length > 24 ? data.usage.substring(0, 22) + '..' : data.usage}
                          </text>
                          {/* Row 2: Power */}
                          <text x={colX} y={tableY + 1 * rowH + 20}>{data.power || '?'} W</text>
                          {/* Row 3: Voltage */}
                          <text x={colX} y={tableY + 2 * rowH + 20}>{data.voltage} V</text>
                          {/* Row 4: Section */}
                          <text x={colX} y={tableY + 3 * rowH + 20}>{data.section || '?'} mm²</text>
                          {/* Row 5: Tube */}
                          <text x={colX} y={tableY + 4 * rowH + 20}>Ø{data.tube || '?'} mm</text>
                          {/* Row 6: Length */}
                          <text x={colX} y={tableY + 5 * rowH + 20}>{data.length || '?'} m</text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()}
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

