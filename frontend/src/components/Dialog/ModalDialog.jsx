import { useLayoutEffect, useRef } from 'react'

function isBackdrop(event) {
  if (event.target !== event.currentTarget) return false
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
}

export default function ModalDialog({ children, className, titleId, descriptionId, onDismiss, dismissOnBackdrop = false }) {
  const ref = useRef(null)
  const startedOutside = useRef(false)

  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    dialog.querySelector('[data-initial-focus]')?.focus()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => {
        event.preventDefault()
        event.stopPropagation()
        onDismiss()
      }}
      onPointerDown={event => { startedOutside.current = dismissOnBackdrop && isBackdrop(event) }}
      onClick={event => {
        if (startedOutside.current && isBackdrop(event)) onDismiss()
        startedOutside.current = false
      }}
    >
      {children}
    </dialog>
  )
}
