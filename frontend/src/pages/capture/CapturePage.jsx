import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import './CapturePage.css'
import data from './phrase.json'
import noteIcon from '../../assets/note.svg'
import captureIcon from '../../assets/capture.svg'
import { getGrammarCategory } from '../../grammar/categories.js'
import { localLlmModels, modelDisplayName } from '../../features/settings/modelCatalog.js'
import { readModelCache } from '../../features/settings/hardwareCache.js'
import { requestModelInventory } from '../settings/hooks/useModelInventory.js'
import { preferredInstalledModel, readSettings, writeSettings } from '../../features/settings/settingsStore.js'

const translationCache = new Map()
const translationRequests = new Map()
const MAX_TRANSLATION_CACHE_ENTRIES = 12

function rememberTranslation(entry) {
  translationCache.delete(entry.key)
  translationCache.set(entry.key, entry)
  if (translationCache.size > MAX_TRANSLATION_CACHE_ENTRIES) {
    translationCache.delete(translationCache.keys().next().value)
  }
}

function cancelOtherTranslations(key) {
  for (const [pendingKey, request] of translationRequests) {
    if (pendingKey === key) continue
    translationRequests.delete(pendingKey)
    request.controller.abort()
  }
}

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

function SentenceBlock({ sentence, onAddPhraseToNotes }) {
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
          <img src={noteIcon} alt={t('common.note')} className="img-button-add" />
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

const styles = ['auto', 'academic', 'literary', 'conversational']

function CaptureChoice({ label, value, options, onChange, model = false }) {
  const menu = useRef(null)
  const close = () => {
    menu.current.open = false
    menu.current.querySelector('summary').focus()
  }

  return (
    <details className="capture-style-menu" ref={menu}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
      }}
      onKeyDown={event => { if (event.key === 'Escape') close() }}>
      <summary className="capture-style-choice">
        {label}
        <span aria-hidden="true" className="capture-style-dot">·</span>
        <span className="capture-style-current">{options.find(item => item.value === value)?.label}</span>
      </summary>
      <div className="capture-style-options">
        {options.map(item => (
          <button type="button" key={item.value} disabled={item.disabled}
            aria-pressed={item.value === value && !item.disabled}
            onClick={() => {
              close()
              if (value !== item.value) onChange(item.value)
            }}>
            <span className={model ? 'capture-model-option-label' : undefined}>{item.label}</span>
          </button>
        ))}
      </div>
    </details>
  )
}

function CapturePage({ onAddPhraseToNotes }) {
  const { t } = useTranslation()
  const [isOn, setIsOn] = useState(false)
  const [isCapturing, setIsCapturing] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [ocrResult, setOcrResult] = useState(null)
  const [serviceError, setServiceError] = useState('')
  const [hasBounds, setHasBounds] = useState(false)
  const captureControlTouched = useRef(false)
  const captureStartedByPage = useRef(false)

  useEffect(() => () => {
    if (!captureStartedByPage.current) return
    captureStartedByPage.current = false
    void fetch('/api/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false })
    }).catch(() => {})
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/capture')
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then(state => {
        if (!cancelled && !captureControlTouched.current) {
          setIsCapturing(Boolean(state.active))
          setIsProcessing(Boolean(state.processing))
          setHasBounds(Boolean(state.bounds_ready))
          if (state.last_error) {
            setServiceError(`${t('pages.home.ocrError')}: ${state.last_error}`)
          }
        }
      })
      .catch(() => {})
    fetch('/api/ocr-result', { cache: 'no-store' })
      .then(response => {
        if (response.status === 204) return null
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then(result => {
        if (!cancelled && !captureControlTouched.current && result) {
          setOcrResult(result)
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [t])

  useEffect(() => {
    if (!isCapturing && !isProcessing) return undefined

    let cancelled = false
    let timer
    const pollResult = async () => {
      try {
        const [resultResponse, stateResponse] = await Promise.all([
          fetch('/api/ocr-result', { cache: 'no-store' }),
          fetch('/api/capture', { cache: 'no-store' })
        ])
        if (stateResponse.status !== 200) {
          throw new Error(`Capture API returned HTTP ${stateResponse.status}`)
        }
        const state = await stateResponse.json()
        let finalResultResponse = resultResponse
        if (!state.active && !state.processing && resultResponse.status === 204) {
          finalResultResponse = await fetch('/api/ocr-result', { cache: 'no-store' })
        }
        if (finalResultResponse.status === 200) {
          const result = await finalResultResponse.json()
          if (!cancelled) setOcrResult(result)
        } else if (finalResultResponse.status !== 204) {
          throw new Error(`OCR API returned HTTP ${finalResultResponse.status}`)
        }
        if (!cancelled) {
          if (Boolean(state.active) !== isCapturing) {
            setIsCapturing(Boolean(state.active))
          }
          setIsProcessing(Boolean(state.processing))
          setHasBounds(Boolean(state.bounds_ready))
          if (state.last_error) {
            setServiceError(`${t('pages.home.ocrError')}: ${state.last_error}`)
          } else {
            setServiceError('')
          }
        }
      } catch {
        if (!cancelled) setServiceError(t('pages.home.backendError'))
      } finally {
        if (!cancelled) timer = window.setTimeout(pollResult, 750)
      }
    }

    void pollResult()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isCapturing, isProcessing, t])

  const toggleCapture = async () => {
    captureControlTouched.current = true
    const active = !isCapturing
    setIsBusy(true)
    setServiceError('')
    try {
      const response = await fetch('/api/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active })
      })
      if (response.status === 409) {
        throw new Error(t('pages.home.captureBusy'))
      }
      if (!response.ok) throw new Error(t('pages.home.backendError'))
      const state = await response.json()
      captureStartedByPage.current = Boolean(active && state.active)
      if (!active) {
        const resultResponse = await fetch('/api/ocr-result', { cache: 'no-store' })
        if (resultResponse.status === 200) {
          setOcrResult(await resultResponse.json())
        } else if (resultResponse.status !== 204) {
          throw new Error(`OCR API returned HTTP ${resultResponse.status}`)
        }
      }
      setIsCapturing(Boolean(state.active))
      setIsProcessing(Boolean(state.processing))
      setHasBounds(Boolean(state.bounds_ready))
      setServiceError(
        state.last_error
          ? `${t('pages.home.ocrError')}: ${state.last_error}`
          : ''
      )
      if (state.active) {
        setOcrResult(null)
        setIsOn(false)
      }
    } catch (error) {
      setServiceError(error instanceof Error ? error.message : t('pages.home.backendError'))
    } finally {
      setIsBusy(false)
    }
  }

  const showSample = !isCapturing && !isProcessing && !ocrResult
  const recognizedText = ocrResult
    ? (ocrResult.lines?.length ? ocrResult.lines.join('\n') : ocrResult.text || '')
    : ''
  const [settings, setSettings] = useState(readSettings)
  const { localLlmModel, targetLanguage } = settings
  const [translationStyle, setTranslationStyle] = useState('auto')
  const [installed, setInstalled] = useState(() => readModelCache()?.filter(item => item.available).map(item => item.id) ?? [])

  useEffect(() => {
    let cancelled = false
    requestModelInventory().then(inventory => {
      if (cancelled) return
      const available = inventory.models.filter(item => item.available).map(item => item.id)
      setInstalled(available)
      const preferred = preferredInstalledModel(inventory, available)
      if (preferred && !available.includes(localLlmModel)) {
        const next = { ...settings, localLlmModel: preferred }
        writeSettings(next, { automatic: true })
        setSettings(next)
      }
    }).catch(() => { /* Keep the last known inventory if the service is offline. */ })
    return () => { cancelled = true }
  }, [localLlmModel, settings])

  const [stableText, setStableText] = useState('')
  const [translationState, setTranslationState] = useState(null)
  const shouldTranslate = Boolean(recognizedText.trim())
  const translationKey = `${targetLanguage}:${localLlmModel}:${translationStyle}\u0000${recognizedText}`
  const currentTranslation = translationState?.key === translationKey ? translationState
    : translationCache.get(translationKey) ?? null
  const translationResult = shouldTranslate ? currentTranslation?.result : null
  const translationError = shouldTranslate ? currentTranslation?.error : ''
  const isTranslating = shouldTranslate && !currentTranslation

  useEffect(() => {
    const timer = window.setTimeout(() => setStableText(recognizedText), 1200)
    return () => window.clearTimeout(timer)
  }, [recognizedText])

  useEffect(() => {
    if (stableText !== recognizedText) return
    // Keep an identical request alive across tab changes, supersede it only after OCR settles.
    if (recognizedText) cancelOtherTranslations(translationKey)
    if (!shouldTranslate || currentTranslation) return

    let cancelled = false
    let request = translationRequests.get(translationKey)
    if (!request) {
      request = { key: translationKey, controller: new AbortController(), promise: null }
      translationRequests.set(translationKey, request)
      const timeout = window.setTimeout(() => request.controller.abort(), 600_000)
      request.promise = fetch('/api/translate', {
        method: 'POST',
        signal: request.controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ translation_style: translationStyle, model: localLlmModel, text: recognizedText, target_language: targetLanguage })
      })
        .then(async response => {
          if (!response.ok) {
            const errorKey = response.status === 503 ? 'localLlmUnavailable'
              : response.status === 422 ? 'translationTooLong'
                : response.status === 502 ? 'translationInvalid' : 'translationFailed'
            throw new Error(t(`pages.home.${errorKey}`))
          }
          return response.json()
        })
        .then(result => {
          if (typeof result?.translation !== 'string' || !result.translation.trim()) {
            throw new Error(t('pages.home.translationInvalid'))
          }
          const entry = { key: translationKey, result, error: '' }
          if (!request.controller.signal.aborted) rememberTranslation(entry)
          return entry
        })
        .catch(error => {
          const entry = {
            key: translationKey,
            result: null,
            error: request.controller.signal.aborted || !(error instanceof Error) ? t('pages.home.translationFailed') : error.message
          }
          return entry
        })
        .finally(() => {
          window.clearTimeout(timeout)
          if (translationRequests.get(translationKey) === request) {
            translationRequests.delete(translationKey)
          }
        })
    }
    request.promise.then(entry => {
      if (cancelled) return
      setTranslationState(entry)
    })

    return () => {
      cancelled = true
    }
  }, [shouldTranslate, stableText, translationKey, recognizedText, localLlmModel, currentTranslation, targetLanguage, translationStyle, t])

  const visibleWords = (isOn ? data.phrase.translation : data.phrase.original).split(' ')
  const captureLabel = isCapturing
    ? t('pages.home.captureButton.active')
    : t('pages.home.captureButton.idle')

  return (
    <div className="pages">
      <div className="main-elements">
        {serviceError && <p className="capture-error" role="alert">{serviceError}</p>}

        <div className="capture-reading">
          <div className="ocr-text">
            <div className="ocr-toolbar">
              {showSample && (
                <label className="language-switch">
                  <input
                    type="checkbox"
                    checked={isOn}
                    onChange={() => setIsOn(value => !value)}
                    aria-label={t('languageSwitch.aria', {
                      source: t('languages.english'),
                      target: t('languages.russian')
                    })}
                  />

                  <span className="language-slider">
                    <span className="language-option language-left">EN</span>
                    <span className="language-option language-right">RU</span>
                  </span>
                </label>
              )}

              <button
                type="button"
                className={`capture-button ${isCapturing ? 'is-capturing' : ''}`}
                onClick={toggleCapture}
                disabled={isBusy || (!isCapturing && isProcessing)}
                aria-label={captureLabel}
                aria-pressed={isCapturing}
              >
                <img src={captureIcon} alt="" aria-hidden="true" className="capture-icon" />
                <span className="capture-label">{captureLabel}</span>
              </button>
            </div>

            <div className="default-text">
              {(isCapturing || isProcessing) && !ocrResult && (
                <p className="text-inner">
                  {hasBounds
                    ? t('pages.home.waitingForOCR')
                    : t('pages.home.waitingForBounds')}
                </p>
              )}
              {ocrResult && (
                <p className="text-inner ocr-result">
                  {recognizedText || t('pages.home.noTextFound')}
                </p>
              )}
              {showSample && (
                <div key={isOn ? 'translated' : 'original'} className="text-inner">
                  {visibleWords.map((word, i) => (
                    <span key={i} className="word" onClick={() => console.log(word)}>
                      {word}{' '}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="capture-style">
            <CaptureChoice label={t('pages.home.translationStyle.shortLabel')}
              value={translationStyle} onChange={setTranslationStyle}
              options={styles.map(value => ({ value, label: t('pages.home.translationStyle.' + value) }))} />
            <CaptureChoice model label={t('pages.home.captureModel')} value={localLlmModel}
              options={localLlmModels.map(model => ({
                value: model.value, label: modelDisplayName(model, t), disabled: !installed.includes(model.value)
              }))}
              onChange={value => {
                const next = { ...settings, localLlmModel: value }
                writeSettings(next)
                setSettings(next)
              }} />
          </div>
        </div>

        {isTranslating && <p className="capture-llm-status" role="status">{t('pages.home.translating')}</p>}
        {translationError && (
          <div className="capture-error">
            <p role="alert">{translationError}</p>
            <button type="button" className="capture-translation-retry" onClick={() => setTranslationState(null)}>
              {t('pages.home.retryTranslation')}
            </button>
          </div>
        )}
        {translationResult && <p className="capture-llm-translation">{translationResult.translation}</p>}

        {showSample && (
          <div className="explanations">
            {data.phrase.sentences.map(sentence => (
              <SentenceBlock
                key={sentence.id}
                sentence={sentence}
                onAddPhraseToNotes={onAddPhraseToNotes}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default CapturePage
