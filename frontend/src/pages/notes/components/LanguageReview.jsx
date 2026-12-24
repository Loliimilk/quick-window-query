import { collectGrammarTopics } from '../../../features/notes/grammarTopics.js'
import { getNoteTitle } from '../../../features/notes/noteSelectors.js'

export function LanguageReview({ notes, onOpen, t }) {
  const topics = collectGrammarTopics(notes)
  const classified = new Set(topics.flatMap(topic => topic.examples.map(note => note.id)))
  const other = notes.filter(note => note.phrase && !classified.has(note.id))
  const sections = other.length ? [...topics, { id: 'other', label: 'pages.notes.otherPhrases', examples: other }] : topics

  return (
    <div className="notes-language-review">
      {sections.length === 0 && <p>{t('pages.notes.reviewEmpty')}</p>}
      {sections.map(topic => (
        <section key={topic.id}>
          <h2>{t(topic.label)}</h2>
          <ul>
            {topic.examples.map(note => (
              <li key={note.id}>
                <button type="button" onClick={event => onOpen(note.id, event.ctrlKey)}>
                  <strong>{getNoteTitle(note, t)}</strong>
                  {note.translation && <span>{note.translation}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
