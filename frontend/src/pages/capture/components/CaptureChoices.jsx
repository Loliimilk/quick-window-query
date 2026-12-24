import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { localLlmModels, modelDisplayName } from '../../../features/settings/modelCatalog.js'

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

export default function CaptureChoices({ style, onStyleChange, model, installed, onModelChange }) {
  const { t } = useTranslation()
  return (
    <div className="capture-style">
      <CaptureChoice
        label={t('pages.home.translationStyle.shortLabel')}
        value={style}
        onChange={onStyleChange}
        options={styles.map(value => ({ value, label: t('pages.home.translationStyle.' + value) }))}
      />
      <CaptureChoice
        model
        label={t('pages.home.captureModel')}
        value={model}
        options={localLlmModels.map(item => ({
          value: item.value,
          label: modelDisplayName(item, t),
          disabled: !installed.includes(item.value)
        }))}
        onChange={onModelChange}
      />
    </div>
  )
}
