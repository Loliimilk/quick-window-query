const EMPTY_MARKDOWN_TEMPLATES = {
  bold: '\\*\\*\\*\\*',
  italic: '\\*\\*',
  strikethrough: '\\~\\~\\~\\~',
  inlineCode: '\\`\\`'
}
const EMPTY_MARK_TEMPLATE_PREFIX = '\\__QWQ_EMPTY_NOTE__'
const EMPTY_MARK_TYPE_BY_KEY = {
  bold: 'bold',
  italic: 'italic',
  strikethrough: 'strike',
  inlineCode: 'code'
}

export function getEmptyMarkdownTemplate(markdown) {
  const legacyMark = Object.entries(EMPTY_MARKDOWN_TEMPLATES)
    .find(([, template]) => template === markdown)?.[0]
  if (legacyMark) return { doc: null, marks: [legacyMark] }

  if (!markdown?.startsWith(EMPTY_MARK_TEMPLATE_PREFIX) || !markdown.endsWith('__')) return null

  try {
    const payload = decodeURIComponent(markdown.slice(EMPTY_MARK_TEMPLATE_PREFIX.length, -2))
    const template = JSON.parse(payload)
    const validMarkKeys = Object.keys(EMPTY_MARK_TYPE_BY_KEY)
    if (template?.doc?.type !== 'doc' || !Array.isArray(template.doc.content)) return null

    return {
      doc: template.doc,
      marks: [...new Set((Array.isArray(template.marks) ? template.marks : [])
        .filter(mark => validMarkKeys.includes(mark)))]
    }
  } catch {
    return null
  }
}

const MARKDOWN_MARKS = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  strike: ['~~', '~~'],
  code: ['`', '`'],
  highlight: ['==', '==']
}

function markdownForLegacyTemplate(template) {
  if (!template) return null
  const markKeys = new Set(Object.keys(MARKDOWN_MARKS))
  const marks = (template.marks ?? [])
    .map(mark => ({ key: mark, type: EMPTY_MARK_TYPE_BY_KEY[mark] }))
    .filter(mark => markKeys.has(mark.type))
    .map(mark => MARKDOWN_MARKS[mark.type])
  const wrapEmpty = () => `${marks.map(([open]) => open).join('')}${[...marks].reverse().map(([, close]) => close).join('')}`

  const renderInline = nodes => (nodes ?? []).map(node => {
    if (node.type !== 'text') return ''
    const text = node.text ?? ''
    return (node.marks ?? []).reduce((value, mark) => {
      const pair = MARKDOWN_MARKS[mark.type]
      return pair ? `${pair[0]}${value}${pair[1]}` : value
    }, text)
  }).join('')

  const renderBlock = node => {
    const inline = renderInline(node.content)
    if (node.type === 'paragraph') return inline || wrapEmpty()
    if (node.type === 'heading') return `${'#'.repeat(Math.max(1, Math.min(6, node.attrs?.level ?? 1)))} ${inline || wrapEmpty()}`
    if (node.type === 'blockquote') return (node.content ?? []).map(renderBlock).join('\n').split('\n').map(line => `> ${line}`).join('\n')
    if (node.type === 'bulletList') return (node.content ?? []).map(item => `- ${renderBlock(item)}`).join('\n')
    if (node.type === 'orderedList') {
      const start = node.attrs?.start ?? 1
      return (node.content ?? []).map((item, index) => `${start + index}. ${renderBlock(item)}`).join('\n')
    }
    if (node.type === 'listItem') return (node.content ?? []).map(renderBlock).join('\n')
    if (node.type === 'codeBlock') return `\`\`\`\n${inline}\n\`\`\``
    if (node.type === 'horizontalRule') return '---'
    return inline
  }

  return template.doc?.content?.map(renderBlock).join('\n') ?? wrapEmpty()
}

export function getEditableMarkdown(markdown) {
  const template = getEmptyMarkdownTemplate(markdown)
  if (!template) return markdown ?? ''

  const legacyMark = Object.entries(EMPTY_MARKDOWN_TEMPLATES)
    .find(([, value]) => value === markdown)?.[0]
  if (legacyMark) return ({ bold: '****', italic: '**', strikethrough: '~~~~', inlineCode: '``' })[legacyMark]

  return markdownForLegacyTemplate(template)
}

export function isEmptyMarkdownTemplate(markdown) {
  const value = typeof markdown === 'string' ? markdown.trim() : ''
  return Object.values(EMPTY_MARKDOWN_TEMPLATES).includes(value)
    || (value.startsWith(EMPTY_MARK_TEMPLATE_PREFIX) && value.endsWith('__'))
}
