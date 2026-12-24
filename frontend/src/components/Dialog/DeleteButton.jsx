import { useEffect, useState } from 'react'
import './DeleteButton.css'

const DELAY_MS = 3000

export default function DeleteButton({ delayed, className, onConfirm, children }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!delayed) return
    const timer = window.setTimeout(() => setReady(true), DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [delayed])

  return (
    <button
      type="button"
      className={'delete-button ' + className}
      disabled={delayed && !ready}
      style={{ '--delete-delay': DELAY_MS + 'ms' }}
      onClick={onConfirm}
    >
      <span>{children}</span>
    </button>
  )
}
