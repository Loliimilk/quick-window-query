export default function ZoomControls({ scale, onZoom, onReset, onFit, label, className = '', t }) {
  return (
    <div className={('notes-canvas-zoom ' + className).trim()} role="group" aria-label={label}>
      <button type="button" aria-label={t('pages.notes.zoomOut')} title={t('pages.notes.zoomOut')} onClick={() => onZoom(1 / 1.15)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg>
      </button>
      <button type="button" className="notes-canvas-zoom-value" title={t('pages.notes.resetZoom')} onClick={onReset}>
        {Math.round(scale * 100)}%
      </button>
      <button type="button" aria-label={t('pages.notes.zoomIn')} title={t('pages.notes.zoomIn')} onClick={() => onZoom(1.15)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
      </button>
      <span className="notes-zoom-divider" aria-hidden="true" />
      <button type="button" className="notes-canvas-fit" title={t('pages.notes.fitCanvas')} aria-label={t('pages.notes.fitCanvas')} onClick={onFit}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4" /></svg>
      </button>
    </div>
  )
}
