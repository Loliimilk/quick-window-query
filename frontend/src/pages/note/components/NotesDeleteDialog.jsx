import ModalDialog from '../../../components/Dialog/ModalDialog.jsx'
import DeleteButton from '../../../components/Dialog/DeleteButton.jsx'

export function NotesDeleteDialog({ title, message, delayed, error, onClose, onConfirm, t }) {
  return (
    <ModalDialog
      className="notes-import-dialog"
      titleId="notes-delete-title"
      descriptionId="notes-delete-message"
      onDismiss={onClose}
      dismissOnBackdrop
    >
      <h2 id="notes-delete-title">{title}</h2>
      <p id="notes-delete-message" className="notes-import-summary">{message}</p>
      {error && <p role="alert">{error}</p>}
      <div className="notes-import-actions">
        {onConfirm && (
          <DeleteButton className="notes-delete-confirm" delayed={delayed} onConfirm={onConfirm}>
            {t('pages.notes.deleteItem')}
          </DeleteButton>
        )}
        <button type="button" className="notes-delete-cancel" onClick={onClose} data-initial-focus>
          {t(onConfirm ? 'pages.notes.archive.cancel' : 'pages.notes.archive.close')}
        </button>
      </div>
    </ModalDialog>
  )
}
