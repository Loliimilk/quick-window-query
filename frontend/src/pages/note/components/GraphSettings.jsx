export default function GraphSettings({ open, onToggle, settings, onChange, onReset, t }) {
  const field = (key, min, max, step, label, format = value => String(value)) => (
    <label className="notes-graph-setting" key={key}>
      <span>{label}<output>{format(settings[key])}</output></span>
      <input type="range" min={min} max={max} step={step} value={settings[key]}
        onChange={event => onChange(key, Number(event.target.value))} />
    </label>
  )
  return (
    <div className="notes-graph-settings">
      <button type="button" className="notes-graph-settings-toggle" aria-label={t('pages.notes.graphSettings')}
        aria-expanded={open} onClick={onToggle} title={t('pages.notes.graphSettings')}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.4 2.5h3.2l.5 1.9 1.5.9 1.9-.5 1.6 2.8-1.4 1.4v1.8l1.4 1.4-1.6 2.8-1.9-.5-1.5.9-.5 1.9H8.4l-.5-1.9-1.5-.9-1.9.5-1.6-2.8 1.4-1.4V9l-1.4-1.4 1.6-2.8 1.9.5 1.5-.9z"/><circle cx="10" cy="10" r="2.5"/></svg>
      </button>
      {open && <div className="notes-graph-settings-panel">
        <div className="notes-graph-settings-head"><strong>{t('pages.notes.graphSettings')}</strong><button type="button" onClick={onReset}>{t('pages.notes.graphReset')}</button></div>
        <details open><summary>{t('pages.notes.graphFilters')}</summary><div className="notes-graph-settings-section">
          <input className="notes-graph-search" type="search" value={settings.search} placeholder={t('pages.notes.graphSearch')}
            aria-label={t('pages.notes.graphSearch')} onChange={event => onChange('search', event.target.value)} />
          <label className="notes-graph-toggle"><span>{t('pages.notes.graphOrphans')}</span><input type="checkbox" checked={settings.orphans} onChange={event => onChange('orphans', event.target.checked)} /></label>
        </div></details>
        <details><summary>{t('pages.notes.graphDisplay')}</summary><div className="notes-graph-settings-section">
          {field('nodeSize', 0.6, 1.8, 0.1, t('pages.notes.graphNodeSize'), value => value.toFixed(1))}
          {field('linkThickness', 0.5, 2.5, 0.1, t('pages.notes.graphLinkThickness'), value => value.toFixed(1))}
        </div></details>
        <details><summary>{t('pages.notes.graphForces')}</summary><div className="notes-graph-settings-section">
          {field('center', 0, 0.03, 0.001, t('pages.notes.graphCenter'), value => (value / 0.03).toFixed(2))}
          {field('charge', 20, 250, 5, t('pages.notes.graphRepel'))}
          {field('linkStrength', 0.005, 0.05, 0.001, t('pages.notes.graphLinkForce'), value => value.toFixed(3))}
          {field('linkDistance', 50, 220, 5, t('pages.notes.graphLinkDistance'))}
        </div></details>
      </div>}
    </div>
  )
}
