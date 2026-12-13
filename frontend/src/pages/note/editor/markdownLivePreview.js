import { history, historyKeymap, defaultKeymap } from '@codemirror/commands'
import { autocompletion } from '@codemirror/autocomplete'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { Autolink, Strikethrough } from '@lezer/markdown'
import { EditorSelection, EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder } from '@codemirror/view'

const inlineNodes = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode'])
const inlineNodeForMarker = {
  '**': 'StrongEmphasis',
  '*': 'Emphasis',
  '~~': 'Strikethrough',
  '`': 'InlineCode'
}
const codeNodeNames = new Set(['InlineCode', 'FencedCode', 'CodeText'])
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

const hoverCodeBlock = StateEffect.define()
const hoveredCodeBlock = StateField.define({
  create: () => null,
  update(value, transaction) {
    let next = value === null || !transaction.docChanged ? value : transaction.changes.mapPos(value)
    for (const effect of transaction.effects) {
      if (effect.is(hoverCodeBlock)) next = effect.value
    }
    return next
  }
})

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

function createLivePreview(getCodeCopyLabels) {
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

function findInlineWrapperAtPosition(state, position, marker) {
  return findInlineWrapperInTree(syntaxTree(state), state.doc, position, marker)
}

export function toggleInlineMarkup(view, marker) {
  const selection = view.state.selection.main
  const doc = view.state.doc
  const tree = syntaxTree(view.state)
  const codeContext = findCodeNodeInRange(tree, selection.from, selection.to)
  if (codeContext && !(marker === '`' && codeContext.name === 'InlineCode')) return true

  const selectedText = doc.sliceString(selection.from, selection.to)
  const wrapper = findInlineWrapperAtPosition(view.state, selection.from, marker)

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

function markdownShortcuts() {
  return keymap.of([
    { key: 'Mod-b', run: view => toggleInlineMarkup(view, '**') },
    { key: 'Mod-i', run: view => toggleInlineMarkup(view, '*') },
    { key: 'Mod-Shift-x', run: view => toggleInlineMarkup(view, '~~') },
    { key: 'Mod-`', run: view => toggleInlineMarkup(view, '`') }
  ])
}

function codeBlockFromLine(line) {
  const blockClass = [...(line?.classList ?? [])].find(name => name.startsWith('cm-md-code-block-id-'))
  if (!blockClass) return null
  const position = Number(blockClass.slice('cm-md-code-block-id-'.length))
  return Number.isInteger(position) ? position : null
}

function positionAtCodeFencePoint(view, fence, event) {
  const lineElement = fence.closest('.cm-line')
  const linePosition = view.posAtDOM(lineElement, 0)
  const approximateLine = view.state.doc.lineAt(linePosition)
  const isFence = line => /^\s*(?:`{3,}|~{3,})/.test(line.text)
  const candidateNumbers = [approximateLine.number, approximateLine.number - 1, approximateLine.number + 1]
    .filter(number => number >= 1 && number <= view.state.doc.lines)
  const line = candidateNumbers
    .map(number => view.state.doc.line(number))
    .filter(isFence)
    .sort((left, right) => Math.abs(left.from - linePosition) - Math.abs(right.from - linePosition))[0]
    ?? approximateLine
  const match = /^(\s*)(`{3,}|~{3,})/.exec(line.text)
  if (!match) return null

  const markerFrom = line.from + match[1].length
  const markerLength = [...match[2]].length
  const bounds = fence.getBoundingClientRect()
  const fraction = bounds.width > 0
    ? Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    : 0
  const offset = Math.round(fraction * markerLength)
  return markerFrom + offset
}

function positionAtHorizontalRulePoint(view, rule, event) {
  const lineElement = rule.closest('.cm-line')
  const linePosition = view.posAtDOM(lineElement, 0)
  const approximateLine = view.state.doc.lineAt(linePosition)
  const isRule = text => /^(\s*)([-*_])(?:\s*\2){2,}\s*$/.test(text)
  const candidateNumbers = [approximateLine.number, approximateLine.number - 1, approximateLine.number + 1]
    .filter(number => number >= 1 && number <= view.state.doc.lines)
  const line = candidateNumbers
    .map(number => view.state.doc.line(number))
    .filter(candidate => isRule(candidate.text))
    .sort((left, right) => Math.abs(left.from - linePosition) - Math.abs(right.from - linePosition))[0]
    ?? approximateLine
  const match = /^(\s*)([-*_])(?:\s*\2){2,}\s*$/.exec(line.text)
  if (!match) return line.from

  const ruleFrom = line.from + match[1].length
  const ruleLength = [...line.text.slice(match[1].length).trimEnd()].length
  const bounds = lineElement.getBoundingClientRect()
  const fraction = bounds.width > 0
    ? Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    : 0
  return ruleFrom + Math.round(fraction * ruleLength)
}

function markdownMouseSelection() {
  return EditorView.mouseSelectionStyle.of((view, event) => {
    if (event.button !== 0) return null
    const marker = event.target.closest?.('.cm-md-list-preview-marker')
    const rule = event.target.closest?.('.cm-line.cm-md-horizontal-rule')
    const fence = event.target.closest?.('.cm-md-code-fence-active')
    const lineElement = (marker ?? rule ?? fence ?? event.target).closest?.('.cm-line')
    if (!marker && !rule && !fence) return null

    const linePosition = view.posAtDOM(lineElement, 0)
    const line = view.state.doc.lineAt(linePosition)
    const prefix = marker
      ? line.text.match(/^\s*(?:>\s*)*(?:[-*+](?:\s+|$)|\d+[.)](?:\s+|$))/)?.[0]
      : null
    const positionAt = currentEvent => {
      if (marker) return line.from + (prefix?.length ?? 0)
      if (rule) return positionAtHorizontalRulePoint(view, rule, currentEvent)
      if (fence) {
        return positionAtCodeFencePoint(view, fence, currentEvent)
          ?? view.posAtDOM(fence, 0)
      }
      return line.from
    }
    const start = positionAt(event)
    return {
      get(currentEvent, extend, multiple) {
        const moved = Math.abs(currentEvent.clientX - event.clientX) > 3
          || Math.abs(currentEvent.clientY - event.clientY) > 3
        const end = moved
          ? (view.posAtCoords({ x: currentEvent.clientX, y: currentEvent.clientY }) ?? start)
          : positionAt(currentEvent)
        const selection = EditorSelection.single(extend ? view.state.selection.main.anchor : start, end)
        return multiple ? view.state.selection.addRange(selection.main) : selection
      },
      update() { return false }
    }
  })
}

function markdownEditorInteractions(onOpenWikiLink) {
  const updateHoveredBlock = (view, target) => {
    const line = target?.closest?.('.cm-line')
    const next = codeBlockFromLine(line)
    if (view.state.field(hoveredCodeBlock) !== next) {
      view.dispatch({ effects: hoverCodeBlock.of(next) })
    }
  }

  return EditorView.domEventHandlers({
    mousedown(event) {
      if (event.button !== 0) return false
      const link = event.target.closest?.('[data-wiki-target], [data-external-link]')
      if (!link) return false
      event.preventDefault()
      event.stopPropagation()
      if (link.dataset.wikiTarget) onOpenWikiLink(link.dataset.wikiTarget, event.ctrlKey)
      const url = link.dataset.externalLink
      if (/^https?:\/\//i.test(url ?? '')) window.open(url, '_blank', 'noopener,noreferrer')
      return true
    },
    pointermove(event, view) {
      updateHoveredBlock(view, event.target)
      return false
    },
    pointerout(event, view) {
      updateHoveredBlock(view, event.relatedTarget)
      return false
    },
    click() { return false }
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
    backgroundColor: 'rgba(130, 111, 176, 0.32) !important'
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#b7a3e2' },
  '.cm-md-syntax-active': { color: '#c9c7c3', fontSize: 'inherit' },
  '.cm-md-strongemphasis': { fontWeight: '700' },
  '.cm-md-emphasis': { fontStyle: 'italic' },
  '.cm-md-strikethrough': { textDecoration: 'line-through', textDecorationColor: 'currentColor' },
  '.cm-md-inlinecode': {
    color: 'var(--notes-ink)',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: '3px'
  },
  '.cm-md-fenced-code': {
    color: 'var(--notes-ink)',
    fontFamily: 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace',
    fontSize: '0.9em',
    lineHeight: '1.55'
  },
  '.cm-md-heading-1': { fontSize: '1.6em', fontWeight: '650', lineHeight: '1.45' },
  '.cm-md-heading-2': { fontSize: '1.4em', fontWeight: '650', lineHeight: '1.45' },
  '.cm-md-heading-3': { fontSize: '1.25em', fontWeight: '650', lineHeight: '1.45' },
  '.cm-md-heading-4, .cm-md-heading-5, .cm-md-heading-6': { fontWeight: '650' },
  '.cm-md-link, .cm-md-wikilink': { color: '#c9b9eb', textDecoration: 'none' },
  '.cm-md-link:hover, .cm-md-wikilink:hover': { textDecoration: 'underline', textUnderlineOffset: '2px' },
  '.cm-md-link[data-external-link], .cm-md-wikilink[data-wiki-target]': { cursor: 'pointer' },
  '.cm-md-link[data-external-link]::after': {
    content: '""',
    display: 'inline-block',
    width: '0.72em',
    height: '0.72em',
    marginInlineStart: '0.18em',
    verticalAlign: '0.04em',
    backgroundColor: '#b5a0d4',
    mask: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 16 16%27 fill=%27none%27 stroke=%27%23000%27 stroke-width=%271.5%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Cpath d=%27M9 2h5v5M14 2 7 9%27/%3E%3Cpath d=%27M12 9v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4%27/%3E%3C/svg%3E") center / contain no-repeat',
    WebkitMask: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 16 16%27 fill=%27none%27 stroke=%27%23000%27 stroke-width=%271.5%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Cpath d=%27M9 2h5v5M14 2 7 9%27/%3E%3Cpath d=%27M12 9v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h4%27/%3E%3C/svg%3E") center / contain no-repeat'
  },
  '.cm-line.cm-md-blockquote': { borderInlineStart: '2px solid #a477f5', paddingInlineStart: '0.65em' },
  '.cm-md-list-preview-marker': {
    display: 'inline-block',
    width: '0.55em',
    color: '#b9b1c9',
    textAlign: 'center'
  },
}, { dark: true })

const completionTheme = EditorView.baseTheme({
  '.cm-tooltip.cm-tooltip-autocomplete': {
    boxSizing: 'border-box',
    width: 'min(30rem, calc(100vw - 40px))',
    maxWidth: 'min(30rem, calc(100vw - 40px))',
    padding: '4px',
    border: '1px solid #454545',
    borderRadius: '8px',
    backgroundColor: '#252525',
    color: '#dedede',
    boxShadow: '0 6px 16px #0005'
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul[role="listbox"]': {
    boxSizing: 'border-box',
    width: '100%',
    minWidth: '0',
    maxWidth: 'none',
    height: 'auto',
    maxHeight: 'min(15rem, 45vh)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    fontSize: '15px',
    lineHeight: '1.45',
    scrollbarWidth: 'thin',
    scrollbarColor: '#555 #252525'
  },
  '.cm-tooltip.cm-tooltip-autocomplete .cm-completionIcon:empty': {
    display: 'none'
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul[role="listbox"] > li': {
    padding: '4px 16px 4px 8px',
    borderRadius: '5px',
    lineHeight: '1.35'
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul[role="listbox"] > li[aria-selected]': {
    backgroundColor: '#373737',
    color: '#f0f0f0'
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul[role="listbox"] > li:hover': {
    backgroundColor: '#373737',
    color: '#f0f0f0'
  },
  '.cm-tooltip.cm-tooltip-autocomplete .cm-completionMatchedText': {
    textDecoration: 'none',
    fontWeight: '600'
  }
})

export function createMarkdownEditor({
  doc,
  placeholderText,
  ariaLabel,
  onChange,
  onOpenWikiLink,
  getWikiTitles,
  getCodeCopyLabels = () => ({ copy: 'Copy code', copied: 'Code copied', failed: 'Could not copy code' })
}) {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ extensions: [Strikethrough, Autolink] }),
        autocompletion({ selectOnOpen: false, override: [context => {
          const match = context.matchBefore(/\[\[[^[\]|\n]*/)
          if (!match) return null
          for (let node = syntaxTree(context.state).resolveInner(match.from, 1); node; node = node.parent) {
            if (node.name === 'FencedCode' || node.name === 'InlineCode') return null
          }
          const line = context.state.doc.lineAt(context.pos)
          const suffix = context.state.sliceDoc(context.pos, line.to)
          const rest = /^[^[\]|]*\]\]/.exec(suffix)?.[0] ?? ''
          return {
            from: match.from + 2,
            options: getWikiTitles().map(label => ({
              label,
              apply: (view, _completion, from, to) => {
                const insert = label + ']]'
                view.dispatch({ changes: { from, to: to + rest.length, insert }, selection: { anchor: from + insert.length } })
              }
            }))
          }
        }] }),
        completionTheme,
        hoveredCodeBlock,
        createLivePreview(getCodeCopyLabels),
        history(),
        markdownShortcuts(),
        markdownMouseSelection(),
        markdownEditorInteractions(onOpenWikiLink),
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
