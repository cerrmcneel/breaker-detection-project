import React from 'react';
import { useLanguage } from '../i18n.jsx';
import { clearProjectStorage } from '../utils/projectPersistence';

function CrashScreen() {
  const { t } = useLanguage();

  const handleStartOver = () => {
    if (!window.confirm(t('crash_start_over_confirm'))) return;
    clearProjectStorage(window.localStorage);
    window.location.reload();
  };

  return (
    <main className="crash-screen" role="alert" data-testid="crash-screen">
      <h1>{t('crash_title')}</h1>
      <p>{t('crash_text')}</p>
      <div className="macro-buttons">
        <button type="button" className="macro-btn main-head-btn" onClick={() => window.location.reload()}>
          {t('crash_reload')}
        </button>
        <button type="button" className="macro-btn project-reset-btn" onClick={handleStartOver}>
          {t('crash_start_over')}
        </button>
      </div>
    </main>
  );
}

/** Shows a way back instead of a blank page when rendering fails. */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <CrashScreen /> : this.props.children;
  }
}
