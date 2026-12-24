import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export function ExplorerMenu({ anchor, children, className = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const menu = ref.current
    const row = anchor.getBoundingClientRect()
    const { width, height } = menu.getBoundingClientRect()
    const below = row.bottom + 4
    menu.style.left = Math.max(8, Math.min(row.right - width, window.innerWidth - width - 8)) + 'px'
    menu.style.top = Math.max(8, below + height <= window.innerHeight - 8 ? below : row.top - height - 4) + 'px'
  }, [anchor])

  return createPortal(
    <div ref={ref} className={`notes-tree-menu notes-tree-menu-floating ${className}`}>{children}</div>,
    document.body
  )
}
