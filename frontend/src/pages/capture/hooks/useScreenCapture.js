import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { readOcrResult, readCaptureState, setCapture } from '../../../api/capture.js'

const POLL_MS = 750

export default function useScreenCapture() {
  const { t } = useTranslation()
  const [state, setState] = useState(null)
  const [frame, setFrame] = useState(null)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState('')
  const startedHere = useRef(false)
  const touched = useRef(false)
  const mounted = useRef(false)
  const isCapturing = Boolean(state?.active)
  const isProcessing = Boolean(state?.processing)
  // The two HTTP responses can straddle a move or a capture restart.
  const result = state && frame?.revision === state.revision ? frame : null

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    const { signal } = controller
    readCaptureState(signal).then(async initial => {
      if (signal.aborted || touched.current) return
      setState(initial)
      // Active sessions load their first frame through the polling loop.
      if (initial.active || initial.processing) return
      const saved = await readOcrResult(signal)
      if (!signal.aborted && !touched.current) setFrame(saved)
    }).catch(() => {
      if (!signal.aborted && !touched.current) setError('backendError')
    })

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
        const [next, latest] = await Promise.all([readCaptureState(signal), readOcrResult(signal)])
        // The last frame can arrive between the two responses.
        const finalFrame = !next.active && !next.processing && (!latest || latest.revision !== next.revision)
          ? await readOcrResult(signal) : latest
        if (signal.aborted) return
        setFrame(finalFrame)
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
      const next = await setCapture(!isCapturing)
      const started = !isCapturing && Boolean(next.active)
      if (!mounted.current) {
        if (started) void setCapture(false).catch(() => {})
        return false
      }
      startedHere.current = started
      setState(next)
      if (started) setFrame(null)
      if (isCapturing) setFrame(await readOcrResult())
      return started
    } catch (error) {
      setError(error.method === 'POST' && error.status === 409 ? 'captureBusy' : 'backendError')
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
