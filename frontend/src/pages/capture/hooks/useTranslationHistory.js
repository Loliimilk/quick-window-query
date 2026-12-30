import { useCallback, useEffect, useState } from 'react'

const key = 'qwq.translationHistory.v1'

function read() {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(rows) && rows.every(row => row && Number.isFinite(row.time) &&
      ['id', 'text', 'translation', 'source', 'target'].every(field => typeof row[field] === 'string'))) {
      return { rows, error: false }
    }
  } catch { /* Leave unreadable history untouched. */ }
  return { rows: [], error: true }
}

function update(change) {
  const state = read()
  if (state.error) return state
  const rows = change(state.rows)
  try {
    if (rows.length) localStorage.setItem(key, JSON.stringify(rows))
    else localStorage.removeItem(key)
    return { rows, error: false }
  } catch {
    return { ...state, error: true }
  }
}

function trim(rows) {
  let recent = 0
  return rows.filter(row => row.favorite || ++recent <= 50)
}

function record(text, data) {
  return update(rows => {
    const same = row => row.source === data.source && row.target === data.target &&
      row.text === text && row.translation === data.translation
    const existing = rows.find(same)
    const row = { text, translation: data.translation, source: data.source, target: data.target,
      time: Date.now(), id: existing?.id ?? crypto.randomUUID(), favorite: Boolean(existing?.favorite) }
    return trim([row, ...rows.filter(item => !same(item))])
  })
}

export default function useTranslationHistory() {
  const [history, setHistory] = useState(read)

  const save = useCallback((text, data) => {
    if (!data?.source || data.source === data.target || data.source === 'und') return
    const result = record(text, data)
    setHistory(result)
  }, [])

  useEffect(() => {
    function refresh(event) {
      if (!event.key || event.key === key) setHistory(read())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function remove(id) {
    setHistory(update(rows => rows.filter(row => row.favorite || (id && row.id !== id))))
  }

  function toggleFavorite(id) {
    setHistory(update(rows => {
      const row = rows.find(item => item.id === id)
      if (!row) return rows
      if (row.favorite) return trim([{ ...row, favorite: false }, ...rows.filter(item => item.id !== id)])
      return rows.map(item => item.id === id ? { ...item, favorite: true } : item)
    }))
  }

  return { ...history, save, remove, toggleFavorite }
}
