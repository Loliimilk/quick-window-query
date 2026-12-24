import ModalDialog from '../../../components/Dialog/ModalDialog.jsx'
import MaterialIcon from './MaterialIcon.jsx'

export function NotesImportDialog({ plan, error, onCancel, onConfirm, t }) {
  const groups = Object.entries(plan?.additions ?? {}).filter(([, labels]) => labels.length)
  const hasAdditions = groups.length > 0
  const singleNote = plan?.notePreviews.length === 1 && !plan.additions.canvases.length
    ? plan.notePreviews[0] : null
  const duplicates = plan?.duplicates ?? []
  const unsupported = plan?.unsupported ?? []
  const title = hasAdditions ? 'preview'
    : error ? 'problem'
      : duplicates.length && !unsupported.length ? 'alreadyHere'
        : unsupported.length && !duplicates.length ? 'unsupportedOnly' : 'empty'
  return (
    <ModalDialog className="notes-import-dialog" titleId="notes-import-title" onDismiss={onCancel}>
      <h2 id="notes-import-title" data-initial-focus tabIndex={-1}>{t('pages.notes.archive.' + title)}</h2>
      {singleNote ? (
        <div className="notes-import-single">
          <div className="notes-import-file">
            <MaterialIcon kind="notes" />
            <div>
              <strong>{singleNote.title}</strong>
              <span>{singleNote.folder || t('pages.notes.allNotes')}</span>
            </div>
          </div>
          <p className="notes-import-excerpt">{singleNote.excerpt || t('pages.notes.archive.emptyNote')}</p>
        </div>
      ) : hasAdditions && (
        <div className="notes-import-items">
          {groups.map(([kind, labels]) => (
            <section key={kind}>
              {groups.length > 1 && <h3>{t('pages.notes.archive.' + kind)}</h3>}
              <ul aria-label={t('pages.notes.archive.' + kind)}>
                {labels.map((label, index) => (
                  <li key={index}>
                    <MaterialIcon kind={kind} />
                    <span>{label}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {duplicates.length > 0 && <p className="notes-import-summary">
        {title === 'alreadyHere'
          ? duplicates.slice(0, 3).join(', ')
          : t('pages.notes.archive.alreadyInNotebook', { names: duplicates.slice(0, 3).join(', ') })}
        {duplicates.length > 3 && ' ' + t('pages.notes.archive.more', { count: duplicates.length - 3 })}
      </p>}
      {unsupported.length > 0 && <p className="notes-import-summary">
        {title === 'unsupportedOnly'
          ? unsupported.slice(0, 3).join(', ')
          : t('pages.notes.archive.unsupportedFiles', { names: unsupported.slice(0, 3).join(', ') })}
        {unsupported.length > 3 && ' ' + t('pages.notes.archive.more', { count: unsupported.length - 3 })}
      </p>}
      {title === 'unsupportedOnly' && <p>{t('pages.notes.archive.supportedHint')}</p>}
      {error && <p role="alert">{t('pages.notes.archive.' + error)}</p>}
      <div className="notes-import-actions">
        <button type="button" onClick={onCancel}>{t('pages.notes.archive.' + (hasAdditions ? 'cancel' : 'close'))}</button>
        {hasAdditions && <button type="button" className="notes-import-confirm" onClick={onConfirm}>{t('pages.notes.archive.add')}</button>}
      </div>
    </ModalDialog>
  )
}
