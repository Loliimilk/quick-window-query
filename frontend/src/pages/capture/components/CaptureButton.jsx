import { useTranslation } from 'react-i18next'
import captureIcon from '../../../assets/capture.svg'

export default function CaptureButton({ capture, onStarted }) {
  const { t } = useTranslation()
  const { isCapturing, isProcessing, isBusy, toggleCapture } = capture
  const label = t(isCapturing ? 'pages.home.captureButton.active' : 'pages.home.captureButton.idle')

  return (
    <button type="button" className={`capture-button ${isCapturing ? 'is-capturing' : ''}`}
      onClick={async () => { if (await toggleCapture()) onStarted?.() }}
      disabled={isBusy || (!isCapturing && isProcessing)} aria-label={label} aria-pressed={isCapturing}>
      <img src={captureIcon} alt="" aria-hidden="true" className="capture-icon" />
      <span className="capture-label">{label}</span>
    </button>
  )
}
