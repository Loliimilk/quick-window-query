import { useEffect, useState } from 'react'
import { readCanvas, writeCanvas } from './canvasStore.js'

export function useCanvas() {
  const [canvas, setCanvas] = useState(() => readCanvas())

  useEffect(() => {
    const saveCanvas = () => writeCanvas(canvas)
    const timer = window.setTimeout(saveCanvas, 180)
    window.addEventListener('pagehide', saveCanvas)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', saveCanvas)
    }
  }, [canvas])

  return [canvas, setCanvas]
}
