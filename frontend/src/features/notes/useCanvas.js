import { useEffect, useRef, useState } from 'react'
import { readCanvases, writeCanvases } from './canvasStore.js'

export function useCanvas() {
  const [canvases, setCanvases] = useState(() => readCanvases())
  const imported = useRef(null)

  useEffect(() => {
    let pending = true
    const saveCanvas = () => {
      pending = false
      if (imported.current === null || imported.current === canvases) writeCanvases(canvases)
    }
    const timer = window.setTimeout(saveCanvas, 180)
    window.addEventListener('pagehide', saveCanvas)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', saveCanvas)
      if (pending) saveCanvas()
    }
  }, [canvases])

  useEffect(() => {
    if (imported.current === canvases) imported.current = null
  }, [canvases])

  const acceptImportedCanvases = next => {
    imported.current = next
    setCanvases(next)
  }
  return [canvases, setCanvases, acceptImportedCanvases]
}
