import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cachedTranslation, cancelSuperseded, requestTranslation } from '../translationSession.js'

const OCR_SETTLE_MS = 1200

export default function useTextTranslation({ text, model, targetLanguage, sourceLanguage, style, onTranslated }) {
  const { t } = useTranslation()
  const [stableText, setStableText] = useState('')
  const [response, setResponse] = useState(null)
  const key = text.trim() ? JSON.stringify([targetLanguage, model, style, text, sourceLanguage]) : null
  const current = response?.key === key ? response : cachedTranslation(key)

  useEffect(() => {
    const timer = setTimeout(() => setStableText(text), OCR_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [text])

  useEffect(() => {
    if (!key || stableText !== text) return
    cancelSuperseded(key)
    if (current) return

    let subscribed = true
    requestTranslation(key, {
      text, model, source_language: sourceLanguage, target_language: targetLanguage, translation_style: style
    }).then(entry => {
      if (!subscribed) return
      setResponse(entry)
      if (entry.translation) onTranslated?.(text, {
        source: sourceLanguage, target: targetLanguage, translation: entry.translation
      })
    })
    return () => { subscribed = false }
  }, [key, stableText, text, model, targetLanguage, sourceLanguage, style, current, onTranslated])

  return {
    isTranslating: Boolean(key && !current),
    translation: current?.translation,
    error: current?.error ? t('pages.home.' + current.error) : '',
    retry: () => setResponse(null)
  }
}
