import { useEffect, useRef } from 'react'

export function NotesDeleteDialog({ title, message, onClose, onConfirm, t }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="notes-import-dialog"
      aria-labelledby="notes-delete-title"
      aria-describedby="notes-delete-message"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose() }}
    >
      <h2 id="notes-delete-title">{title}</h2>
      <p id="notes-delete-message" className="notes-import-summary">{message}</p>
      <div className="notes-import-actions">
        <button type="button" onClick={onClose} autoFocus>
          {t(onConfirm ? 'pages.notes.archive.cancel' : 'pages.notes.archive.close')}
        </button>
        {onConfirm && (
          <button type="button" className="notes-delete-confirm" onClick={onConfirm}>
            {t('pages.notes.deleteItem')}
          </button>
        )}
      </div>
    </dialog>
  )
}
