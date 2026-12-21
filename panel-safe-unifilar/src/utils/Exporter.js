/**
 * Client-side SVG exporter to high-resolution PNG or WebP images.
 */
export function exportSvgToImage(svgElement, filename, format = 'png', scale = 2) {
  if (!svgElement) return;

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgElement);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    // Size the canvas from the SVG's intrinsic viewBox (not getBoundingClientRect),
    // so the export stays full-resolution regardless of any on-screen zoom/pan
    // transform applied by the viewer wrapper.
    const vb = svgElement.viewBox && svgElement.viewBox.baseVal;
    const rect = svgElement.getBoundingClientRect();
    const width = (vb && vb.width) || rect.width || 1200;
    const height = (vb && vb.height) || rect.height || 800;
    
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;

    const ctx = canvas.getContext('2d');
    
    // Set solid white background for professional print/document integration
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw image at scaled size
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Clean up memory
    URL.revokeObjectURL(url);

    // Generate and trigger download link
    const mimeType = format === 'webp' ? 'image/webp' : 'image/png';
    const imageUri = canvas.toDataURL(mimeType, 1.0);
    
    const link = document.createElement('a');
    link.download = `${filename}.${format}`;
    link.href = imageUri;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
  img.src = url;
}

/**
 * Client-side vector SVG file download.
 */
export function exportSvgToFile(svgElement, filename) {
  if (!svgElement) return;

  const serializer = new XMLSerializer();
  let svgString = serializer.serializeToString(svgElement);
  if (!svgString.startsWith('<?xml')) {
    svgString = '<?xml version="1.0" encoding="UTF-8"?>\n' + svgString;
  }

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const link = document.createElement('a');
  link.download = `${filename}.svg`;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds flat MTD circuit schedule rows grouped by RCD for TSV/CSV export.
 */
export function buildMtdScheduleRows(rcdGroups, circuitData, rcdShortLabel = 'ID') {
  const rows = [];
  (rcdGroups || []).forEach((group, groupIdx) => {
    const isSi = group.rcd?.type?.toUpperCase() === 'RCD_SI' || group.rcd?.class === 'RCD_SI';
    const sens = group.rcd?.sensitivity || '30mA';
    const rcdRating = group.rcd?.rating || '40A';
    const baseDetail = rcdRating.includes(sens) ? rcdRating : `${rcdRating} / ${sens}`;
    const rcdTypeTag = [group.rcd?.rcdType, group.rcd?.selective ? 'S' : ''].filter(Boolean).join(' ');
    const rcdGroupName = `${rcdShortLabel} ${groupIdx + 1}${isSi ? ' SI' : ''} — ${baseDetail}${rcdTypeTag ? ` (${rcdTypeTag})` : ''}`;

    (group.children || []).forEach((pia) => {
      const data = circuitData[pia.id] || {};
      const curve = pia.curve || 'C';
      const rating = pia.rating || '16A';
      const poles = pia.poles || '2P';
      const typeLabel = rating.startsWith(curve) ? `${rating} ${poles}` : `${curve}${rating} ${poles}`;

      rows.push({
        rcdGroup: rcdGroupName,
        circuit: data.label || pia.target || pia.id,
        type: typeLabel,
        power: data.power ? `${data.power} W` : '?',
        section: data.section ? `${data.section} mm²` : '?',
        tube: data.tube ? `Ø${data.tube} mm` : '?',
        length: data.length ? `${data.length} m` : '?',
        idn: sens,
        usage: data.usage || '',
      });
    });
  });
  return rows;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatMtdScheduleTsv(rows, headers) {
  const headerLine = headers.join('\t');
  const dataLines = rows.map((r) => [
    r.rcdGroup,
    r.circuit,
    r.type,
    r.power,
    r.section,
    r.tube,
    r.length,
    r.idn,
    r.usage,
  ].map((v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t'));
  return [headerLine, ...dataLines].join('\n');
}

export function formatMtdScheduleCsv(rows, headers) {
  const headerLine = headers.map(escapeCsvCell).join(';');
  const dataLines = rows.map((r) => [
    r.rcdGroup,
    r.circuit,
    r.type,
    r.power,
    r.section,
    r.tube,
    r.length,
    r.idn,
    r.usage,
  ].map(escapeCsvCell).join(';'));
  // UTF-8 BOM + semicolon delimiter for Spanish Excel compatibility
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function downloadMtdScheduleCsv(rows, headers, filename = 'tabla_circuitos_mtd.csv') {
  const csvContent = formatMtdScheduleCsv(rows, headers);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds structured CIE (Certificado de Instalación Eléctrica) legalization summary data.
 */
export function buildCieSummaryData({
  selectedRegion = '',
  metadataValues = {},
  titleBlockData = {},
  supplyPhase = 'single',
  supplyVoltage = 230,
  conductorSpec = '2x10',
  mainFeedData = {},
  installationMethod = 'B1',
  iga = {},
  igaCurve = 'C',
  igaBreakingKa = '6kA',
  spd = null,
  rcdGroups = [],
  pias = [],
  circuitData = {},
  diSummary = {},
  complianceWarnings = [],
  fvData = null,
  showFvBranch = false,
  rcdShortLabel = 'ID',
}) {
  const installerName =
    metadataValues.installer_company
    || metadataValues.company_name
    || metadataValues.installer_name
    || '';
  const installerReg =
    metadataValues.reg_number
    || metadataValues.cert_number
    || metadataValues.installer_id
    || metadataValues.puds_code
    || metadataValues.installer_license
    || metadataValues.exp_number
    || '';

  const totalInstalledWatts = (pias || []).reduce((sum, pia) => {
    const raw = circuitData[pia.id]?.power;
    const num = Number.parseFloat(String(raw ?? '').replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? sum + num : sum;
  }, 0);

  const rcdLines = (rcdGroups || []).map((group, idx) => {
    const isSi = group.rcd?.type?.toUpperCase() === 'RCD_SI' || group.rcd?.class === 'RCD_SI';
    const sens = group.rcd?.sensitivity || '30mA';
    const rating = group.rcd?.rating || '40A';
    const baseDetail = rating.includes(sens) ? rating : `${rating} / ${sens}`;
    const tags = [group.rcd?.rcdType, group.rcd?.selective ? 'S' : ''].filter(Boolean).join(' ');
    const count = (group.children || []).length;
    return `${rcdShortLabel} ${idx + 1}${isSi ? ' SI' : ''}: ${baseDetail}${tags ? ` (${tags})` : ''} [${count}]`;
  });

  const maxPowerKw = diSummary.maxPowerKw != null ? `${diSummary.maxPowerKw.toFixed(2)} kW` : '—';
  const diVdrop = diSummary.vdropPercent != null
    ? `${diSummary.vdropPercent.toFixed(2)}% / ${diSummary.vdropLimit.toFixed(1)}%`
    : '—';
  const diIz = diSummary.ampacityCorrectedAmps != null
    ? `${diSummary.ampacityCorrectedAmps.toFixed(1)} A`
    : '—';

  const igaPoles = iga.poles || (supplyPhase === 'three' ? '4P' : '2P');
  const igaSpec = `${iga.rating || '40A'} / ${igaPoles} · ${igaCurve} · ${igaBreakingKa}`;
  const diSpec = `${conductorSpec} mm² ${mainFeedData.material || 'Cu'} · ${mainFeedData.cableType || 'RZ1-K (AS)'} · Ø${mainFeedData.conduitDiameter || '32'} mm · L=${mainFeedData.lengthMeters || '15'} m (${installationMethod})`;
  const earthSpec = `${mainFeedData.earthingSystem || 'TT'}${mainFeedData.earthResistance ? ` · R=${mainFeedData.earthResistance} Ω` : ''} · PE ${mainFeedData.peSpec || '16mm² Cu / 3m'}`;
  const spdSpec = spd ? (spd.subtype || 'Tipo 2 / Combinado') : null;
  const fvSpec = showFvBranch
    ? `${fvData?.target || 'FV1'}${fvData?.powerLabel ? ` · ${fvData.powerLabel}` : ''} (RD 244/2019)`
    : null;

  return {
    holder: titleBlockData.holder || '',
    address: titleBlockData.address || '',
    cups: titleBlockData.cups || '',
    region: selectedRegion || '',
    date: titleBlockData.date || '',
    installerName,
    installerReg,
    icc: metadataValues.icc || '',
    supplyPhase,
    supplyVoltage,
    maxPowerKw,
    diSpec,
    diVdrop,
    diIz,
    cgpFuse: mainFeedData.cgpFuse || '63A',
    igaSpec,
    spdSpec,
    rcdCount: rcdLines.length,
    rcdSummary: rcdLines.join(' | '),
    earthSpec,
    circuitCount: (pias || []).length,
    totalInstalledWatts,
    fvSpec,
    warningsCount: (complianceWarnings || []).length,
  };
}

/**
 * Formats CIE legalization summary into clean plain text ready to paste into Industria / CIE forms.
 */
export function formatCieSummaryText(summary, labels = {}) {
  const L = {
    title: labels.title || 'FICHA RESUMEN CIE (REBT)',
    holder: labels.holder || 'Titular',
    address: labels.address || 'Emplazamiento',
    cups: labels.cups || 'CUPS',
    region: labels.region || 'Comunidad Autónoma',
    date: labels.date || 'Fecha',
    installer: labels.installer || 'Empresa Instaladora',
    reg: labels.reg || 'Nº Registro',
    supply: labels.supply || 'Suministro',
    supplyValue: labels.supplyValue || (summary.supplyPhase === 'three' ? 'Trifásico 400 V' : 'Monofásico 230 V'),
    maxPower: labels.maxPower || 'Potencia Máx. Admisible',
    di: labels.di || 'Derivación Individual (D.I.)',
    diVdrop: labels.diVdrop || 'Caída de Tensión D.I.',
    diIz: labels.diIz || 'Intensidad Admisible Iz',
    cgp: labels.cgp || 'Fusible CGP',
    iga: labels.iga || 'IGA',
    icc: labels.icc || 'Icc Presunta',
    spd: labels.spd || 'Sobretensiones (SPD)',
    spdNone: labels.spdNone || 'No instalado',
    rcds: labels.rcds || 'Diferenciales (RCD)',
    earthing: labels.earthing || 'Puesta a Tierra',
    circuits: labels.circuits || 'Circuitos',
    installedPower: labels.installedPower || 'Potencia Instalada (suma)',
    fv: labels.fv || 'Autoconsumo FV',
    fvNone: labels.fvNone || 'No',
    compliance: labels.compliance || 'Comprobación REBT',
    complianceValue: labels.complianceValue || (summary.warningsCount === 0 ? 'OK (0 avisos)' : `${summary.warningsCount} avisos`),
  };

  const lines = [
    `=== ${L.title} ===`,
    `${L.holder}: ${summary.holder || '—'}`,
    `${L.address}: ${summary.address || '—'}`,
    `${L.cups}: ${summary.cups || '—'}`,
    `${L.region}: ${summary.region || '—'}`,
    `${L.date}: ${summary.date || '—'}`,
    `${L.installer}: ${summary.installerName || '—'}`,
    `${L.reg}: ${summary.installerReg || '—'}`,
    '',
    `${L.supply}: ${L.supplyValue}`,
    `${L.maxPower}: ${summary.maxPowerKw}`,
    `${L.di}: ${summary.diSpec}`,
    `${L.diVdrop}: ${summary.diVdrop}`,
    `${L.diIz}: ${summary.diIz}`,
    `${L.cgp}: ${summary.cgpFuse}`,
    '',
    `${L.iga}: ${summary.igaSpec}`,
    `${L.icc}: ${summary.icc || '—'}`,
    `${L.spd}: ${summary.spdSpec || L.spdNone}`,
    `${L.rcds}: ${summary.rcdSummary || '—'}`,
    `${L.earthing}: ${summary.earthSpec}`,
    '',
    `${L.circuits}: ${summary.circuitCount}`,
    `${L.installedPower}: ${summary.totalInstalledWatts > 0 ? `${summary.totalInstalledWatts} W (${(summary.totalInstalledWatts / 1000).toFixed(2)} kW)` : '—'}`,
    `${L.fv}: ${summary.fvSpec || L.fvNone}`,
    `${L.compliance}: ${L.complianceValue}`,
  ];
  return lines.join('\n');
}
