import { EditorSelection, StateEffect, StateField } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

const hoverCodeBlock = StateEffect.define()
export const hoveredCodeBlock = StateField.define({
  create: () => null,
  update(value, transaction) {
    let next = value === null || !transaction.docChanged ? value : transaction.changes.mapPos(value)
    for (const effect of transaction.effects) {
      if (effect.is(hoverCodeBlock)) next = effect.value
    }
    return next
  }
})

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

export function markdownMouseSelection() {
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

export function markdownEditorInteractions(onOpenWikiLink) {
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
