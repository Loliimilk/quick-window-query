import { useEffect, useRef, useState } from 'react'
import { modelDisplayName } from '../../../features/settings/modelCatalog.js'

function modelFitText(model, t) {
  return t(`pages.settings.hardware.fit.${model.fit}`)
}

function modelFitDetails(model, t) {
  return ['cpu', 'gpu', 'ram'].map(part =>
    t(`pages.settings.hardware.fitReason.${part}.${model[part]}`)
  ).join(' · ')
}

export default function ModelSuitability({ models, t }) {
  const [openModel, setOpenModel] = useState(null)
  const trackRef = useRef(null)
  const positions = new Map()
  const zones = [
    { fit: 'insufficient', left: 3, right: 30, low: 0.5, high: 1 },
    { fit: 'borderline', left: 36, right: 64, low: 1, high: 1.2 },
    { fit: 'ideal', left: 70, right: 97, low: 1, high: 2 },
  ]
  for (const { fit, left, right, low, high } of zones) {
    const peers = models.filter(model => model.fit === fit)
      .sort((a, b) => a.coverage - b.coverage || b.rank - a.rank)
    let previous = left - 7
    for (const [index, model] of peers.entries()) {
      const progress = Math.max(0, Math.min(1, (model.coverage - low) / (high - low)))
      const roomForPeers = 7 * (peers.length - index - 1)
      const position = Math.min(right - roomForPeers, Math.max(previous + 7, left + progress * (right - left)))
      positions.set(model.value, position)
      previous = position
    }
  }

  useEffect(() => {
    if (openModel === null) return

    const dismissOutside = event => {
      if (!trackRef.current?.contains(event.target) || !event.target.closest('.settings-suitability-marker')) {
        setOpenModel(null)
      }
    }

    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [openModel])

  return (
    <section className="settings-suitability" aria-label={t('pages.settings.hardware.suitability')}>
      <strong>{t('pages.settings.hardware.suitability')}</strong>
      <div className="settings-suitability-track" ref={trackRef}>
        {models.map(model => (
          <button key={model.value} type="button" className={`settings-suitability-marker is-${model.fit}`}
            aria-expanded={openModel === model.value}
            aria-label={`${modelDisplayName(model, t)} · ${modelFitText(model, t)}. ${modelFitDetails(model, t)}`}
            onClick={() => setOpenModel(current => current === model.value ? null : model.value)}
            onKeyDown={event => { if (event.key === 'Escape') setOpenModel(null) }}
            style={{ '--fit-position': `${positions.get(model.value)}cqw` }}>
            <span className="settings-suitability-tooltip" aria-hidden="true">
              <span className="settings-suitability-tooltip-heading">
                <strong>{modelDisplayName(model, t)}</strong>
                <span className={`settings-fit-badge is-${model.fit}`}>{modelFitText(model, t)}</span>
              </span>
              <span className="settings-suitability-reasons">
                {['cpu', 'gpu', 'ram'].map(part => (
                  <span key={part}>{t(`pages.settings.hardware.fitReason.${part}.${model[part]}`)}</span>
                ))}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
