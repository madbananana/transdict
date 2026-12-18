// Compact adaptive ComposeBox with instant Copy checkmark feedback, unified
// TTS playback, DetectChip, collapsible AI Prompt drawer (collapsed by default),
// and rAF-scheduled paste caret restoration.
import { useEffect, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { Button, Icon, IconButton } from '../../components'
import { Service, accelHint, safeCall, toggleSpeech, usePlayingKey, type Config, type Lang } from '../../services/api'
import { t } from '../../services/i18n'
import { speechKey } from '../../lib/speech'
import { DetectChip } from './DetectChip'

export interface ComposeBoxProps {
  boxRef: RefObject<HTMLTextAreaElement>
  cfg: Config | null
  text: string
  source: string
  speakLang: string
  busy: string
  hasResult: boolean
  canPrompt: boolean
  detectedName: string
  shownDetected: string
  langs: Lang[]
  inputMenu: ReactNode
  onContextMenu: (e: MouseEvent<HTMLTextAreaElement>) => void
  onChange: (next: string) => void
  onPasteComplete: (next: string) => void
  onCancelAuto: () => void
  onSubmit: (instruction?: string) => void
  onClearAll: () => void
  onPickDetected: (code: string) => void
  notice: (msg: string) => void
}

function aiPresets(): { id: string; label: string; text: string }[] {
  return [
    { id: 'polish', label: t('润色'), text: t('在不改变原意的前提下润色下面的文字，使其更地道、通顺：') },
    { id: 'summarize', label: t('总结'), text: t('用三句以内的中文总结下面的文字：') },
    { id: 'formal', label: t('更正式'), text: t('把下面的文字改写得更正式、书面化：') },
    { id: 'casual', label: t('更口语'), text: t('把下面的文字改写得更口语、自然：') },
    { id: 'fix', label: t('纠错'), text: t('纠正下面文字中的拼写、语法与标点错误，只输出修改后的文字：') },
    { id: 'expand', label: t('扩写'), text: t('在保持原意的前提下扩写下面的文字：') },
  ]
}

export function ComposeBox({
  boxRef,
  cfg,
  text,
  source,
  speakLang,
  busy,
  hasResult,
  canPrompt,
  detectedName,
  shownDetected,
  langs,
  inputMenu,
  onContextMenu,
  onChange,
  onPasteComplete,
  onCancelAuto,
  onSubmit,
  onClearAll,
  onPickDetected,
  notice,
}: ComposeBoxProps) {
  const [copied, setCopied] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [customPrompt, setCustomPrompt] = useState('')
  const playing = usePlayingKey()
  const currentSpeakKey = speechKey(text, speakLang || 'auto', false)
  const isSpeaking = !!text && playing === currentSpeakKey
  const charCount = Array.from(text).length

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])

  // Compact initial height (58px) that grows smoothly up to 140px for paragraphs.
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    el.style.height = 'auto'
    const maxHeight = Math.min(140, Math.max(100, Math.floor((window.innerHeight || 600) * 0.28)))
    el.style.height = `${Math.min(maxHeight, Math.max(58, el.scrollHeight))}px`
  }, [text, boxRef])

  // Collapse AI drawer if AI providers are disabled.
  useEffect(() => {
    if (!canPrompt) setAiOpen(false)
  }, [canPrompt])

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault()
    onCancelAuto()
    const pasted = e.clipboardData.getData('text').trim()
    if (!pasted) return
    const el = e.currentTarget
    const start = el.selectionStart ?? text.length
    const end = el.selectionEnd ?? text.length
    const next = text.slice(0, start) + pasted + text.slice(end)
    const nextCaret = start + pasted.length
    onChange(next)
    // Schedule caret restoration after React commits the controlled value.
    requestAnimationFrame(() => {
      const target = boxRef.current
      if (!target) return
      target.setSelectionRange(nextCaret, nextCaret)
    })
    onPasteComplete(next)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.metaKey || e.ctrlKey) return
    if (e.key !== 'Enter' || e.shiftKey) return
    if (e.nativeEvent.isComposing) return
    e.preventDefault()
    onCancelAuto()
    onSubmit()
  }

  const handleCopy = () => {
    if (!text) return
    void safeCall(Service.CopyText(text), () => notice(t('复制失败，请手动选择文字'))).then((ok) => {
      if (ok) setCopied(true)
      else if (ok === false) notice(t('复制失败，请手动选择文字'))
    })
  }

  const runCustomPrompt = () => {
    const prompt = customPrompt.trim()
    if (!prompt || !text.trim()) return
    onSubmit(prompt)
  }

  const presets = aiPresets()

  return (
    <section className="td-compose" data-fit-chrome="true">
      <textarea
        ref={boxRef}
        className="td-compose__input"
        value={text}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        placeholder={t('输入内容，Enter 查询，Shift + Enter 换行')}
        onChange={(e) => onChange(e.target.value)}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        onBlur={onCancelAuto}
        onContextMenu={onContextMenu}
      />
      {inputMenu}

      <div className="td-compose__bar">
        <div className="td-compose__tools">
          <IconButton
            size="sm"
            active={isSpeaking}
            label={isSpeaking ? t('停止播放音频') : t('播放音频')}
            tooltip={`${isSpeaking ? t('停止播放音频') : t('播放音频')}${accelHint(cfg, 'play')}`}
            disabled={!text}
            onClick={() => void toggleSpeech(text, speakLang || 'auto', false, notice)}
          >
            <Icon name={isSpeaking ? 'stop' : 'speaker'} size={14} />
          </IconButton>

          <IconButton
            size="sm"
            active={copied}
            label={copied ? t('已复制') : t('拷贝文本')}
            tooltip={`${copied ? t('已复制') : t('拷贝文本')}${accelHint(cfg, 'copy')}`}
            disabled={!text}
            onClick={handleCopy}
          >
            <Icon name={copied ? 'check' : 'copy'} size={14} />
          </IconButton>

          {(text || hasResult) && (
            <IconButton
              size="sm"
              label={t('清空')}
              tooltip={`${t('清空')}${accelHint(cfg, 'clearAll')}`}
              onClick={onClearAll}
            >
              <Icon name="close" size={13} />
            </IconButton>
          )}

          {detectedName && (
            <DetectChip
              label={detectedName}
              current={shownDetected}
              disabled={source !== 'auto'}
              langs={langs}
              onPick={onPickDetected}
            />
          )}

          {!detectedName && charCount > 0 && (
            <span className="td-compose__count">{t('{n} 字', { n: charCount })}</span>
          )}
        </div>

        <div className="td-compose__submit">
          {canPrompt && (
            <button
              type="button"
              className={`td-chip td-compose__ai-toggle${aiOpen ? ' is-active' : ''}`}
              aria-expanded={aiOpen}
              title={t('AI 指令')}
              onClick={() => setAiOpen((v) => !v)}
            >
              <Icon name="sparkles" size={12} />
              <span>{t('AI 改写')}</span>
            </button>
          )}

          <Button
            variant="primary"
            size="sm"
            className="td-compose__go"
            disabled={!text.trim() || !!busy}
            onClick={() => {
              onCancelAuto()
              onSubmit()
            }}
          >
            <span>{t('翻译')}</span>
            <span className="td-compose__enter" aria-hidden="true">
              ↵
            </span>
          </Button>
        </div>
      </div>

      {canPrompt && aiOpen && (
        <div className="td-compose__ai-drawer">
          <div className="td-compose__ai-presets">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="td-chip td-compose__ai-chip"
                disabled={!text.trim() || !!busy}
                onClick={() => onSubmit(preset.text)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="td-compose__ai-custom">
            <input
              type="text"
              className="td-input td-compose__ai-input"
              value={customPrompt}
              placeholder={t('自定义 AI 指令，Enter 执行…')}
              aria-label={t('AI 指令')}
              onChange={(e) => setCustomPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  runCustomPrompt()
                }
              }}
            />
            <Button
              size="sm"
              disabled={!customPrompt.trim() || !text.trim() || !!busy}
              onClick={runCustomPrompt}
            >
              <Icon name="sparkles" size={12} />
              <span>{t('查询')}</span>
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
