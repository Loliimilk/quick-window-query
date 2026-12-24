import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

function ContextMenuIcon({ name }) {
  const paths = {
    link: <><path d="m8.7 13.3-1.4 1.4a3 3 0 0 1-4.2-4.2l3-3a3 3 0 0 1 4.2 0" /><path d="m7.3 10.7 1.4-1.4a3 3 0 0 1 4.2 4.2l-3 3a3 3 0 0 1-4.2 0" /></>,
    external: <><path d="M11 4h5v5" /><path d="m16 4-7 7" /><path d="M13 10v5H4V6h5" /></>,
    format: <><path d="m14.8 3.2 2 2a1.7 1.7 0 0 1 0 2.4L9 15.4l-4 1 1-4 7.8-7.8a1.7 1.7 0 0 1 2.4 0Z" /><path d="m11.8 6.2 3 3M4.5 16.5c0 1.2-.8 1.8-1.8 1.8" /></>,
    paragraph: <><path d="M14 4H9a4 4 0 0 0 0 8h2" /><path d="M11 4v14M15 4v14" /></>,
    insert: <><path d="M3 5h11M3 10h7M3 15h11" /><path d="M16 9v6m-3-3h6" /></>,
    cut: <><circle cx="6" cy="6" r="2" /><circle cx="6" cy="14" r="2" /><path d="m8 7 9 9M8 13l4-4m3-3 2-2" /></>,
    copy: <><rect x="7" y="7" width="10" height="11" rx="1.5" /><path d="M13 4H5a1 1 0 0 0-1 1v10" /></>,
    paste: <><path d="M8 4h8a1 1 0 0 1 1 1v13H5V7" /><path d="M8 3h4v4H8zM8 11h6M8 14h6" /></>,
    pastePlain: <><path d="M8 4h8a1 1 0 0 1 1 1v13H5V7" /><path d="M8 3h4v4H8zM8 11h6M8 14h3" /><path d="m14 13 2 2m0-2-2 2" /></>,
    selectAll: <><rect x="4" y="4" width="12" height="12" rx="1" strokeDasharray="2 2" /><path d="M7 1h9a3 3 0 0 1 3 3v9" /></>,
    quote: <><path d="M4 6h10M4 10h10M4 14h6" /><path d="M15 11h3v4h-3z" /></>,
    bullets: <><circle cx="4" cy="5" r=".7" /><circle cx="4" cy="10" r=".7" /><circle cx="4" cy="15" r=".7" /><path d="M8 5h9M8 10h9M8 15h9" /></>,
    numbered: <><path d="M8 5h9M8 10h9M8 15h9M3 4h1v3M3 9h2l-2 2h2M3 14h2v2H3" /></>,
    codeBlock: <><path d="m6 6-4 4 4 4m8-8 4 4-4 4m-2-9-4 10" /></>,
    divider: <><path d="M3 5h14M3 12h14" /><path d="M8 9h4" /></>
  }

  if (['bold', 'italic', 'strikethrough', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6'].includes(name)) {
    const label = name === 'bold' ? 'B'
      : name === 'italic' ? 'I'
        : name === 'strikethrough' ? 'S'
          : `H${name.at(-1)}`
    return <span className={`notes-context-type-icon is-${name}`}>{label}</span>
  }

  return (
    <svg className="notes-context-icon" viewBox="0 0 20 20" aria-hidden="true">
      {paths[name] ?? <path d="M3 10h14M10 3v14" />}
    </svg>
  )
}

export default function MarkdownActionMenu({ text, selection, position, menuRef, onRestoreSelection, onClipboardError, onEdit, onInlineFormat, onExternalLink, onClose, t }) {
  const [openSubmenu, setOpenSubmenu] = useState(null)
  const [expandedRow, setExpandedRow] = useState(null)
  const [expandedRowLayout, setExpandedRowLayout] = useState(null)
  const focusFirstOnOpen = useRef(false)
  const focusParentOnClose = useRef(null)
  const expandedRowTimer = useRef(null)
  const validSelection = Number.isInteger(selection?.start)
    && Number.isInteger(selection?.end)
    && selection.start >= 0
    && selection.end >= selection.start
    && selection.end <= text.length
  const start = validSelection ? selection.start : 0
  const end = validSelection ? selection.end : 0
  const selectedText = text.slice(start, end)
  const commitEdit = (nextText, nextStart, nextEnd) => {
    onEdit(nextText, nextStart, nextEnd)
    return true
  }
  const editSelection = (replacement, nextStart, nextEnd = nextStart) => {
    const nextText = text.slice(0, start) + replacement + text.slice(end)
    return commitEdit(nextText, nextStart ?? start + replacement.length, nextEnd ?? start + replacement.length)
  }
  const getSelectedLineBounds = () => {
    const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1
    const endsOnLineBreak = end > start && text[end - 1] === '\n'
    const nextLineBreak = text.indexOf('\n', end)
    const lineEnd = endsOnLineBreak ? end - 1 : nextLineBreak < 0 ? text.length : nextLineBreak
    return { lineStart, lineEnd }
  }

  const inlineFormat = marker => () => onInlineFormat(marker, start, end)

  const showExpandedRow = (event, icon, hasChevron = false) => {
    const row = event.currentTarget
    const label = row.children[1]
    window.clearTimeout(expandedRowTimer.current)
    if (!label || label.scrollWidth <= label.clientWidth + 1) {
      setExpandedRow(null)
      return
    }
    const rowStyle = window.getComputedStyle(row)
    setExpandedRow({
      row,
      label: label.textContent,
      icon,
      hasChevron,
      font: rowStyle.font,
      lineHeight: rowStyle.lineHeight,
      letterSpacing: rowStyle.letterSpacing
    })
  }
  const keepExpandedRow = () => window.clearTimeout(expandedRowTimer.current)
  const hideExpandedRow = () => {
    window.clearTimeout(expandedRowTimer.current)
    expandedRowTimer.current = window.setTimeout(() => setExpandedRow(null), 100)
  }

  useLayoutEffect(() => {
    if (!expandedRow?.row?.isConnected) {
      setExpandedRowLayout(null)
      return
    }
    const rowBounds = expandedRow.row.getBoundingClientRect()
    const label = expandedRow.row.children[1]
    if (!label) return
    const labelStyle = window.getComputedStyle(label)
    const measure = document.createElement('span')
    measure.textContent = expandedRow.label
    Object.assign(measure.style, {
      position: 'fixed',
      display: 'block',
      visibility: 'hidden',
      width: 'max-content',
      whiteSpace: 'nowrap',
      font: labelStyle.font,
      letterSpacing: labelStyle.letterSpacing
    })
    document.body.appendChild(measure)
    const naturalTextWidth = measure.getBoundingClientRect().width
    measure.remove()
    const widthNeeded = rowBounds.width + Math.max(0, naturalTextWidth - label.clientWidth) + 2
    const width = Math.min(widthNeeded, Math.max(32, window.innerWidth - 16))
    const left = Math.max(8, Math.min(rowBounds.left, window.innerWidth - width - 8))
    const top = Math.max(8, Math.min(rowBounds.top, window.innerHeight - rowBounds.height - 8))
    setExpandedRowLayout({ left, top, width })
  }, [expandedRow])

  useLayoutEffect(() => () => window.clearTimeout(expandedRowTimer.current), [])

  const transformLines = transform => {
    const { lineStart, lineEnd } = getSelectedLineBounds()
    const previous = text.slice(lineStart, lineEnd)
    const oldLines = previous.split('\n')
    const updatedLines = oldLines.map(transform)
    const updated = updatedLines.join('\n')
    const nextText = text.slice(0, lineStart) + updated + text.slice(lineEnd)
    const mapOffset = position => {
      const relative = position - lineStart
      let oldOffset = 0
      let newOffset = 0
      for (let index = 0; index < oldLines.length; index += 1) {
        const oldLine = oldLines[index]
        const newLine = updatedLines[index]
        if (relative <= oldOffset + oldLine.length || index === oldLines.length - 1) {
          const withinLine = Math.max(0, Math.min(oldLine.length, relative - oldOffset))
          return lineStart + newOffset + withinLine + newLine.length - oldLine.length
        }
        oldOffset += oldLine.length + 1
        newOffset += newLine.length + 1
      }
      return position
    }
    return commitEdit(nextText, mapOffset(start), mapOffset(end))
  }
  const heading = level => () => transformLines(line => {
    const current = line.match(/^(#{1,6})\s+/)?.[1].length
    const content = line.replace(/^#{1,6}\s+/, '')
    return current === level ? content : '#'.repeat(level) + ' ' + content
  })
  const quote = () => {
    const { lineStart, lineEnd } = getSelectedLineBounds()
    const lines = text.slice(lineStart, lineEnd).split('\n')
    const remove = lines.every(line => line.startsWith('> '))
    return transformLines(line => remove ? line.replace(/^> /, '') : '> ' + line)
  }
  const list = ordered => {
    const { lineStart, lineEnd } = getSelectedLineBounds()
    const lines = text.slice(lineStart, lineEnd).split('\n')
    const marker = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/
    const remove = lines.some(line => line.trim()) && lines.every(line => !line.trim() || marker.test(line))
    const numbersByIndent = new Map()
    return transformLines(line => {
      if (!line.trim() && lines.length > 1) return line
      const indent = line.match(/^\s*/)[0]
      const content = line.slice(indent.length).replace(/^(?:\d+[.)]|[-*+])\s+/, '')
      if (remove) return indent + content
      if (!ordered) return indent + '- ' + content
      const depth = indent.replace(/\t/g, '    ').length
      for (const level of numbersByIndent.keys()) {
        if (level > depth) numbersByIndent.delete(level)
      }
      const number = (numbersByIndent.get(depth) ?? 0) + 1
      numbersByIndent.set(depth, number)
      return indent + `${number}. ` + content
    })
  }

  useLayoutEffect(() => {
    if (!openSubmenu) return
    const trigger = menuRef.current?.querySelector('[data-menu-trigger="' + openSubmenu + '"]')
    const submenu = menuRef.current?.querySelector('[data-submenu="' + openSubmenu + '"]')
    if (!trigger || !submenu) return
    const triggerBounds = trigger.getBoundingClientRect()
    const submenuBounds = submenu.getBoundingClientRect()
    const spaceRight = window.innerWidth - triggerBounds.right
    const spaceLeft = triggerBounds.left
    let x
    let y
    if (spaceRight >= submenuBounds.width + 8) {
      x = triggerBounds.right - 4
      y = Math.max(8, Math.min(triggerBounds.top - 5, window.innerHeight - submenuBounds.height - 8))
    } else if (spaceLeft >= submenuBounds.width + 8) {
      x = triggerBounds.left - submenuBounds.width + 4
      y = Math.max(8, Math.min(triggerBounds.top - 5, window.innerHeight - submenuBounds.height - 8))
    } else {
      x = Math.max(8, Math.min(triggerBounds.left, window.innerWidth - submenuBounds.width - 8))
      const below = triggerBounds.bottom - 3
      y = below + submenuBounds.height <= window.innerHeight - 8
        ? below
        : Math.max(8, triggerBounds.top - submenuBounds.height + 3)
    }
    submenu.style.left = x + 'px'
    submenu.style.top = y + 'px'
  }, [openSubmenu, menuRef])

  useLayoutEffect(() => {
    if (focusFirstOnOpen.current && openSubmenu) {
      menuRef.current?.querySelector('[data-submenu="' + openSubmenu + '"] [role="menuitem"]')?.focus()
      focusFirstOnOpen.current = false
    } else if (focusParentOnClose.current && !openSubmenu) {
      menuRef.current?.querySelector('[data-menu-trigger="' + focusParentOnClose.current + '"]')?.focus()
      focusParentOnClose.current = null
    }
  }, [openSubmenu, menuRef])

  const runAction = async action => {
    if (!validSelection) {
      onClose()
      return
    }
    try {
      const edited = await action.run()
      onClose()
      if (edited !== true) onRestoreSelection(start, end)
    } catch {
      onClose()
      onRestoreSelection(start, end)
    }
  }
  const clipboard = async cut => {
    try {
      await navigator.clipboard.writeText(selectedText)
    } catch {
      onClipboardError?.()
      return false
    }
    if (cut) return editSelection('', start)
  }
  const paste = async () => {
    try {
      const pasted = await navigator.clipboard.readText()
      return editSelection(pasted, start + pasted.length)
    } catch { /* Browser clipboard permission can be unavailable. */ }
  }
  const markActions = [
    { key: 'bold', run: inlineFormat('**') },
    { key: 'italic', run: inlineFormat('*') },
    { key: 'strikethrough', run: inlineFormat('~~') },
    { key: 'inlineCode', icon: 'codeBlock', run: inlineFormat(String.fromCharCode(96)) }
  ]
  const paragraphActions = [
    ...Array.from({ length: 6 }, (_, index) => {
      const level = index + 1
      return { key: 'heading' + level, icon: 'heading' + level, run: heading(level) }
    }),
    { key: 'quote', icon: 'quote', run: quote }
  ]
  const insertActions = [
    { key: 'bullets', icon: 'bullets', run: () => list(false) },
    { key: 'numbered', icon: 'numbered', run: () => list(true) },
    { key: 'codeBlock', icon: 'codeBlock', run: () => {
      const fence = String.fromCharCode(96).repeat(3)
      if (start === end) return editSelection(fence + '\n\n' + fence, start + fence.length + 1)
      else {
        const block = fence + '\n' + selectedText + '\n' + fence
        return editSelection(block, start + fence.length + 1, start + fence.length + 1 + selectedText.length)
      }
    } },
    { key: 'divider', icon: 'divider', run: () => editSelection('\n---\n', start + 4) }
  ]
  const rootActions = [
    { key: 'addLink', icon: 'link', run: () => {
      const target = selectedText
      return editSelection('[[' + target + ']]', start + 2, start + 2 + target.length)
    } },
    { key: 'externalLink', icon: 'external', run: () => {
      onExternalLink({ start, end })
      return true
    } }
  ]
  const clipboardActions = [
    { key: 'cut', icon: 'cut', disabled: !selectedText, run: () => clipboard(true) },
    { key: 'copy', icon: 'copy', disabled: !selectedText, run: () => clipboard(false) },
    { key: 'paste', icon: 'paste', run: paste },
    { key: 'pastePlain', icon: 'pastePlain', run: paste },
    { key: 'selectAll', icon: 'selectAll', run: () => {
      onRestoreSelection(0, text.length)
      return true
    } }
  ]
  const renderAction = action => (
    <button
      key={action.key}
      type="button"
      role="menuitem"
      className="notes-context-row"
      aria-label={t('pages.notes.markdownMenu.' + action.key)}
      disabled={action.disabled}
      onMouseEnter={event => showExpandedRow(event, action.icon ?? action.key)}
      onMouseLeave={hideExpandedRow}
      onFocus={event => showExpandedRow(event, action.icon ?? action.key)}
      onBlur={hideExpandedRow}
      onMouseDown={event => event.preventDefault()}
      onClick={() => runAction(action)}
    >
      <ContextMenuIcon name={action.icon ?? action.key} />
      <span>{t('pages.notes.markdownMenu.' + action.key)}</span>
    </button>
  )
  const renderSubmenu = (key, icon, actions) => {
    const label = t('pages.notes.markdownMenu.' + key)
    const isOpen = openSubmenu === key
    return (
      <div className="notes-context-submenu-wrap" key={key} onMouseEnter={() => setOpenSubmenu(key)} onMouseLeave={() => setOpenSubmenu(value => value === key ? null : value)}>
        <button
          type="button"
          role="menuitem"
          className="notes-context-row"
          data-menu-trigger={key}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onMouseEnter={event => showExpandedRow(event, icon, true)}
          onMouseLeave={hideExpandedRow}
          onFocus={event => showExpandedRow(event, icon, true)}
          onBlur={hideExpandedRow}
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            const submenu = menuRef.current?.querySelector('[data-submenu="' + key + '"]')
            if (submenu) submenu.querySelector('[role="menuitem"]')?.focus()
            else {
              focusFirstOnOpen.current = true
              setOpenSubmenu(key)
            }
          }}
        >
          <ContextMenuIcon name={icon} />
          <span>{label}</span>
          <svg className="notes-context-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
        </button>
        {isOpen && (
          <div className="notes-context-submenu" role="menu" aria-label={label} data-submenu={key} style={{ left: -9999, top: 0 }}>
            {actions.map(renderAction)}
          </div>
        )}
      </div>
    )
  }
  const handleKeyDown = event => {
    const currentMenu = event.target.closest('[role="menu"]')
    if (!currentMenu) return
    const items = [...currentMenu.querySelectorAll('[role="menuitem"]')].filter(item => item.closest('[role="menu"]') === currentMenu && !item.disabled)
    const currentIndex = items.indexOf(event.target.closest('[role="menuitem"]'))
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = currentIndex < 0
        ? (direction > 0 ? 0 : items.length - 1)
        : (currentIndex + direction + items.length) % items.length
      items[nextIndex]?.focus()
    } else if (currentIndex < 0 && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      items[0]?.click()
    } else if (event.key === 'ArrowRight' && event.target.closest('[aria-haspopup="menu"]')) {
      const key = event.target.closest('[data-menu-trigger]')?.dataset.menuTrigger
      if (key) {
        event.preventDefault()
        focusFirstOnOpen.current = true
        setOpenSubmenu(key)
      }
    } else if (event.key === 'ArrowLeft' && currentMenu.dataset.submenu) {
      event.preventDefault()
      focusParentOnClose.current = currentMenu.dataset.submenu
      setOpenSubmenu(null)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      onRestoreSelection(start, end)
    }
  }

  return (
    <>
      {createPortal(
        <div
          ref={menuRef}
          className="notes-context-menu"
          role="menu"
          tabIndex={-1}
          aria-label={t('pages.notes.markdownMenu.title')}
          style={{ left: position.x, top: position.y }}
          onKeyDown={handleKeyDown}
          onContextMenu={event => event.preventDefault()}
        >
          {rootActions.map(renderAction)}
          <div className="notes-context-separator" />
          {renderSubmenu('format', 'format', markActions)}
          {renderSubmenu('paragraphMenu', 'paragraph', paragraphActions)}
          {renderSubmenu('insertMenu', 'insert', insertActions)}
          <div className="notes-context-separator" />
          {clipboardActions.map(renderAction)}
        </div>,
        document.body
      )}
      {expandedRow && expandedRowLayout && createPortal(
        <button
          type="button"
          className={'notes-context-row notes-context-row-expanded' + (expandedRow.hasChevron ? ' has-chevron' : '')}
          aria-hidden="true"
          tabIndex={-1}
          style={{
            ...expandedRowLayout,
            font: expandedRow.font,
            lineHeight: expandedRow.lineHeight,
            letterSpacing: expandedRow.letterSpacing
          }}
          onMouseEnter={keepExpandedRow}
          onMouseLeave={hideExpandedRow}
          onMouseDown={event => event.preventDefault()}
          onClick={() => expandedRow.row?.click()}
        >
          <ContextMenuIcon name={expandedRow.icon} />
          <span>{expandedRow.label}</span>
          {expandedRow.hasChevron && <svg className="notes-context-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>}
        </button>,
        document.body
      )}
    </>
  )
}
