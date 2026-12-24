import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

const POLL_MS = 750

async function readResult(signal) {
  const response = await fetch('/api/ocr-result', { cache: 'no-store', signal })
  if (response.status === 204) return null
  if (!response.ok) throw new Error('OCR result unavailable')
  return response.json()
}

async function readState(signal) {
  const response = await fetch('/api/capture', { cache: 'no-store', signal })
  if (!response.ok) throw new Error('Capture unavailable')
  return response.json()
}

function setCapture(active) {
  return fetch('/api/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active })
  })
}

export default function useScreenCapture() {
  const { t } = useTranslation()
  const [state, setState] = useState(null)
  const [result, setResult] = useState(null)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState('')
  const startedHere = useRef(false)
  const touched = useRef(false)
  const mounted = useRef(false)
  const isCapturing = Boolean(state?.active)
  const isProcessing = Boolean(state?.processing)

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    readState(controller.signal).then(initial => {
      if (!controller.signal.aborted && !touched.current) setState(initial)
    }).catch(() => {})
    readResult(controller.signal).then(initial => {
      if (!controller.signal.aborted && !touched.current && initial) {
        setResult(current => current ?? initial)
      }
    }).catch(() => {})

    return () => {
      mounted.current = false
      controller.abort()
      if (startedHere.current) void setCapture(false).catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (isBusy || (!isCapturing && !isProcessing)) return

    const controller = new AbortController()
    const { signal } = controller
    let timer
    async function poll() {
      try {
        const [next, frame] = await Promise.all([readState(signal), readResult(signal)])
        // The last frame can arrive between the two responses.
        const finalFrame = !next.active && !next.processing && !frame
          ? await readResult(signal) : frame
        if (signal.aborted) return
        if (finalFrame) setResult(finalFrame)
        setState(next)
        setError('')
        if (!next.active) startedHere.current = false
      } catch {
        if (!signal.aborted) setError('backendError')
      } finally {
        if (!signal.aborted) timer = window.setTimeout(poll, POLL_MS)
      }
    }

    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [isCapturing, isProcessing, isBusy])

  async function toggleCapture() {
    touched.current = true
    setIsBusy(true)
    setError('')
    try {
      const response = await setCapture(!isCapturing)
      if (!response.ok) {
        setError(response.status === 409 ? 'captureBusy' : 'backendError')
        return false
      }
      const next = await response.json()
      const started = !isCapturing && Boolean(next.active)
      if (!mounted.current) {
        if (started) void setCapture(false).catch(() => {})
        return false
      }
      startedHere.current = started
      setState(next)
      if (started) setResult(null)
      if (isCapturing) {
        const frame = await readResult()
        if (frame) setResult(frame)
      }
      return started
    } catch {
      setError('backendError')
      return false
    } finally {
      setIsBusy(false)
    }
  }

  const serviceError = error ? t('pages.home.' + error)
    : state?.last_error ? t('pages.home.ocrError') + ': ' + state.last_error : ''
  return {
    isCapturing, isProcessing, isBusy, serviceError, toggleCapture,
    hasBounds: Boolean(state?.bounds_ready),
    hasResult: Boolean(result),
    recognizedText: result?.lines?.length ? result.lines.join('\n') : result?.text || ''
  }
}
