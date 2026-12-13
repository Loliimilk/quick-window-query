import { useEffect, useRef } from 'react'

const itemIcons = {
  notes: <path d="M5 2.5h7l3 3v12H5zM12 2.5v3h3" />,
  folders: <path d="M2.5 5.5h5l1.8 2h8.2v8.5h-15z" />,
  canvases: <><rect x="3" y="3" width="14" height="14" rx="1.5" /><path d="M8 3v14M3 8h5m0 4h9" /></>
}

export function NotesImportDialog({ plan, error, onCancel, onConfirm, t }) {
  const ref = useRef(null)
  const heading = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    heading.current.focus()
    return () => dialog.close()
  }, [])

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
    <dialog
      ref={ref}
      className="notes-import-dialog"
      aria-labelledby="notes-import-title"
      onCancel={event => { event.preventDefault(); onCancel() }}
    >
      <h2 id="notes-import-title" ref={heading} tabIndex={-1}>{t('pages.notes.archive.' + title)}</h2>
      {singleNote ? (
        <div className="notes-import-single">
          <div className="notes-import-file">
            <svg viewBox="0 0 20 20" aria-hidden="true">{itemIcons.notes}</svg>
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
                    <svg viewBox="0 0 20 20" aria-hidden="true">{itemIcons[kind]}</svg>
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
    </dialog>
  )
}
