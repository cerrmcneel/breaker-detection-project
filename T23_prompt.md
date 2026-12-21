# T23 Unifilar Phase 2 (P2) Implementation Brief

## Objective
Implement 4 features in panel-safe-unifilar/:
1. Full project state auto-save to localStorage (panelsafe_unifilar_project_v1) + recovery toast + Reset button + JSON Export/Import
2. Draggable SVG label/offsets for D.I., IGA, SPD, RCD, PIA groups with Restablecer posiciones button
3. Contextual REBT regulatory tooltips (?) next to key inputs (supply/c.d.t., IGA curve/Icu, SPD, RCD, Autoconsumo)
4. Ficha Resumen CIE collapsible drawer in BoardVisualizer + IGA+SPD Combi helper in analysis.html

## Current Branch
hermes/unifilar-p2-persistence-polish (from hermes/unifilar-p1-workflows)

## Hard Rules (from PLAN.md):
1. No deployments of any kind
2. Preserve localStorage.getItem('panelsafe_unifilar_code') handoff from analysis.html
3. Keep table tbody tr having exact 6 <input> elements per row
4. Keep @media print printing 1 A4 landscape page
5. Keep all UI strings trilingual (es, en, fr) in src/i18n.jsx
6. Commit built panel-safe-unifilar/dist/ after npm run build

## Key Files to Modify
- panel-safe-unifilar/src/App.jsx
- panel-safe-unifilar/src/components/BoardVisualizer.jsx
- panel-safe-unifilar/src/i18n.jsx
- app/frontend/analysis.html
- panel-safe-unifilar/src/utils/ (may need new persistence utility)

## Technical Details

### Feature 1: Persistence
- localStorage key: panelsafe_unifilar_project_v1
- Store: textCode, selectedRegion, metadataValues, titleBlockData, mainFeedData, manualValues, nodeOffsets, savedAt
- Recovery toast: "Proyecto recuperado del navegador" with dismiss
- JSON Export button + hidden file input for Importar JSON
- Reset/Limpiar button

### Feature 2: Draggable SVG
- onPointerDown/onPointerMove/onPointerUp with e.stopPropagation()
- nodeOffsets state stored in localStorage
- Restablecer posiciones button (hidden in @media print)
- Draggable groups: D.I., IGA, SPD, each RCD label, each PIA label

### Feature 3: REBT Tooltips
- Accessible ? button next to inputs with title/aria-label
- References: ITC-BT-15/19 (supply/c.d.t.), ITC-BT-17/UNE-EN 60898 (IGA curve/Icu), ITC-BT-23 (SPD), ITC-BT-24/25 (RCD), RD 244/2019/ITC-BT-40 (Autoconsumo)

### Feature 4: Ficha Resumen CIE + Combi Helper
- Collapsible drawer (.no-print) in BoardVisualizer with all legalization fields
- Copiar Ficha CIE button
- analysis.html: "Marcar como IGA + SPD Combi" helper when OVERSURGE next to MCB with no MAINBREAKER

## Testing
- Run node --test panel-safe-unifilar/src/utils/*.test.mjs panel-safe-unifilar/src/parser/*.test.mjs
- Run npm run lint and npm run build
- Stage dist/ with git add -u panel-safe-unifilar/dist && git add -f panel-safe-unifilar/dist
- Run ruff check . and pytest src/tests/ --ignore=src/tests/test_training.py -q

Implement all 4 features. Write tests. Build and stage dist/.
