import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import './CapturePage.css'
import data from './phrase.json'
import CaptureButton from './components/CaptureButton.jsx'
import QuickTranslation from './components/QuickTranslation.jsx'
import { readSettings, writeSettings } from '../../features/settings/settingsStore.js'
import { cancelSuperseded } from './translationSession.js'
import CaptureChoices from './components/CaptureChoices.jsx'
import SentenceBlock from './components/SentenceBlock.jsx'
import useCaptureModel from './hooks/useCaptureModel.js'
import useScreenCapture from './hooks/useScreenCapture.js'
import useTextTranslation from './hooks/useTextTranslation.js'

export default function CapturePage({ quickDraft, onQuickDraft, ...props }) {
  const { t } = useTranslation()
  const capture = useScreenCapture()
  const models = useCaptureModel()
  const [mode, setMode] = useState(() => readSettings().translationMode)

  function selectMode(next) {
    if (mode === next) return
    cancelSuperseded(null)
    writeSettings({ ...readSettings(), translationMode: next })
    setMode(next)
  }

  return (
    <div className="pages">
      <div className="main-elements">
        <div className="capture-modes" role="group" aria-label={t('pages.settings.translationMode')}>
          <button type="button" aria-pressed={mode === 'llm'} onClick={() => selectMode('llm')}>{t('quick.analysis')}</button>
          <button type="button" aria-pressed={mode === 'translator'} onClick={() => selectMode('translator')}>{t('quick.title')}</button>
        </div>
        {capture.serviceError && <p className="capture-error" role="alert">{capture.serviceError}</p>}
        {mode === 'translator'
          ? <QuickTranslation key={models.targetLanguage} home={models.targetLanguage} model={models.model}
              capture={capture} draft={quickDraft} setDraft={onQuickDraft} onNote={props.onAddPhraseToNotes} />
          : <Analysis capture={capture} models={models} {...props} />}
      </div>
    </div>
  )
}

function Analysis({ capture, models, onAddPhraseToNotes, translationStyle, onStyleChange }) {
  const { t } = useTranslation()
  const [showTranslation, setShowTranslation] = useState(false)
  const { model, targetLanguage, installed, selectModel } = models
  const { isCapturing, isProcessing, hasBounds, hasResult, recognizedText } = capture
  const { translation, error, isTranslating, retry } = useTextTranslation({
    text: recognizedText, model, targetLanguage, style: translationStyle
  })
  const showSample = !isCapturing && !isProcessing && !hasResult
  const visibleWords = (showTranslation ? data.phrase.translation : data.phrase.original).split(' ')

  return (
    <>
        <div className="capture-reading">
          <div className="ocr-text">
            <div className="ocr-toolbar">
              {showSample && (
                <label className="language-switch">
                  <input
                    type="checkbox"
                    checked={showTranslation}
                    onChange={() => setShowTranslation(value => !value)}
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

              <CaptureButton capture={capture} onStarted={() => setShowTranslation(false)} />
            </div>

            <div className="default-text">
              {(isCapturing || isProcessing) && !hasResult && (
                <p className="text-inner">
                  {hasBounds
                    ? t('pages.home.waitingForOCR')
                    : t('pages.home.waitingForBounds')}
                </p>
              )}
              {hasResult && (
                <p className="text-inner ocr-result">
                  {recognizedText || t('pages.home.noTextFound')}
                </p>
              )}
              {showSample && (
                <div key={showTranslation ? 'translated' : 'original'} className="text-inner">
                  {visibleWords.map((word, i) => (
                    <span key={i} className="word">
                      {word}{' '}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <CaptureChoices
            style={translationStyle}
            onStyleChange={onStyleChange}
            model={model}
            installed={installed}
            onModelChange={selectModel}
          />
        </div>

        {isTranslating && <p className="capture-llm-status" role="status">{t('pages.home.translating')}</p>}
        {error && (
          <div className="capture-error">
            <p role="alert">{error}</p>
            <button type="button" className="capture-translation-retry" onClick={retry}>
              {t('pages.home.retryTranslation')}
            </button>
          </div>
        )}
        {translation && <p className="capture-llm-translation">{translation}</p>}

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
    </>
  )
}
