import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import notesIcon from '../../../assets/notes.svg'
import { getGrammarCategory } from '../../../grammar/categories.js'

function Highlight({ text, color, category, isHovered, onEnter, onLeave }) {
  return (
    <span
      className={`colored ${isHovered ? 'hovered' : ''}`}
      data-category={category}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      style={{ '--accent-color': color }}
    >
      {text}
    </span>
  )
}

export default function SentenceBlock({ sentence, onAddPhraseToNotes }) {
  const { t } = useTranslation()
  const [hoveredId, setHoveredId] = useState(null)

  const partData = {}

  for (const construction of sentence.constructions) {
    const meta = getGrammarCategory(construction.category)

    for (const ref of construction.refs) {
      if (!partData[ref]) {
        partData[ref] = {
          id: construction.id,
          color: meta.color,
          category: construction.category
        }
      }
    }
  }

  return (
    <div className="explanation">
      <div className="sentences">
        <p className="sentence">
          {sentence.parts.map((part, i) => {
            const highlight = partData[i]

            if (!highlight) {
              return <span key={i}>{part.text}</span>
            }

            return (
              <Highlight
                key={i}
                text={part.text}
                color={highlight.color}
                category={highlight.category}
                isHovered={hoveredId === highlight.id}
                onEnter={() => setHoveredId(highlight.id)}
                onLeave={() => setHoveredId(null)}
              />
            )
          })}
        </p>

        <p className="sentence-translation">{sentence.translation}</p>

        <button
          type="button"
          className="add-dictionary"
          onClick={() => onAddPhraseToNotes?.(sentence)}
          aria-label={t('pages.home.addNote')}
          title={t('pages.home.addNote')}
        >
          <img src={notesIcon} alt={t('common.note')} className="img-button-add" />
        </button>
      </div>

      <div className="grammars">
        {sentence.constructions.map(construction => {
          const meta = getGrammarCategory(construction.category)
          const isHovered = hoveredId === construction.id

          return (
            <div
              key={construction.id}
              className={`grammar-item ${isHovered ? 'active' : ''}`}
              onMouseEnter={() => setHoveredId(construction.id)}
              onMouseLeave={() => setHoveredId(null)}
              style={{ '--accent-color': meta.color }}
            >
              <p className="category-title">{t(meta.label)}</p>
              <p className="grammar-desc">{construction.description}</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
