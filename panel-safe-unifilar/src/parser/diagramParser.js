/**
 * Parser for the token-efficient unifilar board layout code.
 * 
 * Syntax:
 * - Breaker components: [TYPE:PARAM1:PARAM2...] (e.g. [IGA:40A:2P], [PIA:16A:2.5mm:T20])
 * - Target circuits: Plain text (e.g. C1, C2, "Alumbrado")
 * - Connection arrows: ->
 * 
 * Example text input:
 *   [IGA:40A:2P] -> [SPD]
 *   [RCD:40A:30mA:2P] -> [PIA:16A:2.5mm:T20] -> C2
 */

export function parseUnifilarText(rawText) {
  if (!rawText) return [];
  
  const lines = rawText.split('\n');
  const parsedNodes = [];

  lines.forEach((line, index) => {
    const cleanLine = line.trim();
    // Skip empty lines or comment lines
    if (!cleanLine || cleanLine.startsWith('#') || cleanLine.startsWith('//')) {
      return;
    }

    const segments = cleanLine.split('->').map(s => s.trim());
    const lineNodes = [];

    segments.forEach((seg, segIndex) => {
      const bracketMatch = seg.match(/^\[(.*)\]$/);
      
      if (bracketMatch) {
        const parts = bracketMatch[1].split(':').map(p => p.trim());
        const type = parts[0] || 'UNKNOWN';
        
        let rating = '';
        let poles = '';
        let cable = '';
        let tube = '';
        let curve = '';
        let breakingCapacity = '';
        let sensitivity = '';
        let rcdType = '';
        let selective = false;
        let length = '';
        let power = '';
        let voltage = '';
        let powerKw = '';
        let subtype = '';
        let finalType = type;

        // Parse parameters dynamically using regex checks
        for (let i = 1; i < parts.length; i++) {
          const part = parts[i];
          const upper = part.toUpperCase();

          if (/^([BCD])(\d+)A?$/i.test(part)) {
            const m = part.match(/^([BCD])(\d+)A?$/i);
            curve = m[1].toUpperCase();
            rating = `${m[2]}A`;
          } else if (/^[BCD]$/i.test(part)) {
            curve = upper;
          } else if (/^\d+(?:[.,]\d+)?kA$/i.test(part)) {
            breakingCapacity = part.replace(',', '.');
          } else if (/^\d+(?:[.,]\d+)?kW$/i.test(part)) {
            powerKw = part.replace(',', '.');
          } else if (/^\d+(?:[.,]\d+)?W$/i.test(part)) {
            power = part.replace(',', '.').replace(/W$/i, '');
          } else if (/^\d+V$/i.test(part)) {
            voltage = `${parseInt(part, 10)}`;
          } else if (/^\d+A$/i.test(part)) {
            rating = `${parseInt(part, 10)}A`;
          } else if (/^(?:1P\+N|3P\+N|\d+P)$/i.test(part)) {
            poles = upper;
          } else if (/^\d+mA$/i.test(part)) {
            sensitivity = `${parseInt(part, 10)}mA`;
            rating = rating ? `${rating} / ${sensitivity}` : sensitivity;
          } else if (/^(?:AC|A|F|B)$/i.test(part) && finalType.toUpperCase().startsWith('RCD')) {
            rcdType = upper;
          } else if (upper === 'SI' && finalType.toUpperCase().startsWith('RCD')) {
            finalType = 'RCD_SI';
          } else if (upper === 'S' && finalType.toUpperCase().startsWith('RCD')) {
            selective = true;
          } else if (/^[\d.]+(?:mm²?)$/i.test(part)) {
            cable = part;
          } else if (/^(?:T\d+|\d+mm)$/i.test(part)) {
            tube = part;
          } else if (/^L?(\d+(?:[.,]\d+)?)m$/i.test(part)) {
            const lm = part.match(/^L?(\d+(?:[.,]\d+)?)m$/i);
            length = lm[1].replace(',', '.');
          } else if (/^(?:TIPO\s*[123]|COMBI)$/i.test(part)) {
            subtype = part;
          } else {
            // Default fallback
            if (!rating) rating = part;
          }
        }

        lineNodes.push({
          id: `node-${index}-${segIndex}`,
          lineIndex: index,
          type: finalType,
          rating,
          poles,
          cable,
          tube,
          curve,
          breakingCapacity,
          sensitivity,
          rcdType,
          selective,
          length,
          power,
          voltage,
          powerKw,
          subtype,
          raw: seg
        });
      } else {
        // Plain text target circuit node
        lineNodes.push({
          id: `node-${index}-${segIndex}`,
          lineIndex: index,
          type: 'CIRCUIT',
          name: seg,
          raw: seg
        });
      }
    });

    // Link nodes on the same line to form connections
    for (let i = 0; i < lineNodes.length; i++) {
      const currentNode = lineNodes[i];
      const nextNode = lineNodes[i + 1];
      if (nextNode) {
        currentNode.target = nextNode.type === 'CIRCUIT' ? nextNode.name : nextNode.type;
        currentNode.targetId = nextNode.id;
      }
      parsedNodes.push(currentNode);
    }
  });

  return parsedNodes;
}

/**
 * An RCD protects every circuit written after it, up to the next RCD. That covers
 * both `[RCD] -> [PIA] -> C1` on one line and an RCD on its own line followed by
 * its circuits. Circuits written before the first RCD are drawn under the first one,
 * and listed in that group's `beforeRcd` so the user can be told. With no RCD at all,
 * a 40A / 30mA one is drawn and its group is marked `assumed`.
 */
export function groupCircuitsByRcd(nodes) {
  const groups = [];
  const beforeFirstRcd = [];
  nodes.forEach((node) => {
    const type = node.type.toUpperCase();
    if (type === 'RCD' || type === 'RCD_SI') {
      groups.push({ rcd: node, children: [] });
    } else if (type === 'PIA' || type === 'MCB') {
      (groups.length ? groups[groups.length - 1].children : beforeFirstRcd).push(node);
    }
  });
  if (!groups.length) {
    groups.push({
      rcd: { id: 'default-rcd', type: 'RCD', rating: '40A', poles: '2P', sensitivity: '30mA' },
      children: [],
      assumed: true,
    });
  } else if (beforeFirstRcd.length) {
    groups[0].beforeRcd = beforeFirstRcd;
  }
  groups[0].children.unshift(...beforeFirstRcd);
  return groups;
}
