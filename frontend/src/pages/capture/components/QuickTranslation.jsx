import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { readQuickPair, rememberQuickPair } from '../quickPair.js'
import useTextTranslation from '../hooks/useTextTranslation.js'
import useTranslationHistory from '../hooks/useTranslationHistory.js'
import { TranslationResult, TranslationHistory } from './TranslationHistory.jsx'
import CaptureButton from './CaptureButton.jsx'
import LanguagePicker from './LanguagePicker.jsx'
import './QuickTranslation.css'

export default function QuickTranslation({ home, model, capture, draft, setDraft, onNote }) {
  const { t } = useTranslation()
  const saved = draft?.home === home ? draft : null
  const [initialPair] = useState(() => readQuickPair(home))
  const { source, target } = saved ?? initialPair
  const { isCapturing, isProcessing, recognizedText } = capture
  const live = isCapturing || isProcessing
  const text = live ? recognizedText : draft?.text ?? recognizedText
  const restored = !live && saved?.restored
  const history = useTranslationHistory()
  const { translation, isTranslating, error, retry } = useTextTranslation({
    text: restored ? '' : text, model, sourceLanguage: source, targetLanguage: target,
    style: 'auto', onTranslated: history.save
  })
  const result = restored || (translation && { translation, source, target })

  function restore(row) {
    changePair({ home, source: row.source, target: row.target, text: row.text, restored: row })
  }

  function edit(value) {
    setDraft({ home, source, target, text: value })
  }

  function changePair(next) {
    setDraft(next)
    rememberQuickPair(next)
  }

  function select(from, to) {
    changePair({ home, source: from, target: to, text: draft?.text })
  }

  function swap() {
    changePair({ home, source: target, target: source,
      text: live ? null : saved?.original ?? result?.translation ?? text,
      original: live ? null : text })
  }

  return (
    <div className="capture-reading quick-translation">
      <div className="ocr-text">
        <div className="ocr-toolbar">
          <LanguagePicker source={source} target={target} onSelect={select} onSwap={swap} />
          <CaptureButton capture={capture} onStarted={() => edit(null)} />
        </div>
        <div className="quick-entry">
          <textarea aria-label={t('quick.text')} dir="auto"
            placeholder={live
              ? t(capture.hasBounds ? 'pages.home.waitingForOCR' : 'pages.home.waitingForBounds')
              : t('quick.placeholder')}
            readOnly={live} value={text} onChange={event => edit(event.target.value)} />
          {text && !live && (
            <button type="button" className="quick-clear" title={t('quick.clear')} aria-label={t('quick.clear')}
              onClick={event => {
                event.currentTarget.previousElementSibling.focus()
                edit('')
              }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6" /></svg>
            </button>
          )}
        </div>
      </div>
      {text.trim() && (
        <section className="quick-output" aria-live="polite">
          {isTranslating && <p role="status">{t('pages.home.translating')}</p>}
          {error && <p role="alert">{error} <button type="button" onClick={retry}>{t('pages.home.retryTranslation')}</button></p>}
          {result && <TranslationResult key={JSON.stringify([source, target, text])} data={result} text={text} onNote={onNote} />}
        </section>
      )}
      <TranslationHistory history={history} restore={restore} live={live} onNote={onNote} />
    </div>
  )
}
