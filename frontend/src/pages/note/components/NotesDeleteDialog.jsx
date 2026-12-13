import { useEffect, useRef, useState } from 'react'

export function NotesDeleteDialog({ title, message, delay = 0, error, onClose, onConfirm, t }) {
  const ref = useRef(null)
  const startedOutside = useRef(false)
  const [ready, setReady] = useState(delay === 0)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    const timer = delay > 0 ? window.setTimeout(() => setReady(true), delay) : null
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      dialog.close()
    }
  }, [delay])

  const isBackdrop = event => {
    if (event.target !== event.currentTarget) return false
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
  }

  return (
    <dialog
      ref={ref}
      className="notes-import-dialog"
      aria-labelledby="notes-delete-title"
      aria-describedby="notes-delete-message"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose() }}
      onPointerDown={event => { startedOutside.current = isBackdrop(event) }}
      onClick={event => {
        if (startedOutside.current && isBackdrop(event)) onClose()
        startedOutside.current = false
      }}
    >
      <h2 id="notes-delete-title">{title}</h2>
      <p id="notes-delete-message" className="notes-import-summary">{message}</p>
      {error && <p role="alert">{error}</p>}
      <div className="notes-import-actions">
        {onConfirm && (
          <button
            type="button"
            className="notes-delete-confirm"
            disabled={!ready}
            style={{ '--delete-delay': `${delay}ms` }}
            onClick={onConfirm}
          >
            <span>{t('pages.notes.deleteItem')}</span>
          </button>
        )}
        <button type="button" className="notes-delete-cancel" onClick={onClose} autoFocus>
          {t(onConfirm ? 'pages.notes.archive.cancel' : 'pages.notes.archive.close')}
        </button>
      </div>
    </dialog>
  )
}
