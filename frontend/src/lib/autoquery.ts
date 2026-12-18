import { useCallback, useEffect, useRef, useState } from 'react'

const autoQueryDelay = 800

export function useAutoQuery(
  text: string,
  enabled: boolean,
  asked: { current: string },
  run: (value: string) => void,
): () => void {
  const runRef = useRef(run)
  runRef.current = run
  const timer = useRef<number | undefined>(undefined)
  const [composing, setComposing] = useState(false)

  useEffect(() => {
    const start = () => setComposing(true)
    const end = () => setComposing(false)
    window.addEventListener('compositionstart', start)
    window.addEventListener('compositionend', end)
    return () => {
      window.removeEventListener('compositionstart', start)
      window.removeEventListener('compositionend', end)
    }
  }, [])

  const cancel = useCallback(() => {
    if (timer.current === undefined) return
    window.clearTimeout(timer.current)
    timer.current = undefined
  }, [])

  useEffect(() => {
    cancel()
    if (!enabled || composing) return
    const value = text.trim()
    if (!value || value === asked.current) return
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      if (asked.current === value) return
      runRef.current(value)
    }, autoQueryDelay)
    return cancel
  }, [text, enabled, composing, asked, cancel])

  return cancel
}
