import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cachedTranslation, cancelSuperseded, requestTranslation } from '../translationSession.js'

const OCR_SETTLE_MS = 1200

export default function useTextTranslation({ text, model, targetLanguage, style }) {
  const { t } = useTranslation()
  const [stableText, setStableText] = useState('')
  const [response, setResponse] = useState(null)
  const key = text.trim() ? JSON.stringify([targetLanguage, model, style, text]) : null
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
      text, model, target_language: targetLanguage, translation_style: style
    }).then(entry => {
      if (subscribed) setResponse(entry)
    })
    return () => { subscribed = false }
  }, [key, stableText, text, model, targetLanguage, style, current])

  return {
    isTranslating: Boolean(key && !current),
    translation: current?.translation,
    error: current?.error ? t('pages.home.' + current.error) : '',
    retry: () => setResponse(null)
  }
}
