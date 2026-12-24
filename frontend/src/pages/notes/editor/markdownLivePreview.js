import { syntaxTree } from '@codemirror/language'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import { hoveredCodeBlock } from './markdownInteractions.js'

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
    marker.textContent = '•'
    return marker
  }

  ignoreEvent() {
    return false
  }
}

class CodeCopyButtonWidget extends WidgetType {
  constructor(code, labels) {
    super()
    this.code = code
    this.labels = labels
  }

  eq(other) {
    return this.code === other.code
      && this.labels.copy === other.labels.copy
      && this.labels.copied === other.labels.copied
      && this.labels.failed === other.labels.failed
  }

  toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-md-code-copy-button'
    button.setAttribute('aria-label', this.labels.copy)
    button.title = this.labels.copy
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"></rect><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h1"></path></svg>'

    const keepEditorSelection = event => {
      event.preventDefault()
      event.stopPropagation()
    }
    button.addEventListener('pointerdown', keepEditorSelection)
    button.addEventListener('mousedown', keepEditorSelection)
    button.addEventListener('click', async event => {
      keepEditorSelection(event)
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
        await navigator.clipboard.writeText(this.code)
        button.classList.add('is-copied')
        button.setAttribute('aria-label', this.labels.copied)
        button.title = this.labels.copied
      } catch {
        button.setAttribute('aria-label', this.labels.failed)
        button.title = this.labels.failed
      }
    })

    return button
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

function selectionTouchesSyntax(view, from, to) {
  return view.state.selection.ranges.some(range => range.empty
    ? range.head >= from && range.head < to
    : range.from < to && range.to > from)
}

function buildLivePreviewDecorations(view, getCodeCopyLabels) {
  const decorations = []
  const replacements = []
  const ignoredWikiRanges = []
  const doc = view.state.doc
  const cursor = syntaxTree(view.state).cursor()
  const hoveredBlock = view.state.field(hoveredCodeBlock)
  const replaceSyntax = (from, to, widget) => {
    const range = Decoration.replace(widget ? { widget } : {}).range(from, to)
    decorations.push(range)
    replacements.push(range)
  }

  const visit = ancestors => {
    do {
      const node = { name: cursor.name, from: cursor.from, to: cursor.to, syntaxNode: cursor.node }
      const chain = [...ancestors, node]

      if (node.name === 'InlineCode' || node.name === 'FencedCode') {
        ignoredWikiRanges.push({ from: node.from, to: node.to })
      }

      if (inlineNodes.has(node.name)) {
        let contentFrom
        let contentTo
        if (node.name === 'InlineCode') {
          const codeMarks = cursor.node.getChildren('CodeMark')
          contentFrom = codeMarks.length > 1 ? codeMarks[0].to : node.from + 1
          contentTo = codeMarks.length > 1 ? codeMarks.at(-1).from : node.to - 1
        } else {
          const markerLength = node.name === 'StrongEmphasis' || node.name === 'Strikethrough' ? 2 : 1
          contentFrom = node.from + markerLength
          contentTo = node.to - markerLength
        }
        if (contentFrom < contentTo) {
          decorations.push(Decoration.mark({ class: `cm-md-${node.name.toLowerCase()}` }).range(contentFrom, contentTo))
        }
      } else if (/^ATXHeading[1-6]$/.test(node.name)) {
        decorations.push(Decoration.mark({ class: `cm-md-heading cm-md-heading-${node.name.slice(-1)}` }).range(node.from, node.to))
      } else if (node.name === 'FencedCode') {
        const fenceMarks = node.syntaxNode.getChildren('CodeMark')
        const isFenceActive = hoveredBlock === node.from
          || (view.hasFocus && selectionTouches(view, node.from, node.to))
        const blockClass = `cm-md-code-block-id-${node.from}`
        const firstLine = doc.lineAt(node.from)
        const isClosed = fenceMarks.length > 1
        const closingLine = isClosed ? doc.lineAt(fenceMarks.at(-1).from) : null
        const lastLine = closingLine ?? doc.lineAt(Math.max(node.from, node.to - 1))
        const codeStartLine = firstLine.number + 1
        const codeEndLine = isClosed ? lastLine.number - 1 : lastLine.number
        const hasCodeLines = codeStartLine <= codeEndLine
        const hasCodeText = cursor.node.getChildren('CodeText').length > 0
        const visibleClass = isFenceActive ? ' cm-md-code-fence-visible-line' : ''
        const openLineClass = hasCodeText
          ? 'cm-md-code-fence-line'
          : `cm-md-code-empty-line${isClosed ? ' cm-md-code-empty-closed' : ''}`
        decorations.push(Decoration.line({
          class: `${openLineClass} cm-md-code-fence-open ${blockClass}${visibleClass}`
        }).range(firstLine.from))
        if (closingLine && closingLine.number !== firstLine.number) {
          decorations.push(Decoration.line({
            class: `cm-md-code-fence-line cm-md-code-fence-close ${blockClass}${visibleClass}`
          }).range(lastLine.from))
        }
        const code = hasCodeLines
          ? doc.sliceString(doc.line(codeStartLine).from, doc.line(codeEndLine).to)
          : ''
        decorations.push(Decoration.widget({
          widget: new CodeCopyButtonWidget(code, getCodeCopyLabels()),
          side: 1
        }).range(firstLine.to))
        decorations.push(Decoration.mark({ class: 'cm-md-fenced-code' }).range(node.from, node.to))
      } else if (node.name === 'CodeText' && chain.some(ancestor => ancestor.name === 'FencedCode')) {
        const firstLine = doc.lineAt(node.from)
        const lastLine = doc.lineAt(Math.max(node.from, node.to - 1))
        const fencedCode = [...chain].reverse().find(ancestor => ancestor.name === 'FencedCode')
        const blockClass = `cm-md-code-block-id-${fencedCode.from}`
        const isFenceActive = hoveredBlock === fencedCode.from
          || (view.hasFocus && selectionTouches(view, fencedCode.from, fencedCode.to))

        for (let lineNumber = firstLine.number; lineNumber <= lastLine.number; lineNumber += 1) {
          const line = doc.line(lineNumber)
          const classes = ['cm-md-code-block-line', blockClass]
          if (lineNumber === firstLine.number) classes.push('cm-md-code-block-start')
          if (lineNumber === lastLine.number) classes.push('cm-md-code-block-end')
          if (isFenceActive) classes.push('cm-md-code-source-active')
          decorations.push(Decoration.line({ class: classes.join(' ') }).range(line.from))
        }
      } else if (node.name === 'HorizontalRule') {
        const isActive = view.hasFocus && selectionTouches(view, node.from, node.to)
        if (!isActive) {
          const line = doc.lineAt(node.from)
          decorations.push(Decoration.line({ class: 'cm-md-horizontal-rule' }).range(line.from))
          replaceSyntax(node.from, node.to)
        }
      } else if (node.name === 'URL' && !chain.some(parent => parent.name === 'Link' || parent.name === 'Image')) {
        const url = doc.sliceString(node.from, node.to)
        if (/^https?:\/\//i.test(url)) decorations.push(Decoration.mark({
          class: 'cm-md-link',
          attributes: { 'data-external-link': url }
        }).range(node.from, node.to))
      } else if (node.name === 'Link') {
        const linkMarks = cursor.node.getChildren('LinkMark')
        if (linkMarks.length > 1 && linkMarks[0].to < linkMarks[1].from) {
          const url = cursor.node.getChildren('URL').find(item => item.from >= linkMarks[1].to)
          decorations.push(Decoration.mark({
            class: 'cm-md-link',
            attributes: url ? { 'data-external-link': doc.sliceString(url.from, url.to) } : {}
          }).range(linkMarks[0].to, linkMarks[1].from))
        }
      }

      if (node.name === 'Blockquote' && !chain.slice(0, -1).some(parent => parent.name === 'Blockquote')) {
        const first = doc.lineAt(node.from).number
        const last = doc.lineAt(node.to - 1).number
        for (let number = first; number <= last; number += 1) {
          decorations.push(Decoration.line({ class: 'cm-md-blockquote' }).range(doc.line(number).from))
        }
      }

      const linkParent = chain.at(-2)
      const linkLabelEnd = linkParent?.name === 'Link'
        ? linkParent.syntaxNode.getChildren('LinkMark')[1]?.from
        : undefined
      const isLinkLabelUrl = node.name === 'URL' && linkLabelEnd !== undefined && node.to <= linkLabelEnd
      if (hiddenSyntaxNodes.has(node.name) && !isLinkLabelUrl) {
        const listMarker = node.name === 'ListMark' ? doc.sliceString(node.from, node.to) : ''
        const isOrderedMarker = /^\d+[.)]$/.test(listMarker)
        const semanticParent = [...chain.slice(0, -1)].reverse().find(item =>
          inlineNodes.has(item.name)
          || /^ATXHeading[1-6]$/.test(item.name)
          || ['Blockquote', 'ListItem', 'FencedCode', 'Link'].includes(item.name)
        )
        if (semanticParent && !isOrderedMarker) {
          const isFencedCodeSyntax = semanticParent.name === 'FencedCode'
          const isActive = (isFencedCodeSyntax && hoveredBlock === semanticParent.from)
            || (view.hasFocus && (node.name === 'ListMark'
              ? selectionTouchesSyntax(view, node.from, node.to)
              : selectionTouches(view, semanticParent.from, semanticParent.to)))
          const codeSyntaxClass = node.name === 'CodeMark' && isFencedCodeSyntax
            ? ' cm-md-code-fence'
            : node.name === 'CodeInfo' && isFencedCodeSyntax ? ' cm-md-code-info' : ''
          const activeCodeSyntaxClass = isActive && codeSyntaxClass
            ? `${codeSyntaxClass}${node.name === 'CodeMark' ? ' cm-md-code-fence-active' : ' cm-md-code-info-active'}`
            : codeSyntaxClass
          if (isActive) {
            decorations.push(Decoration.mark({
              class: `cm-md-syntax-active${activeCodeSyntaxClass}`
            }).range(node.from, node.to))
          } else {
            replaceSyntax(node.from, node.to,
              node.name === 'ListMark' ? new ListMarkerWidget(listMarker) : undefined)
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
        decorations.push(Decoration.mark({
          class: 'cm-md-wikilink',
          attributes: { 'data-wiki-target': target.trim() }
        }).range(labelFrom, labelTo))
      }

      const markSyntax = (syntaxFrom, syntaxTo) => {
        const active = view.hasFocus && selectionTouches(view, from, to)
        if (active) {
          decorations.push(Decoration.mark({ class: 'cm-md-syntax-active' }).range(syntaxFrom, syntaxTo))
        } else {
          replaceSyntax(syntaxFrom, syntaxTo)
        }
      }
      if (alias !== undefined && from + 2 < labelFrom) {
        markSyntax(from + 2, labelFrom)
      }
      markSyntax(from, from + 2)
      markSyntax(to - 2, to)
    }
  }

  return {
    decorations: Decoration.set(decorations, true),
    replacements: Decoration.set(replacements, true)
  }
}

export function createLivePreview(getCodeCopyLabels) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      const preview = buildLivePreviewDecorations(view, getCodeCopyLabels)
      this.decorations = preview.decorations
      this.replacements = preview.replacements
    }

    update(update) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged
        || update.transactions.some(transaction => transaction.effects.length)) {
        const preview = buildLivePreviewDecorations(update.view, getCodeCopyLabels)
        this.decorations = preview.decorations
        this.replacements = preview.replacements
      }
    }
  }, {
    decorations: value => value.decorations,
    provide: plugin => EditorView.atomicRanges.of(view => view.plugin(plugin)?.replacements ?? Decoration.none)
  })
}
