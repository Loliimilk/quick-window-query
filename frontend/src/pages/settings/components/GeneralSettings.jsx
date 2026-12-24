import { useTranslation } from 'react-i18next'
import { settingRanges } from '../../../features/settings/settingsStore.js'

const targetLanguageOptions = [
  { value: 'ar', label: 'العربية' },
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'it', label: 'Italiano' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'pl', label: 'Polski' },
  { value: 'pt', label: 'Português' },
  { value: 'ru', label: 'Русский' },
  { value: 'es', label: 'Español' },
  { value: 'tr', label: 'Türkçe' },
  { value: 'uk', label: 'Українська' },
  { value: 'vi', label: 'Tiếng Việt' }
]

const interfaceLanguages = targetLanguageOptions.filter(({ value }) => value === 'en' || value === 'ru')
const targetLanguages = [...targetLanguageOptions].sort((a, b) =>
  a.label.localeCompare(b.label, 'en', { sensitivity: 'base' })
)

function SettingsPreference({ label, children, className = '' }) {
  return (
    <div className={`settings-preference-row ${className}`.trim()}>
      <span className="settings-preference-label">{label}</span>
      <div className="settings-preference-control">{children}</div>
    </div>
  )
}

function LanguageSelect({ label, value, options, onChange }) {
  return (
    <div className="settings-language-select">
      <select
        className="settings-language-input"
        aria-label={label}
        value={value}
        onChange={event => onChange(event.target.value)}
      >
        {!options.some(option => option.value === value) && (
          <option value={value}>{value.toUpperCase()}</option>
        )}
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  )
}

function CaptureIntervalControl({ label, value, onChange, syncState, t }) {
  const [min, max] = settingRanges.captureIntervalSeconds
  const displayValue = value === 0
    ? t('pages.settings.captureMaxSpeed')
    : t('pages.settings.captureSeconds', { count: value })

  return (
    <div className="settings-capture-control">
      <div className="settings-capture-track">
        <input
          type="range"
          min={min}
          max={max}
          step="1"
          value={value}
          aria-label={label}
          aria-valuetext={displayValue}
          style={{ '--range-fill': `${(value - min) / (max - min) * 100}%` }}
          onChange={event => onChange(Number(event.target.value))}
        />
        <output className="settings-capture-value">{displayValue}</output>
      </div>

      {value === 0 && <p className="settings-help">{t('pages.settings.captureMaxSpeedHint')}</p>}
      {syncState === 'error' && (
        <p className="settings-inline-error" role="status">{t('pages.settings.captureSyncError')}</p>
      )}
    </div>
  )
}

export default function GeneralSettings({ settings, commitSettings, captureSyncState }) {
  const { t, i18n } = useTranslation()
  return (
    <section className="settings-group settings-preferences" aria-labelledby="settings-general-title">
      <h2 className="settings-group-heading" id="settings-general-title">{t('pages.settings.generalSection')}</h2>
      <SettingsPreference label={t('pages.settings.interfaceLanguage')}>
        <LanguageSelect
          label={t('pages.settings.interfaceLanguage')}
          value={i18n.language}
          options={interfaceLanguages}
          onChange={language => i18n.changeLanguage(language)}
        />
      </SettingsPreference>
      <SettingsPreference label={t('pages.settings.targetLanguage')}>
        <LanguageSelect
          label={t('pages.settings.targetLanguage')}
          value={settings.targetLanguage}
          options={targetLanguages}
          onChange={targetLanguage => commitSettings({ targetLanguage })}
        />
      </SettingsPreference>
      <SettingsPreference label={t('pages.settings.captureInterval')} className="is-interval">
        <CaptureIntervalControl
          label={t('pages.settings.captureInterval')}
          value={settings.captureIntervalSeconds}
          syncState={captureSyncState}
          onChange={captureIntervalSeconds => commitSettings({ captureIntervalSeconds })}
          t={t}
        />
      </SettingsPreference>
    </section>
  )
}
