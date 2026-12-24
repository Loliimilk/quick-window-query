import { EditorView } from '@codemirror/view'

export const editorTheme = EditorView.theme({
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

export const completionTheme = EditorView.baseTheme({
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
