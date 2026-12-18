// Ref-based auto-fit hook that measures panel chrome + result/empty content
// height and requests Service.FitMain via safeCall (no brittle querySelector).
import { useEffect, type RefObject } from 'react'
import { Service, safeCall } from '../../services/api'

export interface UseAutoFitOptions {
  shellRef: RefObject<HTMLDivElement>
  contentRef: RefObject<HTMLDivElement>
  scrollInnerRef: RefObject<HTMLDivElement>
  paused: boolean
  triggerKey: string
}

function outerHeight(el: Element): number {
  const cs = getComputedStyle(el)
  const mt = parseFloat(cs.marginTop) || 0
  const mb = parseFloat(cs.marginBottom) || 0
  return el.getBoundingClientRect().height + mt + mb
}

export function useAutoFit({
  shellRef,
  contentRef,
  scrollInnerRef,
  paused,
  triggerKey,
}: UseAutoFitOptions) {
  useEffect(() => {
    if (paused) return
    let timer = 0

    const fit = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const shell = shellRef.current
        if (!shell) return

        let chrome = 0
        for (const child of Array.from(shell.children)) {
          if (child.hasAttribute('data-fit-chrome')) {
            chrome += outerHeight(child)
          }
        }

        const content = contentRef.current
        const scrollInner = scrollInnerRef.current
        let inner = 0

        if (scrollInner) {
          const kids = Array.from(scrollInner.children) as HTMLElement[]
          const gap = parseFloat(getComputedStyle(scrollInner).rowGap) || 0
          inner =
            kids.reduce((sum, k) => sum + k.getBoundingClientRect().height, 0) +
            Math.max(0, kids.length - 1) * gap
          const cs = getComputedStyle(scrollInner)
          inner += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
        } else if (content) {
          const kids = Array.from(content.children) as HTMLElement[]
          const gap = parseFloat(getComputedStyle(content).rowGap) || 0
          inner =
            kids.reduce((sum, k) => sum + outerHeight(k), 0) +
            Math.max(0, kids.length - 1) * gap
        }

        if (content) {
          const cs = getComputedStyle(content)
          inner += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
        }

        const total = Math.ceil(chrome + Math.max(inner, 40))
        if (total > 0) {
          void safeCall(Service.FitMain(total))
        }
      }, 60)
    }

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(fit)
      const shell = shellRef.current
      if (shell) {
        for (const child of Array.from(shell.children)) {
          if (child.hasAttribute('data-fit-chrome')) ro.observe(child)
        }
      }
      if (scrollInnerRef.current) {
        for (const child of Array.from(scrollInnerRef.current.children)) {
          ro.observe(child)
        }
      } else if (contentRef.current) {
        ro.observe(contentRef.current)
      }
    }

    window.addEventListener('resize', fit)
    window.addEventListener('focus', fit)
    document.addEventListener('visibilitychange', fit)
    fit()

    return () => {
      window.clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', fit)
      window.removeEventListener('focus', fit)
      document.removeEventListener('visibilitychange', fit)
    }
  }, [shellRef, contentRef, scrollInnerRef, paused, triggerKey])
}
