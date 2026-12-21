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
