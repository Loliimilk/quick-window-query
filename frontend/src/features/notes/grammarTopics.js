import { grammarCategories } from '../../grammar/categories.js'

export function collectGrammarTopics(notes) {
  const topics = new Map()
  for (const note of notes) {
    if (!note.phrase) continue
    const categories = new Set((note.explanations ?? []).map(item => item.category))
    for (const category of categories) {
      if (!Object.hasOwn(grammarCategories, category)) continue
      if (!topics.has(category)) topics.set(category, [])
      topics.get(category).push(note)
    }
  }
  return [...topics].map(([category, examples]) => ({
    id: 'topic:' + category,
    category,
    ...grammarCategories[category],
    examples
  })).sort((a, b) => b.examples.length - a.examples.length || a.id.localeCompare(b.id))
}
