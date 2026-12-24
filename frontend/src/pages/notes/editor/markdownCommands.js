import { syntaxTree } from '@codemirror/language'
import { keymap } from '@codemirror/view'

const inlineNodeForMarker = {
  '**': 'StrongEmphasis',
  '*': 'Emphasis',
  '~~': 'Strikethrough',
  '`': 'InlineCode'
}
const codeNodeNames = new Set(['InlineCode', 'FencedCode', 'CodeText'])

function findCodeNodeInRange(tree, from, to) {
  const cursor = tree.cursor()

  const visit = () => {
    do {
      const containsPosition = from === to
        ? cursor.from <= from && from < cursor.to
        : cursor.from < to && cursor.to > from
      if (containsPosition && codeNodeNames.has(cursor.name)) {
        return { name: cursor.name, from: cursor.from, to: cursor.to }
      }

      if (cursor.firstChild()) {
        const found = visit()
        cursor.parent()
        if (found) return found
      }
    } while (cursor.nextSibling())

    return null
  }

  return visit()
}

function findInlineWrapperInTree(tree, text, position, marker) {
  const nodeName = inlineNodeForMarker[marker]
  if (!nodeName || position < 0 || position > text.length) return null

  const codeContext = findCodeNodeInRange(tree, position, position)
  if (codeContext && !(marker === '`' && codeContext.name === 'InlineCode')) return null

  const source = typeof text === 'string'
    ? text
    : { slice: (from, to) => text.sliceString(from, to) }
  const slice = (from, to) => typeof source === 'string'
    ? source.slice(from, to)
    : source.slice(from, to)
  let node = tree.resolveInner(position, -1)

  while (node) {
    if (node.name === nodeName) {
      const markName = node.name === 'InlineCode'
        ? 'CodeMark'
        : node.name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark'
      const marks = node.getChildren(markName)
      if (marks.length >= 2) {
        const opening = marks[0]
        const closing = marks.at(-1)
        const openingText = slice(opening.from, opening.to)
        const closingText = slice(closing.from, closing.to)
        if (openingText === closingText
          && position >= opening.to
          && position <= closing.from) {
          return {
            name: node.name,
            from: opening.from,
            to: closing.to,
            contentFrom: opening.to,
            contentTo: closing.from,
            openFrom: opening.from,
            openTo: opening.to,
            closeFrom: closing.from,
            closeTo: closing.to,
            marker: openingText
          }
        }
      }
    }
    node = node.parent
  }

  return null
}

export function toggleInlineMarkup(view, marker) {
  const selection = view.state.selection.main
  const doc = view.state.doc
  const tree = syntaxTree(view.state)
  const codeContext = findCodeNodeInRange(tree, selection.from, selection.to)
  if (codeContext && !(marker === '`' && codeContext.name === 'InlineCode')) return true

  const selectedText = doc.sliceString(selection.from, selection.to)
  const wrapper = findInlineWrapperInTree(tree, view.state.doc, selection.from, marker)

  if (selection.empty) {
    if (wrapper) {
      view.dispatch({
        changes: [
          { from: wrapper.openFrom, to: wrapper.openTo, insert: '' },
          { from: wrapper.closeFrom, to: wrapper.closeTo, insert: '' }
        ],
        selection: { anchor: selection.head - (wrapper.openTo - wrapper.openFrom) },
        scrollIntoView: true
      })
      return true
    }

    const gap = marker === '~~' ? ' ' : ''
    const anchor = selection.from + marker.length
    view.dispatch({
      changes: { from: selection.from, insert: marker + gap + marker },
      selection: { anchor, head: anchor + gap.length },
      scrollIntoView: true
    })
    return true
  }

  if (marker === '*') {
    const beforeTwo = doc.sliceString(Math.max(0, selection.from - 2), selection.from)
    const afterTwo = doc.sliceString(selection.to, Math.min(doc.length, selection.to + 2))
    const beforeThree = doc.sliceString(Math.max(0, selection.from - 3), selection.from)
    const afterThree = doc.sliceString(selection.to, Math.min(doc.length, selection.to + 3))

    if (wrapper?.name === 'Emphasis' && beforeThree === '***' && afterThree === '***') {
      view.dispatch({
        changes: [
          { from: selection.from - 1, to: selection.from, insert: '' },
          { from: selection.to, to: selection.to + 1, insert: '' }
        ],
        selection: { anchor: selection.from - 1, head: selection.to - 1 },
        scrollIntoView: true
      })
      return true
    }

    if (wrapper?.name === 'StrongEmphasis' && beforeTwo === '**' && afterTwo === '**') {
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: `*${selectedText}*` },
        selection: { anchor: selection.from + 1, head: selection.to + 1 },
        scrollIntoView: true
      })
      return true
    }
  }

  if (wrapper && selection.to <= wrapper.contentTo) {
    const before = doc.sliceString(wrapper.contentFrom, selection.from)
    const after = doc.sliceString(selection.to, wrapper.contentTo)
    const keptBefore = before ? marker + before + marker : ''
    const keptAfter = after ? marker + after + marker : ''
    const replacement = keptBefore + selectedText + keptAfter
    const selectedFrom = wrapper.from + keptBefore.length
    view.dispatch({
      changes: { from: wrapper.from, to: wrapper.to, insert: replacement },
      selection: { anchor: selectedFrom, head: selectedFrom + selectedText.length },
      scrollIntoView: true
    })
    return true
  }

  if (wrapper) return true

  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: marker + selectedText + marker },
    selection: { anchor: selection.from + marker.length, head: selection.to + marker.length },
    scrollIntoView: true
  })
  return true
}

export function markdownShortcuts() {
  return keymap.of([
    { key: 'Mod-b', run: view => toggleInlineMarkup(view, '**') },
    { key: 'Mod-i', run: view => toggleInlineMarkup(view, '*') },
    { key: 'Mod-Shift-x', run: view => toggleInlineMarkup(view, '~~') },
    { key: 'Mod-`', run: view => toggleInlineMarkup(view, '`') }
  ])
}
