import { history, historyKeymap, defaultKeymap } from '@codemirror/commands'
import { autocompletion } from '@codemirror/autocomplete'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { Autolink, Strikethrough } from '@lezer/markdown'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { editorTheme, completionTheme } from './markdownTheme.js'
import { markdownShortcuts } from './markdownCommands.js'
import { hoveredCodeBlock, markdownMouseSelection, markdownEditorInteractions } from './markdownInteractions.js'
import { createLivePreview } from './markdownLivePreview.js'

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
