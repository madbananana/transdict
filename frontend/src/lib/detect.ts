import { useEffect, useRef, useState } from 'react'
import { Service, safeCall } from '../services/api'
import { noLanguage, type TextLanguage } from './detectlang'

export { detectedLabel, noLanguage, resolveDetected, type TextLanguage } from './detectlang'

const detectDelay = 1000

export function useTypingDetection(text: string, enabled = true): TextLanguage {
  const [found, setFound] = useState<TextLanguage>(noLanguage)
  const last = useRef('')
  useEffect(() => {
    const value = text.trim()
    if (!enabled || !value) {
      last.current = ''
      setFound(noLanguage)
      return
    }
    if (value === last.current) return
    last.current = value
    let alive = true
    const timer = window.setTimeout(() => {
      void safeCall(Service.DetectText(value)).then((code) => {
        if (alive && code !== undefined) setFound({ text: value, code: code || '' })
      })
    }, detectDelay)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [text, enabled])
  return found
}
