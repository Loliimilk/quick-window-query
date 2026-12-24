import MaterialIcon from '../MaterialIcon.jsx'

export const GraphIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 7.5 2.8M6 14l7.5-2.8" /><circle cx="4" cy="5.5" r="2" /><circle cx="4" cy="14.5" r="2" /><circle cx="16" cy="10" r="2" /></svg>
const collapseIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 4-6 6 6 6" /></svg>

export function ExplorerToolbar({ onCloseMobile, onCreate, beginCreate, onOpenGraph, query, setQuery, t }) {
  const button = (label, action, icon) => (
    <button type="button" className="notes-icon-button" aria-label={label} title={label} onClick={action}>
      {icon}
    </button>
  )

  return (
    <div className="notes-explorer-top">
      <div className="notes-explorer-heading">
        <div className="notes-explorer-title-group">
          <button type="button" className="notes-icon-button notes-mobile-close-button"
            aria-label={t('pages.notes.hideNotes')} title={t('pages.notes.hideNotes')} onClick={onCloseMobile}>
            {collapseIcon}
          </button>
          <h1>{t('pages.notes.title')}</h1>
        </div>
        <div className="notes-explorer-actions">
          {button(t('pages.notes.newNote'), onCreate, <MaterialIcon kind="notes" />)}
          {button(t('pages.notes.newFolder'), () => beginCreate('folder'), <MaterialIcon kind="folders" />)}
          {button(t('pages.notes.newCanvas'), () => beginCreate('canvas'), <MaterialIcon kind="canvases" />)}
          {button(t('pages.notes.openGraph'), onOpenGraph, <GraphIcon />)}
        </div>
      </div>
      <label className="notes-search">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
        <span className="sr-only">{t('pages.notes.search')}</span>
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('pages.notes.search')} />
        {query && (
          <button type="button" aria-label={t('pages.notes.clearSearch')} onClick={() => setQuery('')}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" /></svg>
          </button>
        )}
      </label>
    </div>
  )
}
