// Main Query Panel: modular, stale-closure-free, WCAG AA compliant panel.
// Preserves all Wails v3 event subscriptions, keyboard shortcuts, menu actions,
// auto-sizing, auto-query, typing detection, and quick links while fixing
// P0-2 listener teardown and eliminating unhandled promise rejections.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Toast, type ToastTone } from '../../components'
import {
  Service, SettingsService, applyTheme, errMsg, isMac, langName, onBusy, onCommand, onConfig, onResult,
  openQuickLink, readAloud, roleOf, safeCall, stopSpeech, toggleSpeech, useLangNames,
  type Config, type Lang, type Response,
} from '../../services/api'
import { applyLocale, t, useLocale } from '../../services/i18n'
import { applyFontSize } from '../../services/theme'
import { autoReadAnswer } from '../../lib/autoread'
import { firstResult } from '../../lib/copy'
import { quickLink, type QuickLink } from '../../lib/links'
import { planSwap } from '../../lib/swap'
import { ResultColumns } from '../result/ResultColumns'
import { ComposeBox } from './ComposeBox'
import { EmptyState } from './EmptyState'
import { LanguageBar } from './LanguageBar'
import { PanelFooter } from './PanelFooter'
import { TitleBar } from './TitleBar'
import { useAutoFit } from './useAutoFit'
import { useAutoQuery } from './useAutoQuery'
import { useInputMenu } from './useInputMenu'
import { usePanelShortcuts } from './usePanelShortcuts'
import { detectedLabel, resolveDetected, useTypingDetection } from './useTypingDetection'

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 460 : false,
  )
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 460)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return narrow
}

function autoRead(res: Response, cfg: Config | null, notice: (msg: string) => void) {
  const read = autoReadAnswer(res, cfg?.ttsAuto ?? 'off', {
    pronounceEnglishWord: !!cfg?.autoPronounceWord,
  })
  if (read) void readAloud(read.text, read.lang, false, notice)
}

const quickLinkFailure: Record<QuickLink, string> = {
  google: '无法打开浏览器',
  apple: '无法打开系统词典',
  eudic: '未找到欧路词典，请确认已安装',
}

export default function Panel() {
  useLocale()

  const [res, setRes] = useState<Response | null>(null)
  const [forced, setForced] = useState<{ text: string; code: string } | null>(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [noteTone, setNoteTone] = useState<ToastTone>('info')
  const [permNeed, setPermNeed] = useState('')
  const [cfg, setCfg] = useState<Config | null>(null)
  const [langs, setLangs] = useState<Lang[]>([])
  const [text, setText] = useState('')
  const [source, setSource] = useState('auto')
  const [target, setTarget] = useState('zh-CN')
  const [dictOnly, setDictOnly] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [aiKinds, setAiKinds] = useState<Set<string>>(new Set())

  const typed = useTypingDetection(text)
  const narrow = useNarrow()
  const langNames = useLangNames()

  const shellRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const scrollInnerRef = useRef<HTMLDivElement | null>(null)
  const boxRef = useRef<HTMLTextAreaElement | null>(null)
  const cfgRef = useRef<Config | null>(null)
  const pinPending = useRef(false)
  const textRef = useRef('')
  const sentRef = useRef('')
  const wantSelect = useRef(false)
  const menuOpenRef = useRef(false)
  menuOpenRef.current = menuOpen

  const showNotice = useCallback((msg: string, tone: ToastTone = 'info') => {
    if (!msg) {
      setNote('')
      setPermNeed('')
      return
    }
    setNoteTone(tone)
    setNote(msg)
  }, [])

  const showError = useCallback((msg: string, raw?: unknown) => {
    const rawStr = raw instanceof Error ? raw.message : String(raw ?? msg ?? '')
    setPermNeed(
      rawStr.includes('辅助功能') ? 'access' : rawStr.includes('屏幕录制') ? 'screen' : '',
    )
    setNoteTone('error')
    setNote(msg || errMsg(raw))
  }, [])

  const clearNotice = useCallback(() => {
    setNote('')
    setPermNeed('')
  }, [])

  useEffect(() => {
    if (!note) return
    const wait = permNeed ? 20000 : 4500
    const timer = window.setTimeout(() => {
      setNote('')
      setPermNeed('')
    }, wait)
    return () => window.clearTimeout(timer)
  }, [note, permNeed])

  const applyCfg = useCallback((next: Config) => {
    cfgRef.current = next
    setCfg(next)
    setSource(next.sourceLang || 'auto')
    setTarget(next.targetLang)
    if (!pinPending.current) setPinned(!!next.pinned)
    applyTheme(next.theme)
    applyLocale(next.uiLang)
    applyFontSize(next.resultFont || '1')
  }, [])

  // Close quick actions popover when a new answer lands.
  useEffect(() => {
    setMenuOpen(false)
  }, [res?.id])

  // Keep config synced when the window regains focus.
  useEffect(() => {
    const sync = () => {
      void safeCall(SettingsService.Get()).then((fresh) => {
        if (!fresh) return
        applyCfg(fresh)
        if (!fresh.selectTextOnOpen) return
        wantSelect.current = true
        requestAnimationFrame(() => {
          const el = boxRef.current
          if (!wantSelect.current || !el || !el.value) return
          el.select()
          wantSelect.current = false
        })
      })
    }
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [applyCfg])

  // Select restored text once it finishes landing in the compose box.
  useEffect(() => {
    if (!wantSelect.current || !text) return
    wantSelect.current = false
    boxRef.current?.select()
  }, [text])

  // Main Wails subscription & bootstrap effect.
  // CRITICAL (P0-2 fix): NEVER put menu/popover/UI state in this dependency array!
  useEffect(() => {
    let alive = true

    const offResult = onResult('main', (next) => {
      setRes(next)
      if (next.partial) return
      setBusy('')
      setNote('')
      setPermNeed('')
      if (next.mode !== 'input' && next.mode !== 'prompt' && next.sourceText) {
        textRef.current = next.sourceText
        sentRef.current = next.sourceText
        setText(next.sourceText)
      }
      autoRead(next, cfgRef.current, (msg) => showNotice(msg, 'warning'))
    })

    const offBusy = onBusy('main', setBusy)

    const offCfg = onConfig(() => {
      void safeCall(SettingsService.Get()).then((fresh) => {
        if (alive && fresh) applyCfg(fresh)
      })
    })

    const offCommand = onCommand((name) => {
      if (name !== 'input') return
      boxRef.current?.focus()
      void safeCall(SettingsService.Get()).then((fresh) => {
        if (!alive || !fresh) return
        if (fresh.clearInputOnQuery) {
          setText('')
          textRef.current = ''
          sentRef.current = ''
        }
        wantSelect.current = !!fresh.selectTextOnOpen
        if (!wantSelect.current) return
        requestAnimationFrame(() => {
          const el = boxRef.current
          if (!wantSelect.current || !el || !el.value) return
          el.select()
          wantSelect.current = false
        })
      })
    })

    void safeCall(SettingsService.Get()).then((fresh) => {
      if (alive && fresh) applyCfg(fresh)
    })
    void safeCall(SettingsService.Languages()).then((ls) => {
      if (alive && ls) setLangs(ls)
    })
    void safeCall(SettingsService.ServiceTypes('translate')).then((ts) => {
      if (alive && ts) {
        setAiKinds(new Set(ts.filter((x) => x.prompt).map((x) => x.kind)))
      }
    })
    void safeCall(Service.PanelLast()).then((last) => {
      if (!alive || !last || roleOf(last.context) !== 'main') return
      setRes(last)
      if (last.mode !== 'prompt' && last.sourceText) {
        textRef.current = last.sourceText
        sentRef.current = last.sourceText
        setText(last.sourceText)
      }
    })

    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (menuOpenRef.current) {
        setMenuOpen(false)
        return
      }
      void safeCall(Service.ClosePanel())
    }
    window.addEventListener('keydown', onEscape)

    return () => {
      alive = false
      offResult()
      offBusy()
      offCommand()
      offCfg()
      window.removeEventListener('keydown', onEscape)
    }
  }, [applyCfg, showNotice])

  const run = (
    instruction?: string,
    overrideLangs?: { sourceLang: string; targetLang: string },
    draft?: string,
  ) => {
    const value = (draft ?? text).trim()
    if (!value) {
      showNotice(t('请输入文字'), 'warning')
      boxRef.current?.focus()
      return
    }
    sentRef.current = value
    if (instruction) {
      void safeCall(Service.Prompt(value, instruction), showError)
      return
    }
    const forcedLang = forced && value === forced.text ? forced.code : ''
    const asked = overrideLangs?.sourceLang
    void safeCall(
      Service.Ask({
        context: 'main',
        mode: 'input',
        text: value,
        sourceLang: asked && asked !== 'auto' ? asked : forcedLang || source,
        targetLang: overrideLangs?.targetLang ?? target,
        dictionaryOnly: dictOnly,
      }),
      showError,
    )
  }

  const cancelAuto = useAutoQuery(text, !!cfg?.autoQueryTyping, sentRef, (value) =>
    run(undefined, undefined, value),
  )

  const shownDetected = resolveDetected(text.trim(), forced, typed, res)
  const detectedName = detectedLabel(shownDetected, (code) =>
    code === 'auto' ? t('自动检测') : langName(code, langNames) || code,
  )

  const speakLang = source !== 'auto' ? source : res?.sourceLang || res?.detected || ''

  const inputMenu = useInputMenu({
    box: boxRef,
    from: 'main',
    onChange: (next) => {
      wantSelect.current = false
      setText(next)
      textRef.current = next
    },
    onPasted: (next) => {
      cancelAuto()
      if (cfg?.autoQueryPaste) run(undefined, undefined, next)
      else sentRef.current = next.trim()
    },
    notice: (msg) => showNotice(msg, 'warning'),
    speakLang,
  })

  const useFont = (size: string) => {
    if (size === (cfgRef.current?.resultFont || '1')) return
    applyFontSize(size)
    if (cfgRef.current) cfgRef.current = { ...cfgRef.current, resultFont: size }
    setCfg((c) => (c ? { ...c, resultFont: size } : c))
    void safeCall(Service.SetResultFont(size), showError).then((ok) => {
      if (ok !== undefined) showNotice(t('字号 {n}/5', { n: size }), 'info')
    })
  }

  const stepFont = (delta: number) => {
    const order = ['1', '2', '3', '4', '5']
    const idx = order.indexOf(cfgRef.current?.resultFont || '1') + delta
    useFont(order[Math.min(order.length - 1, Math.max(0, idx))])
  }

  const flipPin = () => {
    pinPending.current = true
    void safeCall(Service.TogglePin(), showError).then((on) => {
      pinPending.current = false
      if (on === undefined) return
      setPinned(on)
      if (cfgRef.current) cfgRef.current = { ...cfgRef.current, pinned: on }
    })
  }

  const rewrite = (action: 'newline' | 'comments' | 'words') => {
    setMenuOpen(false)
    const value = (text.trim() || res?.sourceText || '').trim()
    if (!value) return
    void safeCall(Service.TransformText(value, action), showError).then((out) => {
      if (out === undefined) return
      textRef.current = out
      setText(out)
      boxRef.current?.focus()
    })
  }

  const favorite = () => {
    setMenuOpen(false)
    const query = (text.trim() || res?.sourceText || '').trim()
    if (!query) return
    void safeCall(
      Service.FavoriteQuery(
        query,
        res ? firstResult(res) : '',
        res?.detected ?? '',
        res?.targetLang || cfgRef.current?.targetLang || '',
      ),
      showError,
    ).then((ok) => {
      if (ok !== undefined) showNotice(t('已加入收藏'), 'success')
    })
  }

  const swap = () => {
    const plan = planSwap(res, text, source, target)
    switch (plan.kind) {
      case 'auto':
        stopSpeech()
        textRef.current = plan.text
        setText(plan.text)
        run(undefined, undefined, plan.text)
        break
      case 'reverse':
        stopSpeech()
        setSource(plan.from)
        setTarget(plan.to)
        textRef.current = plan.text
        setText(plan.text)
        void safeCall(SettingsService.SetSourceLang(plan.from), showError)
        void safeCall(SettingsService.SetTargetLang(plan.to), showError)
        run(undefined, { sourceLang: plan.from, targetLang: plan.to }, plan.text)
        break
      case 'pair':
        setSource(plan.to)
        setTarget(plan.from)
        void safeCall(SettingsService.SetSourceLang(plan.to), showError)
        void safeCall(Service.SetTargetLang(plan.from), showError)
        if (text.trim() !== '') {
          stopSpeech()
          run(undefined, { sourceLang: plan.to, targetLang: plan.from })
        }
        break
    }
  }

  const pickDetected = (code: string) => {
    if (code === shownDetected) return
    const value = (textRef.current || res?.sourceText || '').trim()
    if (!value) return
    setForced({ text: value, code })
    stopSpeech()
    run(undefined, { sourceLang: code, targetLang: target }, value)
  }

  const clearInput = () => {
    stopSpeech()
    setText('')
    textRef.current = ''
    boxRef.current?.focus()
  }

  const clearAll = () => {
    clearInput()
    sentRef.current = ''
    setRes(null)
    setNote('')
    setPermNeed('')
    void safeCall(Service.ForgetLast(), showError)
  }

  const copyQuery = () => {
    const query = (textRef.current || res?.sourceText || '').trim()
    if (!query) return
    void safeCall(Service.CopyText(query), () => showNotice(t('复制失败，请手动选择文字'), 'error')).then(
      (ok) => {
        if (ok === true) showNotice(t('已复制'), 'success')
        else if (ok === false) showNotice(t('复制失败，请手动选择文字'), 'error')
      },
    )
  }

  const copyFirst = () => {
    const first = res ? firstResult(res) : ''
    if (!first) return
    void safeCall(Service.CopyText(first), () => showNotice(t('复制失败，请手动选择文字'), 'error')).then(
      (ok) => {
        if (ok === true) showNotice(t('已复制'), 'success')
        else if (ok === false) showNotice(t('复制失败，请手动选择文字'), 'error')
      },
    )
  }

  const openExternal = (kind: QuickLink) => {
    const query = (textRef.current || res?.sourceText || '').trim()
    if (!query) {
      showNotice(t('请先输入要查询的文字'), 'warning')
      boxRef.current?.focus()
      return
    }
    void openQuickLink(quickLink(kind, query)).then((ok) => {
      if (!ok) showNotice(t(quickLinkFailure[kind]), 'warning')
    })
  }

  const openSettings = () => {
    void safeCall(Service.OpenSettings(), showError)
  }

  const openLogs = () => {
    void safeCall(Service.OpenLogs(), showError)
  }

  const closePanel = () => {
    void safeCall(Service.ClosePanel())
  }

  const retranslate = () => {
    stopSpeech()
    void safeCall(Service.ReTranslate(), showError)
  }

  usePanelShortcuts(cfg, {
    openSettings,
    openExternal,
    copyQuery,
    copyFirst,
    focusInput: (selectIfConfigured) => {
      boxRef.current?.focus()
      if (selectIfConfigured && cfg?.selectTextOnOpen) boxRef.current?.select()
    },
    clearInput,
    clearAll,
    stepFont,
    toggleSpeak: () => {
      const targetText = res?.sourceText || textRef.current.trim()
      if (!targetText) return
      const lang = res?.sourceText ? (res.detected ?? 'auto') : source
      void toggleSpeech(targetText, lang, false, (msg) => showNotice(msg, 'warning'))
    },
    swap,
    flipPin,
    closePanel,
    retranslate,
  })

  // Measure and auto-fit main window height via React refs.
  const fitTrigger = `${res?.id ?? 'empty'}|${res?.elapsedMs ?? 0}|${note}|${cfg?.resultFont ?? '1'}|${cfg?.windowConfig?.main?.input !== false}|${cfg?.windowConfig?.main?.langBar !== false}`
  useAutoFit({
    shellRef,
    contentRef,
    scrollInnerRef,
    paused: !!res?.partial,
    triggerKey: fitTrigger,
  })

  const ocrCount = (res?.ocr ?? []).length
  const trCount = (res?.translate ?? []).length
  const okCount = useMemo(
    () => (res?.translate ?? []).filter((x) => !x.error && !x.pending).length,
    [res],
  )
  const dictHits = useMemo(
    () => (res?.dict ?? []).filter((x) => !x.error && (x.entries ?? []).length > 0).length,
    [res],
  )
  const answeredIn =
    res && res.targetLang && target && res.targetLang !== target
      ? langName(res.targetLang, langNames) || res.targetLang
      : ''
  const canPrompt = (cfg?.translate ?? []).some((p) => p.enabled && aiKinds.has(p.kind))

  const enabledLinks = useMemo<QuickLink[]>(
    () => [
      ...(cfg?.showGoogleLink ? (['google'] as QuickLink[]) : []),
      ...(isMac && cfg?.showAppleDictLink ? (['apple'] as QuickLink[]) : []),
      ...(cfg?.showEudicLink ? (['eudic'] as QuickLink[]) : []),
    ],
    [cfg?.showGoogleLink, cfg?.showAppleDictLink, cfg?.showEudicLink],
  )

  return (
    <div ref={shellRef} className="td-panel">
      <TitleBar
        cfg={cfg}
        pinned={pinned}
        dictOnly={dictOnly}
        menuOpen={menuOpen}
        canFavorite={Boolean(res || text.trim())}
        onMenuOpenChange={setMenuOpen}
        onTogglePin={flipPin}
        onOpenExternal={openExternal}
        onCapture={() => void safeCall(Service.Start(), showError)}
        onSelection={() => void safeCall(Service.CatchSelection(), showError)}
        onClipboard={() => void safeCall(Service.ClipboardQuery(), showError)}
        onOpenHistory={() => void safeCall(Service.OpenHistory(), showError)}
        onOpenSettings={openSettings}
        onOpenLogs={openLogs}
        onFavorite={favorite}
        onRewrite={rewrite}
        onToggleDictOnly={() => setDictOnly((v) => !v)}
        onStepFont={stepFont}
        onClose={closePanel}
      />

      {cfg?.windowConfig?.main?.input !== false && (
        <ComposeBox
          boxRef={boxRef}
          cfg={cfg}
          text={text}
          source={source}
          speakLang={speakLang}
          busy={busy}
          hasResult={!!res}
          canPrompt={canPrompt}
          detectedName={detectedName}
          shownDetected={shownDetected}
          langs={langs}
          inputMenu={inputMenu.inputMenu}
          onContextMenu={inputMenu.onContextMenu}
          onChange={(next) => {
            wantSelect.current = false
            setText(next)
            textRef.current = next
          }}
          onPasteComplete={(next) => {
            if (cfg?.autoQueryPaste) {
              run(undefined, undefined, next)
            } else {
              sentRef.current = next.trim()
            }
          }}
          onCancelAuto={cancelAuto}
          onSubmit={(instruction) => run(instruction)}
          onClearAll={clearAll}
          onPickDetected={pickDetected}
          notice={(msg) => showNotice(msg, 'warning')}
        />
      )}

      {cfg?.windowConfig?.main?.langBar !== false && (
        <LanguageBar
          cfg={cfg}
          langs={langs}
          langNames={langNames}
          res={res}
          source={source}
          target={target}
          shownDetected={shownDetected}
          detectedName={detectedName}
          narrow={narrow}
          dictOnly={dictOnly}
          onSourceChange={(code) => {
            setSource(code)
            void safeCall(SettingsService.SetSourceLang(code), showError)
            if (text.trim() !== '') {
              stopSpeech()
              run(undefined, { sourceLang: code, targetLang: target })
            }
          }}
          onTargetChange={(code) => {
            setTarget(code)
            void safeCall(Service.SetTargetLang(code), showError)
          }}
          onSwap={swap}
          onToggleDictOnly={() => setDictOnly((v) => !v)}
        />
      )}

      {note && (
        <div className="td-panel-notice" data-fit-chrome="true">
          <Toast
            tone={noteTone}
            message={note}
            onDismiss={clearNotice}
            action={
              permNeed ? (
                <Button
                  size="sm"
                  onClick={() => void safeCall(Service.OpenPermission(permNeed), showError)}
                >
                  {t('打开系统设置')}
                </Button>
              ) : undefined
            }
          />
        </div>
      )}

      <main ref={contentRef} className="td-panel-main">
        {!res ? (
          <EmptyState
            cfg={cfg}
            onOpenSettings={openSettings}
            onPickQuery={(query) => {
              cancelAuto()
              wantSelect.current = false
              textRef.current = query
              setText(query)
              run(undefined, undefined, query)
            }}
          />
        ) : (
          <ResultColumns
            compact
            res={res}
            busy={busy}
            notice={(msg) => showNotice(msg, 'warning')}
            langNames={langNames}
            markdown={cfg?.markdownRender !== false}
            anki={!!cfg?.ankiEnabled}
            showSource={
              cfg?.windowConfig?.main?.input === false &&
              res.mode !== 'input' &&
              res.mode !== 'prompt'
            }
            links={enabledLinks}
            scrollInnerRef={scrollInnerRef}
          />
        )}
      </main>

      <PanelFooter
        cfg={cfg}
        res={res}
        busy={busy}
        okCount={okCount}
        trCount={trCount}
        ocrCount={ocrCount}
        dictHits={dictHits}
        answeredIn={answeredIn}
      />
    </div>
  )
}
