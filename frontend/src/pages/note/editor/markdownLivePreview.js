import { history, historyKeymap, defaultKeymap } from '@codemirror/commands'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { Strikethrough } from '@lezer/markdown'
import { EditorState } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder } from '@codemirror/view'

const inlineNodes = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode'])
const hiddenSyntaxNodes = new Set([
  'EmphasisMark',
  'StrikethroughMark',
  'CodeMark',
  'HeaderMark',
  'QuoteMark',
  'ListMark',
  'LinkMark',
  'URL',
  'CodeInfo'
])

class ListMarkerWidget extends WidgetType {
  constructor(marker) {
    super()
    this.marker = marker
  }

  eq(other) {
    return this.marker === other.marker
  }

  toDOM() {
    const marker = document.createElement('span')
    marker.className = 'cm-md-list-preview-marker'
    marker.setAttribute('aria-hidden', 'true')
    const ordered = /^\d/.test(this.marker)
    if (ordered) marker.classList.add('cm-md-list-preview-marker-ordered')
    marker.textContent = ordered ? this.marker : '•'
    return marker
  }

  ignoreEvent() {
    return true
  }
}

function selectionTouches(view, from, to) {
  return view.state.selection.ranges.some(range => range.empty
    ? range.head >= from && range.head <= to
    : range.from <= to && range.to >= from)
}

function buildLivePreviewDecorations(view) {
  const decorations = []
  const ignoredWikiRanges = []
  const doc = view.state.doc
  const cursor = syntaxTree(view.state).cursor()

  const visit = ancestors => {
    do {
      const node = { name: cursor.name, from: cursor.from, to: cursor.to }
      const chain = [...ancestors, node]

      if (node.name === 'InlineCode' || node.name === 'FencedCode') {
        ignoredWikiRanges.push({ from: node.from, to: node.to })
      }

      if (inlineNodes.has(node.name)) {
        decorations.push(Decoration.mark({ class: `cm-md-${node.name.toLowerCase()}` }).range(node.from, node.to))
      } else if (/^ATXHeading[1-6]$/.test(node.name)) {
        decorations.push(Decoration.mark({ class: `cm-md-heading cm-md-heading-${node.name.slice(-1)}` }).range(node.from, node.to))
      } else if (node.name === 'FencedCode') {
        decorations.push(Decoration.mark({ class: 'cm-md-fenced-code' }).range(node.from, node.to))
      } else if (node.name === 'CodeText' && chain.some(ancestor => ancestor.name === 'FencedCode')) {
        const firstLine = doc.lineAt(node.from)
        const lastLine = doc.lineAt(node.to)

        for (let lineNumber = firstLine.number; lineNumber <= lastLine.number; lineNumber += 1) {
          const line = doc.line(lineNumber)
          const classes = ['cm-md-code-block-line']
          if (lineNumber === firstLine.number) classes.push('cm-md-code-block-start')
          if (lineNumber === lastLine.number) classes.push('cm-md-code-block-end')
          decorations.push(Decoration.line({ class: classes.join(' ') }).range(line.from))
        }
      } else if (node.name === 'Link') {
        const linkSource = doc.sliceString(node.from, node.to)
        const labelEnd = linkSource.indexOf('](')
        if (labelEnd > 1) {
          decorations.push(Decoration.mark({ class: 'cm-md-link' }).range(node.from + 1, node.from + labelEnd))
        }
      }

      if (node.name === 'Blockquote') {
        decorations.push(Decoration.mark({ class: 'cm-md-blockquote' }).range(node.from, node.to))
      }

      if (hiddenSyntaxNodes.has(node.name)) {
        const semanticParent = [...chain.slice(0, -1)].reverse().find(item =>
          inlineNodes.has(item.name)
          || /^ATXHeading[1-6]$/.test(item.name)
          || ['Blockquote', 'ListItem', 'FencedCode', 'Link'].includes(item.name)
        )
        if (semanticParent) {
          // List markers should stay previewed while editing item text. The full
          // ListItem range changes as the Markdown parser handles Enter/newlines.
          const focusRange = node.name === 'ListMark' ? node : semanticParent
          const isActive = selectionTouches(view, focusRange.from, focusRange.to)
          decorations.push(Decoration.mark({
            class: isActive ? 'cm-md-syntax cm-md-syntax-active' : 'cm-md-syntax',
            attributes: { 'aria-hidden': isActive ? 'false' : 'true' }
          }).range(node.from, node.to))
          if (node.name === 'ListMark' && !isActive) {
            decorations.push(Decoration.widget({ widget: new ListMarkerWidget(doc.sliceString(node.from, node.to)), side: -1 }).range(node.from))
          }
        }
      }

      if (cursor.firstChild()) {
        visit(chain)
        cursor.parent()
      }
    } while (cursor.nextSibling())
  }

  visit([])

  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber)
    for (const match of line.text.matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
      const from = line.from + match.index
      const to = from + match[0].length
      if (ignoredWikiRanges.some(range => range.from < to && range.to > from)) continue

      const [target, alias] = match[1].split('|', 2)
      const visibleLabel = alias ?? target
      const labelOffset = alias === undefined ? 2 : 2 + target.length + 1
      const labelFrom = from + labelOffset
      const labelTo = labelFrom + visibleLabel.length
      if (labelFrom < labelTo) {
        decorations.push(Decoration.mark({ class: 'cm-md-wikilink' }).range(labelFrom, labelTo))
      }

      const active = selectionTouches(view, from, to)
      const syntaxClass = active ? 'cm-md-syntax cm-md-syntax-active' : 'cm-md-syntax'
      const syntaxAttributes = { 'aria-hidden': active ? 'false' : 'true' }
      if (alias !== undefined && from + 2 < labelFrom) {
        decorations.push(Decoration.mark({ class: syntaxClass, attributes: syntaxAttributes }).range(from + 2, labelFrom))
      }
      decorations.push(Decoration.mark({ class: syntaxClass, attributes: syntaxAttributes }).range(from, from + 2))
      decorations.push(Decoration.mark({ class: syntaxClass, attributes: syntaxAttributes }).range(to - 2, to))
    }
  }

  return Decoration.set(decorations, true)
}

const livePreview = ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = buildLivePreviewDecorations(view)
  }

  update(update) {
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      this.decorations = buildLivePreviewDecorations(update.view)
    }
  }
}, {
  decorations: value => value.decorations
})

function toggleInlineMarkup(view, marker) {
  const selection = view.state.selection.main
  const doc = view.state.doc
  const selectedText = doc.sliceString(selection.from, selection.to)
  const before = doc.sliceString(Math.max(0, selection.from - marker.length), selection.from)
  const after = doc.sliceString(selection.to, Math.min(doc.length, selection.to + marker.length))

  if (selection.empty) {
    view.dispatch({
      changes: { from: selection.from, insert: marker + marker },
      selection: { anchor: selection.from + marker.length },
      scrollIntoView: true
    })
    return true
  }

  if (marker === '*') {
    const beforeTwo = doc.sliceString(Math.max(0, selection.from - 2), selection.from)
    const afterTwo = doc.sliceString(selection.to, Math.min(doc.length, selection.to + 2))
    const beforeThree = doc.sliceString(Math.max(0, selection.from - 3), selection.from)
    const afterThree = doc.sliceString(selection.to, Math.min(doc.length, selection.to + 3))

    if (beforeThree === '***' && afterThree === '***') {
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

    if (beforeTwo === '**' && afterTwo === '**') {
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: `*${selectedText}*` },
        selection: { anchor: selection.from + 1, head: selection.to + 1 },
        scrollIntoView: true
      })
      return true
    }
  }

  if (before === marker && after === marker) {
    view.dispatch({
      changes: [
        { from: selection.from - marker.length, to: selection.from, insert: '' },
        { from: selection.to, to: selection.to + marker.length, insert: '' }
      ],
      selection: { anchor: selection.from - marker.length, head: selection.to - marker.length },
      scrollIntoView: true
    })
    return true
  }

  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: marker + selectedText + marker },
    selection: { anchor: selection.from + marker.length, head: selection.to + marker.length },
    scrollIntoView: true
  })
  return true
}

function markdownShortcuts() {
  return keymap.of([
    { key: 'Mod-b', run: view => toggleInlineMarkup(view, '**') },
    { key: 'Mod-i', run: view => toggleInlineMarkup(view, '*') },
    { key: 'Mod-Shift-x', run: view => toggleInlineMarkup(view, '~~') },
    { key: 'Mod-`', run: view => toggleInlineMarkup(view, '`') }
  ])
}

function wikiLinkNavigation(onOpenWikiLink) {
  return EditorView.domEventHandlers({
    click(event, view) {
      if (!event.ctrlKey && !event.metaKey) return false
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (position == null) return false
      const line = view.state.doc.lineAt(position)
      const sourcePosition = position - line.from
      for (const match of line.text.matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
        const start = match.index
        const end = start + match[0].length
        if (sourcePosition < start + 2 || sourcePosition > end - 2) continue
        const target = match[1].split('|', 1)[0].trim()
        onOpenWikiLink(target)
        return true
      }
      return false
    }
  })
}

const editorTheme = EditorView.theme({
  '&': {
    minHeight: '280px',
    color: 'var(--notes-ink)',
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: '17px',
    lineHeight: '1.7'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { overflow: 'visible', fontFamily: 'inherit', lineHeight: '1.7' },
  '.cm-content': {
    minHeight: '280px',
    padding: '0',
    caretColor: '#b7a3e2',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere'
  },
  '.cm-line': { padding: '0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '.cm-placeholder': { color: '#9e9993' },
  '.cm-selectionBackground, .cm-focused .cm-selectionBackground': {
    backgroundColor: 'rgba(130, 111, 176, 0.55) !important'
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#b7a3e2' },
  '.cm-md-syntax': { color: 'transparent', fontSize: '0', letterSpacing: '0' },
  '.cm-md-syntax-active': { color: '#aaa0bd', fontSize: 'inherit' },
  '.cm-md-strongemphasis': { fontWeight: '700' },
  '.cm-md-emphasis': { fontStyle: 'italic' },
  '.cm-md-strikethrough': { textDecoration: 'line-through', textDecorationColor: '#aaa0bd' },
  '.cm-md-inlinecode': {
    color: '#e4d9c9',
    backgroundColor: 'rgba(255, 255, 255, 0.055)',
    borderRadius: '3px'
  },
  '.cm-md-fenced-code': {
    color: '#e5e7eb',
    fontFamily: 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace',
    fontSize: '0.9em',
    lineHeight: '1.55'
  },
  '.cm-md-heading-1': { fontSize: '1.6em', fontWeight: '650', lineHeight: '1.45' },
  '.cm-md-heading-2': { fontSize: '1.4em', fontWeight: '650', lineHeight: '1.45' },
  '.cm-md-heading-3': { fontSize: '1.25em', fontWeight: '650', lineHeight: '1.45' },
  '.cm-md-heading-4, .cm-md-heading-5, .cm-md-heading-6': { fontWeight: '650' },
  '.cm-md-link': { color: '#c9b9eb', textDecoration: 'underline', textUnderlineOffset: '2px' },
  '.cm-md-wikilink': { color: '#c9b9eb', textDecoration: 'underline', textUnderlineOffset: '2px' },
  '.cm-md-blockquote': { color: '#c5bdc0', fontStyle: 'italic' },
  '.cm-md-list-preview-marker': {
    display: 'inline-block',
    width: '0.55em',
    color: '#b9b1c9',
    textAlign: 'center'
  },
  '.cm-md-list-preview-marker-ordered': { width: '1.35em', textAlign: 'left' }
}, { dark: true })

export function createMarkdownEditor({ doc, placeholderText, ariaLabel, onChange, onOpenWikiLink }) {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ extensions: [Strikethrough] }),
        livePreview,
        history(),
        markdownShortcuts(),
        wikiLinkNavigation(onOpenWikiLink),
        keymap.of([...defaultKeymap, ...historyKeymap, ...markdownKeymap]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ spellcheck: 'true', 'aria-label': ariaLabel }),
        placeholder(placeholderText),
        editorTheme,
        EditorView.updateListener.of(update => {
          if (update.docChanged) onChange(update.state.doc.toString())
        })
      ]
    })
  })
}
