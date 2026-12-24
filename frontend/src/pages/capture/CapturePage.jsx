import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import './CapturePage.css'
import data from './phrase.json'
import captureIcon from '../../assets/capture.svg'
import CaptureChoices from './components/CaptureChoices.jsx'
import SentenceBlock from './components/SentenceBlock.jsx'
import useCaptureModel from './hooks/useCaptureModel.js'
import useScreenCapture from './hooks/useScreenCapture.js'
import useTextTranslation from './hooks/useTextTranslation.js'

export default function CapturePage({ onAddPhraseToNotes }) {
  const { t } = useTranslation()
  const [showTranslation, setShowTranslation] = useState(false)
  const [translationStyle, setTranslationStyle] = useState('auto')
  const { model, targetLanguage, installed, selectModel } = useCaptureModel()
  const {
    isCapturing, isProcessing, isBusy, serviceError, hasBounds, toggleCapture,
    hasResult, recognizedText
  } = useScreenCapture()
  const { translation, error, isTranslating, retry } = useTextTranslation({
    text: recognizedText, model, targetLanguage, style: translationStyle
  })
  const showSample = !isCapturing && !isProcessing && !hasResult
  const visibleWords = (showTranslation ? data.phrase.translation : data.phrase.original).split(' ')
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

              <button
                type="button"
                className={`capture-button ${isCapturing ? 'is-capturing' : ''}`}
                onClick={async () => {
                  if (await toggleCapture()) setShowTranslation(false)
                }}
                disabled={isBusy || (!isCapturing && isProcessing)}
                aria-label={captureLabel}
                aria-pressed={isCapturing}
              >
                <img src={captureIcon} alt="" aria-hidden="true" className="capture-icon" />
                <span className="capture-label">{captureLabel}</span>
              </button>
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
            onStyleChange={setTranslationStyle}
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
      </div>
    </div>
  )
}
