import React, { useEffect, useMemo, useRef, useState } from 'react';
import RegionSelector from './components/RegionSelector';
import Editor from './components/Editor';
import BoardVisualizer from './components/BoardVisualizer';
import { parseUnifilarText } from './parser/diagramParser';
import { useLanguage } from './i18n.jsx';
import {
  clearProjectStorage,
  createDefaultProject,
  discardSavedProject,
  exportProjectToJsonFile,
  loadProjectFromStorage,
  saveProjectToStorage,
  validateAndNormalizeProject,
} from './utils/projectPersistence';
import { remapLineKeys } from './utils/shorthandEditor';
import './App.css';

function getPartnerParam() {
  try {
    return new URLSearchParams(window.location.search).get('partner');
  } catch {
    return null;
  }
}

function App() {
  const { lang, setLang, t } = useLanguage();
  const partner = useMemo(() => getPartnerParam(), []);

  // Load initial project state once from localStorage (preserving analysis.html handoff)
  const initialLoad = useMemo(
    () => loadProjectFromStorage(window.localStorage, partner),
    [partner],
  );

  // 1. STATE MANAGEMENT (full project state auto-saved to panelsafe_unifilar_project_v1)
  const [textCode, setTextCode] = useState(initialLoad.project.textCode);
  const [selectedRegion, setSelectedRegion] = useState(initialLoad.project.selectedRegion);
  const [metadataValues, setMetadataValues] = useState(initialLoad.project.metadataValues);
  const [titleBlockData, setTitleBlockData] = useState(initialLoad.project.titleBlockData);
  const [mainFeedData, setMainFeedData] = useState(initialLoad.project.mainFeedData);
  const [manualValues, setManualValues] = useState(initialLoad.project.manualValues);
  const [nodeOffsets, setNodeOffsets] = useState(initialLoad.project.nodeOffsets);

  const [pendingRestore, setPendingRestore] = useState(() => (
    initialLoad.hasPendingRestore
      ? {
          project: initialLoad.pendingProject,
          handoffCode: initialLoad.handoffCode,
          handoffTs: initialLoad.handoffTs,
          isFreshHandoff: initialLoad.isFreshHandoff,
        }
      : null
  ));

  // While the restore question is open nothing is auto-saved, so the saved draft survives
  // until the user answers it. This tracks work done in the meantime.
  const opened = initialLoad.project;
  const hasUnsavedEdits = Boolean(pendingRestore) && (
    textCode !== opened.textCode
    || selectedRegion !== opened.selectedRegion
    || metadataValues !== opened.metadataValues
    || titleBlockData !== opened.titleBlockData
    || mainFeedData !== opened.mainFeedData
    || manualValues !== opened.manualValues
    || nodeOffsets !== opened.nodeOffsets
  );

  useEffect(() => {
    if (!hasUnsavedEdits) return undefined;
    const warnBeforeLeaving = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [hasUnsavedEdits]);
  const [importFeedback, setImportFeedback] = useState(null);

  const handoffMetaRef = useRef({
    handoffCode: initialLoad.handoffCode,
    handoffTs: initialLoad.handoffTs,
  });
  const hasMountedRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const importInputRef = useRef(null);

  // Auto-save full project state on any change after initial mount (pause while restore prompt is pending)
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    if (pendingRestore) {
      return;
    }
    saveProjectToStorage(
      window.localStorage,
      {
        textCode,
        selectedRegion,
        metadataValues,
        titleBlockData,
        mainFeedData,
        manualValues,
        nodeOffsets,
      },
      handoffMetaRef.current,
    );
  }, [
    pendingRestore,
    textCode,
    selectedRegion,
    metadataValues,
    titleBlockData,
    mainFeedData,
    manualValues,
    nodeOffsets,
  ]);

  // 2. DATA FLOW & COMPUTED STATE (REAL-TIME PARSING)
  const parsedNodes = useMemo(() => {
    return parseUnifilarText(textCode);
  }, [textCode]);

  // 3. EVENT HANDLERS
  const handleTextChange = (newValue) => {
    setManualValues((prev) => remapLineKeys(prev, textCode, newValue));
    setNodeOffsets((prev) => remapLineKeys(prev, textCode, newValue));
    setTextCode(newValue);
  };

  const handleApplyTemplate = (template) => {
    setTextCode(template.code);
    setManualValues({});
    setNodeOffsets({});
    setMainFeedData((prev) => ({ ...prev, installationUse: template.installationUse || 'vivienda' }));
  };

  const handleRegionChange = (newRegion) => {
    setSelectedRegion(newRegion);
  };

  const handleMetadataChange = (key, value) => {
    setMetadataValues((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleTitleBlockChange = (key, value) => {
    setTitleBlockData((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleMainFeedDataChange = (updater) => {
    setMainFeedData(updater);
  };

  const handleManualValuesChange = (updater) => {
    setManualValues(updater);
  };

  const handleNodeOffsetsChange = (updater) => {
    setNodeOffsets(updater);
  };

  const handleResetNodeOffsets = () => {
    setNodeOffsets({});
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    if (hasUnsavedEdits && !window.confirm(t('restore_replaces_edits'))) return;
    const { project, handoffCode, handoffTs } = pendingRestore;
    handoffMetaRef.current = { handoffCode, handoffTs };
    setTextCode(project.textCode);
    setSelectedRegion(project.selectedRegion);
    setMetadataValues(project.metadataValues);
    setTitleBlockData(project.titleBlockData);
    setMainFeedData(project.mainFeedData);
    setManualValues(project.manualValues);
    setNodeOffsets(project.nodeOffsets);
    setPendingRestore(null);
  };

  const handleDiscardRestore = () => {
    skipNextSaveRef.current = !hasUnsavedEdits;
    discardSavedProject(window.localStorage);
    setPendingRestore(null);
  };

  const handleExportJson = () => {
    exportProjectToJsonFile({
      textCode,
      selectedRegion,
      metadataValues,
      titleBlockData,
      mainFeedData,
      manualValues,
      nodeOffsets,
    });
  };

  const handleImportJsonClick = () => {
    if (importInputRef.current) {
      importInputRef.current.value = '';
      importInputRef.current.click();
    }
  };

  const handleImportJsonFile = (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const validated = validateAndNormalizeProject(parsed, partner);
        if (!validated.ok) {
          setImportFeedback({ type: 'error', text: t('import_json_error') });
          return;
        }
        const { project } = validated;
        setTextCode(project.textCode);
        setSelectedRegion(project.selectedRegion);
        setMetadataValues(project.metadataValues);
        setTitleBlockData(project.titleBlockData);
        setMainFeedData(project.mainFeedData);
        setManualValues(project.manualValues);
        setNodeOffsets(project.nodeOffsets);
        setImportFeedback({ type: 'ok', text: t('import_json_success') });
      } catch {
        setImportFeedback({ type: 'error', text: t('import_json_error') });
      }
    };
    reader.readAsText(file);
  };

  const handleResetProject = () => {
    if (pendingRestore && !window.confirm(t('reset_deletes_draft'))) return;
    skipNextSaveRef.current = true;
    clearProjectStorage(window.localStorage);
    handoffMetaRef.current = { handoffCode: null, handoffTs: null };
    const fresh = createDefaultProject(partner);
    setTextCode(fresh.textCode);
    setSelectedRegion(fresh.selectedRegion);
    setMetadataValues(fresh.metadataValues);
    setTitleBlockData(fresh.titleBlockData);
    setMainFeedData(fresh.mainFeedData);
    setManualValues(fresh.manualValues);
    setNodeOffsets(fresh.nodeOffsets);
    setPendingRestore(null);
    setImportFeedback(null);
  };

  return (
    <div className="app-shell">
      {/* Premium Header */}
      <header className="app-header">
        <div className="header-logo-container">
          <a href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <svg viewBox="0 0 24 24" width="32" height="32" className="header-logo-icon">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <div className="logo-text">
              <span className="brand-name">PanelSafe</span>
              <span className="brand-sub">{t('brand_sub')}</span>
            </div>
          </a>
        </div>
        <div className="nav-links">
          <a href="/" className="nav-link">{t('nav_home')}</a>
          <a href="/analysis.html" className="nav-link">{t('nav_analysis')}</a>
          <a href="/unifilar/" className="nav-link active">{t('nav_unifilar')}</a>
          <a href="/blog.html" className="nav-link">{t('nav_blog')}</a>
        </div>
        <div className="lang-switcher-nav" style={{ display: 'flex', gap: '6px', marginLeft: '12px' }}>
          {['en', 'es', 'fr'].map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              className={`lang-btn-nav${lang === code ? ' active' : ''}`}
              style={{
                padding: '6px 12px', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 700,
                border: '1px solid rgba(145, 55, 175, 0.3)', cursor: 'pointer',
                background: lang === code ? 'var(--primary-light, #9137af)' : 'transparent',
                color: lang === code ? '#fff' : 'inherit',
              }}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      </header>

      {/* Persistent disclaimer -- not tied to region selection, always visible */}
      <div className="disclaimer-banner">
        {t('disclaimer')}
      </div>

      {/* Browser persistence restore prompt (asks before restoring, hidden in print) */}
      {pendingRestore && (
        <div className="recovery-toast no-print" data-testid="recovery-toast" role="region" aria-live="polite">
          <span>
            {t(pendingRestore.isFreshHandoff ? 'project_restore_prompt_handoff' : 'project_restore_prompt')}
            {hasUnsavedEdits && <strong> {t('restore_edits_not_saved')}</strong>}
          </span>
          <div className="recovery-toast-actions">
            <button
              type="button"
              className="recovery-restore-btn"
              data-testid="recovery-restore-btn"
              onClick={handleConfirmRestore}
            >
              {t('btn_restore_project')}
            </button>
            <button
              type="button"
              className="recovery-toast-dismiss"
              data-testid="recovery-toast-dismiss"
              onClick={handleDiscardRestore}
            >
              ✕ {t('toast_dismiss')}
            </button>
          </div>
        </div>
      )}

      {/* Main Grid Layout */}
      <main className="app-main-grid">
        {/* Left Control Panel: Inputs and Configurations */}
        <section className="control-panel">
          <div className="panel-card region-card">
            <RegionSelector
              selectedRegion={selectedRegion}
              onRegionChange={handleRegionChange}
              metadataValues={metadataValues}
              onMetadataChange={handleMetadataChange}
            />

            <div className="title-block-fields">
              <h4 className="metadata-title">{t('title_block_section')}</h4>
              <div className="fields-grid">
                <div className="form-group">
                  <label htmlFor="tb-holder" className="form-label">{t('tb_holder_label')}:</label>
                  <input
                    id="tb-holder"
                    type="text"
                    value={titleBlockData.holder}
                    placeholder={t('tb_holder_placeholder')}
                    onChange={(e) => handleTitleBlockChange('holder', e.target.value)}
                    className="metadata-input"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="tb-address" className="form-label">{t('tb_address_label')}:</label>
                  <input
                    id="tb-address"
                    type="text"
                    value={titleBlockData.address}
                    placeholder={t('tb_address_placeholder')}
                    onChange={(e) => handleTitleBlockChange('address', e.target.value)}
                    className="metadata-input"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="tb-cups" className="form-label">{t('tb_cups_label')}:</label>
                  <input
                    id="tb-cups"
                    type="text"
                    value={titleBlockData.cups}
                    placeholder="ES0021000000000000AA"
                    onChange={(e) => handleTitleBlockChange('cups', e.target.value)}
                    className="metadata-input"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="tb-date" className="form-label">{t('tb_date_label')}:</label>
                  <input
                    id="tb-date"
                    type="date"
                    value={titleBlockData.date}
                    onChange={(e) => handleTitleBlockChange('date', e.target.value)}
                    className="metadata-input"
                  />
                </div>
              </div>
              <div className="title-block-toggles">
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={titleBlockData.showTitleBlock}
                    onChange={(e) => handleTitleBlockChange('showTitleBlock', e.target.checked)}
                  />
                  <span>{t('show_title_block')}</span>
                </label>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={titleBlockData.showLegend}
                    onChange={(e) => handleTitleBlockChange('showLegend', e.target.checked)}
                  />
                  <span>{t('show_legend')}</span>
                </label>
              </div>
            </div>

            {/* Project Persistence Controls: Export JSON / Import JSON / Reset */}
            <div className="project-actions-bar no-print" data-testid="project-actions-bar">
              <span className="macro-label">{t('project_actions_label')}</span>
              <div className="macro-buttons">
                <button
                  type="button"
                  className="macro-btn main-head-btn"
                  data-testid="export-json-btn"
                  onClick={handleExportJson}
                >
                  {t('btn_export_json')}
                </button>
                <button
                  type="button"
                  className="macro-btn"
                  data-testid="import-json-btn"
                  onClick={handleImportJsonClick}
                >
                  {t('btn_import_json')}
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="visually-hidden"
                  data-testid="import-json-input"
                  aria-label={t('btn_import_json')}
                  onChange={handleImportJsonFile}
                />
                <button
                  type="button"
                  className="macro-btn project-reset-btn"
                  data-testid="reset-project-btn"
                  onClick={handleResetProject}
                >
                  {t('btn_reset_project')}
                </button>
              </div>
              {importFeedback && (
                <p
                  className={`import-feedback ${importFeedback.type}`}
                  data-testid="import-json-feedback"
                >
                  {importFeedback.text}
                </p>
              )}
            </div>
          </div>

          <div className="panel-card editor-card-wrapper">
            <Editor
              textCode={textCode}
              onTextChange={handleTextChange}
              onApplyTemplate={handleApplyTemplate}
            />
          </div>
        </section>

        {/* Right Output Panel: Visualized Schematic Canvas */}
        <section className="visual-canvas-panel">
          <div className="panel-card visualizer-card">
            <BoardVisualizer
              parsedNodes={parsedNodes}
              textCode={textCode}
              onTextChange={setTextCode}
              selectedRegion={selectedRegion}
              metadataValues={metadataValues}
              titleBlockData={titleBlockData}
              mainFeedData={mainFeedData}
              onMainFeedDataChange={handleMainFeedDataChange}
              manualValues={manualValues}
              onManualValuesChange={handleManualValuesChange}
              nodeOffsets={nodeOffsets}
              onNodeOffsetsChange={handleNodeOffsetsChange}
              onResetNodeOffsets={handleResetNodeOffsets}
            />

            {/* Live Compliance & Metadata Overlay */}
            {selectedRegion && (
              <div className="canvas-footer-summary">
                <div className="compliance-stamp">
                  <div className="stamp-icon">i</div>
                  <div>
                    <div className="stamp-title">{t('compliance_title')}</div>
                    <div className="stamp-details">{t('compliance_details', { region: selectedRegion })}</div>
                  </div>
                </div>

                {Object.keys(metadataValues).length > 0 && (
                  <div className="metadata-summary-chips">
                    {Object.entries(metadataValues).map(([key, val]) => (
                      val && (
                        <div key={key} className="meta-chip">
                          <span className="chip-key">{key.toUpperCase()}:</span>
                          <span className="chip-val">{val}</span>
                        </div>
                      )
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Technical Footer */}
      <footer className="app-footer">
        <p>{t('footer')}</p>
      </footer>
    </div>
  );
}

export default App;
