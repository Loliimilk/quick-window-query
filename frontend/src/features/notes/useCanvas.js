import { useEffect, useState } from 'react'
import { readCanvases, writeCanvases } from './canvasStore.js'

export function useCanvas() {
  const [canvases, setCanvases] = useState(() => readCanvases())

  useEffect(() => {
    let pending = true
    const saveCanvas = () => {
      pending = false
      writeCanvases(canvases)
    }
    const timer = window.setTimeout(saveCanvas, 180)
    window.addEventListener('pagehide', saveCanvas)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', saveCanvas)
      if (pending) saveCanvas()
    }
  }, [canvases])

  return [canvases, setCanvases]
}
