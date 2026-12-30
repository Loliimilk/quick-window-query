import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import './TranslationHistory.css'

const icons = {
  speak: 'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12',
  stop: 'M6 6h12v12H6z',
  copy: 'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2ZM16 5q0-2-2-2H5q-2 0-2 2v9q0 2 2 2',
  note: 'M13 4H5q-2 0-2 2v13q0 2 2 2h13q2 0 2-2v-8 M9 15l1-4 9-9 3 3-9 9z',
  star: 'm12 2 3.1 6.4 7 1-5.1 5 .9 7-5.9-3.3-6.2 3.3 1.1-7-5-5 7-1z',
  saved: 'm4 12 5 5L20 6',
  remove: 'M6 6l12 12M6 18 18 6',
}

function Action({ name, onClick, pressed }) {
  const { t } = useTranslation()
  const label = t('quick.' + (pressed ? 'unstar' : name))
  return <button type="button" className="translation-action" aria-pressed={pressed} title={label} aria-label={label} onClick={onClick}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
  </button>
}

export function TranslationResult({ text, data, onNote }) {
  const { t } = useTranslation()
  const [playing, setPlaying] = useState(false)
  const [message, setMessage] = useState('')
  const { translation, target } = data

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 2400)
    return () => clearTimeout(timer)
  }, [message])

  useEffect(() => {
    if (!playing) return
    const speech = window.speechSynthesis
    const voice = speech?.getVoices().find(v => v.localService && v.lang.split(/[-_]/)[0] === target)
    if (!voice) {
      const timer = setTimeout(() => { setMessage('noVoice'); setPlaying(false) }, 0)
      return () => clearTimeout(timer)
    }
    const audio = new SpeechSynthesisUtterance(translation)
    audio.lang = voice.lang
    audio.voice = voice
    audio.onend = () => setPlaying(false)
    audio.onerror = () => { setMessage('noVoice'); setPlaying(false) }
    speech.speak(audio)
    return () => {
      audio.onend = audio.onerror = null
      speech.cancel()
    }
  }, [playing, target, translation])

  async function copy() {
    try {
      await navigator.clipboard.writeText(translation)
      setMessage('saved')
    } catch { setMessage('copyError') }
  }

  return <>
    <p className="quick-result" dir="auto" lang={target}>{translation}</p>
    <div className="translation-tools">
      <Action name={playing ? 'stop' : 'speak'} onClick={() => setPlaying(!playing)} />
      <span role="status">{message && t('quick.' + message)}</span>
      <Action name="copy" onClick={copy} />
      <Action name="note" onClick={() => saveNote(text, data, onNote)} />
    </div>
  </>
}

async function saveNote(text, { translation, source, target }, onNote) {
  const bytes = new TextEncoder().encode(JSON.stringify([text, translation]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const id = 'translation-' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('')
  onNote({ id, parts: [{ text }], translation, sourceLanguage: source, targetLanguage: target, constructions: [] })
}

function HistoryRow({ row, history, live, restore, onNote }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(''), 1800)
    return () => clearTimeout(timer)
  }, [status])

  async function copy() {
    try {
      await navigator.clipboard.writeText(row.translation)
      setStatus('saved')
    } catch { setStatus('copyError') }
  }

  return <div className="translation-row">
    <button type="button" className="translation-restore" disabled={live} onClick={() => restore(row)}>
      <span dir="auto">{row.text}</span>
      <b dir="auto">{row.translation}</b>
    </button>
    <div className="history-actions">
      <Action name={status === 'saved' ? 'saved' : 'copy'} onClick={copy} />
      <Action name="note" onClick={() => saveNote(row.text, row, onNote)} />
      <Action name="star" pressed={Boolean(row.favorite)} onClick={() => history.toggleFavorite(row.id)} />
      {!row.favorite && <Action name="remove" onClick={() => history.remove(row.id)} />}
    </div>
    {status === 'copyError' && <span role="alert">{t('quick.copyError')}</span>}
  </div>
}

export function TranslationHistory({ history, restore, live, onNote }) {
  const { t } = useTranslation()
  const [confirm, setConfirm] = useState(false)
  const [favorites, setFavorites] = useState(false)
  const { rows, error } = history
  const visible = favorites ? rows.filter(row => row.favorite) : rows
  if (!rows.length && !error) return null
  return <section className="translation-history">
    <header>
      <div className="history-tabs" role="group" aria-label={t('quick.history')}>
        <button type="button" aria-pressed={!favorites} onClick={() => setFavorites(false)}>
          {t('quick.history')}
        </button>
        <button type="button" aria-pressed={favorites} onClick={() => {
          setConfirm(false)
          setFavorites(true)
        }}>{t('quick.favorites')}</button>
      </div>
      {!favorites && rows.some(row => !row.favorite) && <>
        {confirm && <button type="button" onClick={() => setConfirm(false)}>{t('quick.cancel')}</button>}
        <button type="button" onClick={() => {
          if (confirm) history.remove()
          setConfirm(!confirm)
        }}>{t(confirm ? 'quick.deleteAll' : 'quick.clear')}</button>
      </>}
    </header>
    {error && <p role="alert">{t('quick.historyError')}</p>}
    {favorites && !visible.length && !error && (
      <p className="history-empty">{t('quick.noFavorites')}</p>
    )}
    {visible.map(row => <HistoryRow key={row.id} row={row} history={history} restore={restore}
      live={live} onNote={onNote} />)}
  </section>
}
