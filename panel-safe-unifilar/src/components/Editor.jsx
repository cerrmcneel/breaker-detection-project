import React from 'react';
import rebtDefaults from '../config/rebt_defaults.json';
import { STARTER_TEMPLATES } from '../config/starterTemplates';
import { useLanguage } from '../i18n.jsx';
import RebtTooltip from './RebtTooltip';

export default function Editor({ textCode, onTextChange, onApplyTemplate }) {
  const { lang, t } = useLanguage();

  // Inject standard circuit shorthand line
  const insertMacro = (circuitKey) => {
    const data = rebtDefaults[circuitKey];
    if (!data) return;

    const poles = data.poles ? `:${data.poles}` : '';
    const cable = data.cable ? data.cable.replace(/mm²/i, 'mm') : '2.5mm';
    const tube = data.tube ? `T${data.tube.replace(/mm/i, '')}` : 'T20';
    const macroLine = `[PIA:${data.mcb}${poles}:${cable}:${tube}] -> ${circuitKey}\n`;
    onTextChange(textCode + (textCode.endsWith('\n') || textCode === '' ? '' : '\n') + macroLine);
  };

  // Inject general protection main line macro
  const insertMainHead = () => {
    const mainLine = `[IGA:40A:2P] -> [SPD] -> [RCD:40A:30mA:2P]\n`;
    onTextChange(textCode + (textCode.endsWith('\n') || textCode === '' ? '' : '\n') + mainLine);
  };

  // Replace entire board with a one-click REBT starter template
  const applyStarterTemplate = (template) => {
    if (onApplyTemplate) {
      onApplyTemplate(template.code);
    } else {
      onTextChange(template.code);
    }
  };

  return (
    <div className="editor-container">
      <h3 className="editor-title">{t('editor_title')}</h3>
      <p className="editor-help-text">
        {t('editor_help')}
      </p>

      {/* One-Click Starter Templates (Plantilla Base) */}
      <div className="macros-section starter-templates-section" data-testid="starter-templates">
        <span className="macro-label label-with-tooltip">
          <span>{t('starter_templates_label')}</span>
          <RebtTooltip
            id="autoconsumo"
            reference="RD 244/2019 · ITC-BT-40"
            text={t('tooltip_rebt_autoconsumo')}
          />
        </span>
        <p className="starter-templates-hint">{t('starter_templates_hint')}</p>
        <div className="macro-buttons">
          {STARTER_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              data-testid={`template-${tpl.id}`}
              onClick={() => applyStarterTemplate(tpl)}
              className="macro-btn template-btn"
            >
              {t(tpl.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Autofill Buttons */}
      <div className="macros-section">
        <span className="macro-label">{t('macros_label')}</span>
        <div className="macro-buttons">
          <button
            type="button"
            onClick={insertMainHead}
            className="macro-btn main-head-btn"
            title={t('insert_main_title')}
          >
            {t('insert_main_line')}
          </button>
          {Object.keys(rebtDefaults).map((key) => {
            const circuitName = rebtDefaults[key][`name_${lang}`] || rebtDefaults[key].name;
            return (
              <button
                key={key}
                type="button"
                onClick={() => insertMacro(key)}
                className="macro-btn circuit-btn"
                title={`${t('insert_circuit_title')} ${circuitName}`}
              >
                + {key} ({rebtDefaults[key].mcb})
              </button>
            );
          })}
        </div>
      </div>

      {/* Editor Shorthand Input */}
      <textarea
        value={textCode}
        onChange={(e) => onTextChange(e.target.value)}
        placeholder={t('editor_placeholder')}
        className="editor-textarea"
        rows={12}
      />
    </div>
  );
}
