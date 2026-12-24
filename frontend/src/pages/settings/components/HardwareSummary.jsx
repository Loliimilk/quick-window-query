import ModelSuitability from './ModelSuitability.jsx'

export default function HardwareSummary({ hardware, suitability, scanState, scanMessage, onScan, locale, t }) {
  const detectedGPUs = hardware?.accelerated_gpus?.length
    ? hardware.accelerated_gpus : (hardware?.nvidia_gpus ?? [])
  const graphicsCards = Array.isArray(hardware?.gpus) ? hardware.gpus : []
  const gpu = [...detectedGPUs].sort((a, b) => Number(b.total_vram_gib) - Number(a.total_vram_gib))[0]
  const gpuName = gpu?.name ?? graphicsCards[0]
  const formatMemory = value => Number(value).toLocaleString(locale, { maximumFractionDigits: 1 })
  const cpuSummary = hardware?.cpu
    ? [
        hardware.cpu,
        hardware.cpu_cores ? `${hardware.cpu_cores} ${t('pages.settings.hardware.cores', { count: hardware.cpu_cores })}` : null,
        hardware.cpu_threads ? `${hardware.cpu_threads} ${t('pages.settings.hardware.threads', { count: hardware.cpu_threads })}` : null,
        hardware.cpu_max_clock_mhz ? t('pages.settings.hardware.cpuMaxClock', {
          value: (hardware.cpu_max_clock_mhz / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })
        }) : null
      ].filter(Boolean).join(' · ')
    : t('pages.settings.hardware.unknown')

  return (
    <>
    <details className="settings-hardware">
      <summary>
        <span>{t('pages.settings.hardware.title')}</span>
        <span
          className={`settings-hardware-preview ${scanState === 'error' ? 'is-error' : ''}`}
          role={scanState === 'error' || scanState === 'scanning' ? 'status' : undefined}
        >
          {scanState === 'error'
            ? t('pages.settings.hardware.summaryError')
            : scanState === 'scanning'
              ? t('pages.settings.hardware.summaryScanning')
              : hardware
                ? `${formatMemory(hardware.total_ram_gib)} ${t('pages.settings.gib')} ${t('pages.settings.hardware.ramShort')}`
                : ''}
        </span>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>
      </summary>
      <div className="settings-hardware-details">
        {scanState === 'error' && (
          <div className={`settings-hardware-state ${hardware ? 'is-warning' : 'is-error'}`} role="status">
            {t(`pages.settings.hardware.${hardware ? 'staleData' : 'error'}`)}
          </div>
        )}
        {scanState === 'scanning' ? (
          <div className="settings-hardware-progress" role="status">
            <span className="settings-scan-spinner" aria-hidden="true" />
            {t('pages.settings.hardware.checkingComponents')}
          </div>
        ) : hardware ? (
          <>
          <dl className="settings-hardware-facts">
            <div>
              <dt>{t('pages.settings.hardware.ram')}</dt>
              <dd>
                {formatMemory(hardware.total_ram_gib)} {t('pages.settings.gib')}
              </dd>
            </div>
            <div>
              <dt>{t('pages.settings.hardware.gpu')}</dt>
              <dd>{gpuName || t('pages.settings.hardware.unknown')}</dd>
            </div>
            <div>
              <dt>{t('pages.settings.hardware.cpu')}</dt>
              <dd>{cpuSummary}</dd>
            </div>
            {gpu?.total_vram_gib > 0 && (
              <div>
                <dt>{t('pages.settings.hardware.totalVram')}</dt>
                <dd>{formatMemory(gpu.total_vram_gib)} {t('pages.settings.gib')}</dd>
              </div>
            )}
          </dl>
          {suitability.length > 0 && <ModelSuitability models={suitability} t={t} />}
          </>
        ) : scanState !== 'error' && scanState !== 'scanning' ? (
          <div className="settings-hardware-state">{t('pages.settings.hardware.notChecked')}</div>
        ) : null}
        {scanMessage && scanState !== 'error' && <p className="settings-scan-message" role="status">{scanMessage}</p>}
        {scanState !== 'error' && (
          <button
            type="button"
            className="settings-action-button settings-hardware-refresh"
            disabled={scanState === 'scanning'}
            onClick={onScan}
          >
            {t(`pages.settings.hardware.${scanState === 'scanning' ? 'scanning' : 'chooseButton'}`)}
          </button>
        )}
      </div>
    </details>
    {scanState === 'error' && (
      <button type="button" className="settings-action-button settings-hardware-retry" onClick={onScan}>
        {t('pages.settings.hardware.retry')}
      </button>
    )}
    </>
  )
}
