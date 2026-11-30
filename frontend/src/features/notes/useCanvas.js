import { useEffect, useState } from 'react'
import { readCanvases, writeCanvases } from './canvasStore.js'

export function useCanvas() {
  const [canvases, setCanvases] = useState(() => readCanvases())

  useEffect(() => {
    const saveCanvas = () => writeCanvases(canvases)
    const timer = window.setTimeout(saveCanvas, 180)
    window.addEventListener('pagehide', saveCanvas)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', saveCanvas)
    }
  }, [canvases])

  return [canvases, setCanvases]
}
