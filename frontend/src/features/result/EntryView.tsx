// Structured & MDX/plain dictionary entry renderer.
// Fixes legacy first-definition duplication, uses unified singleton audio
// playback (services/audio.ts), DOM allowlist sanitization, and space/colon
// splitExchange handling.
import { useMemo } from 'react'
import { Icon } from '../../components'
import { phoneticKey, toggleAudioUrl, usePlayingKey, type Entry } from '../../services/api'
import { t, uiLocale } from '../../services/i18n'
import { sanitizeHtml } from '../../services/sanitize'
import { phones, splitExchange } from '../../lib/copy'
import { followLinks, type Notice } from './helpers'

function phoneLabel(lang: string): string {
  if (lang === 'US') return uiLocale() === 'en' ? 'US' : '美'
  if (lang === 'UK') return uiLocale() === 'en' ? 'UK' : '英'
  return lang
}

function phoneRank(lang: string): number {
  if (lang === 'US' || lang === '美') return 0
  if (lang === 'UK' || lang === '英') return 1
  return 2
}

function phoneText(p: { text: string; lang: string }): string {
  if (p.lang !== 'US' && p.lang !== 'UK') return p.text
  return p.text.replace(/^\[(.*)\]$/u, '/$1/')
}

function RelatedWord({
  item,
  onEdit,
}: {
  item: { value: string; conts?: string[] | null }
  onEdit?: (text: string) => void
}) {
  const text = (item.conts ?? []).join('；')
  return (
    <button type="button" className="td-dict-rel" onClick={() => onEdit?.(item.value)}>
      <span className="td-dict-rel__word">{item.value}</span>
      {text && <span className="td-dict-rel__desc">{text}</span>}
    </button>
  )
}

export interface EntryViewProps {
  entry: Entry
  notice?: Notice
  onEdit?: (text: string) => void
}

export function EntryView({ entry, notice, onEdit }: EntryViewProps) {
  const playingKey = usePlayingKey()

  // Skip repeating long sentence queries as a fake headword.
  const word = entry.word && (entry.word.trim().length <= 28 || entry.phonetics?.length) ? entry.word : ''
  const isProseOnly = !entry.definitions?.length && !entry.phonetics?.length && !!entry.text
  const isHtmlProse = isProseOnly && /[<>]/.test(entry.text ?? '')

  const sanitizedHtml = useMemo(() => {
    if (!isHtmlProse || !entry.text) return ''
    return sanitizeHtml(entry.text)
  }, [isHtmlProse, entry.text])

  if (isProseOnly && entry.text) {
    let plainBody = entry.text.replace(/\s*▸\s*/g, '\n▸ ').trim()
    const bar = plainBody.indexOf('|')
    if (entry.word && bar > 0 && plainBody.slice(0, bar).trim().toLowerCase() === entry.word.trim().toLowerCase()) {
      plainBody = plainBody.slice(bar + 1).trim()
    }
    return (
      <div className="td-entry">
        {word && <div className="td-entry__word">{word}</div>}
        {isHtmlProse ? (
          <div
            className="td-prose td-entry__mdx"
            onClick={followLinks}
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        ) : (
          <div className="td-prose td-entry__plain">{plainBody}</div>
        )}
      </div>
    )
  }

  const spoken = phones(entry)
  const phonesShown = [...spoken].sort((a, b) => phoneRank(a.lang) - phoneRank(b.lang))

  return (
    <div className="td-entry">
      {(word || (entry.exams && entry.exams.length > 0)) && (
        <div className="td-entry__head">
          {word && <div className="td-entry__word">{word}</div>}
          {entry.exams && entry.exams.length > 0 && (
            <div className="td-entry__exams">
              {entry.exams.map((exam) => (
                <span className="td-badge" key={exam}>
                  {exam}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {phonesShown.length > 0 && (
        <div className="td-entry__phones">
          {phonesShown.map((p, i) => {
            const pKey = p.audio ? phoneticKey(p.audio, p.lang) : ''
            const isPlaying = !!pKey && playingKey === pKey
            const content = (
              <>
                {p.lang && <span className="td-phone__lang">{phoneLabel(p.lang)}</span>}
                <span className="td-phone__sym">{phoneText(p)}</span>
                {p.audio && <Icon name={isPlaying ? 'stop' : 'speaker'} size={12} />}
              </>
            )
            if (!p.audio) {
              return (
                <span className="td-phone" key={i}>
                  {content}
                </span>
              )
            }
            const ariaLabel = `${isPlaying ? t('停止播放音频') : t('播放音频')} ${phoneLabel(p.lang)}`.trim()
            return (
              <button
                type="button"
                className={`td-phone td-phone--playable${isPlaying ? ' is-playing' : ''}`}
                key={i}
                title={ariaLabel}
                aria-label={ariaLabel}
                aria-pressed={isPlaying}
                onClick={() => void toggleAudioUrl(p.audio!, pKey, notice)}
              >
                {content}
              </button>
            )
          })}
        </div>
      )}

      {entry.definitions && entry.definitions.length > 0 && (
        <div className="td-entry__senses">
          {entry.definitions.map((d, i) => (
            <div className="td-sense" key={i}>
              <div className="td-sense__line">
                {d.pos && <span className="td-sense__pos">{d.pos}</span>}
                <span className="td-sense__def">{(d.meanings ?? []).join('；')}</span>
              </div>
              {d.examples && d.examples.length > 0 && (
                <div className="td-sense__examples">
                  {d.examples.map((ex, j) => (
                    <div className="td-sense__eg" key={j}>
                      {ex}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {entry.exchange && entry.exchange.length > 0 && (
        <div className="td-entry__exchange">
          {entry.exchange.filter(Boolean).map((raw, i) => {
            const [name, value] = splitExchange(raw)
            return (
              <div className="td-wf" key={i}>
                {name && <span className="td-wf__name">{name}</span>}
                {value && (
                  <button type="button" className="td-wf__val" onClick={() => onEdit?.(value)}>
                    {value}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {entry.synonyms && entry.synonyms.length > 0 && (
        <div className="td-dictsec">
          <div className="td-dictsec__title">{t('同义词')}</div>
          {entry.synonyms.map((s, i) => (
            <div className="td-syno" key={i}>
              {s.pos && <span className="td-sense__pos">{s.pos}</span>}
              <span className="td-syno__words">
                {(s.words ?? []).map((w, j) => (
                  <button type="button" className="td-word-pill" key={j} onClick={() => onEdit?.(w)}>
                    {w}
                  </button>
                ))}
              </span>
              {s.tran && <span className="td-dictsec__dim">{s.tran}</span>}
            </div>
          ))}
        </div>
      )}

      {entry.phrases && entry.phrases.length > 0 && (
        <div className="td-dictsec">
          <div className="td-dictsec__title">{t('短语')}</div>
          {entry.phrases.map((p, i) => (
            <div className="td-phrase" key={i}>
              <button type="button" className="td-word-pill" onClick={() => onEdit?.(p.headword)}>
                {p.headword}
              </button>
              {p.translation && <span className="td-dictsec__dim">{p.translation}</span>}
            </div>
          ))}
        </div>
      )}

      {entry.etymology ? (
        <div className="td-dictsec">
          <div className="td-dictsec__title">{t('词源')}</div>
          <div className="td-entry__etym">{entry.etymology}</div>
        </div>
      ) : null}

      {entry.web && entry.web.length > 0 && (
        <div className="td-dictsec td-dictsec--rels">
          {entry.web.map((w, i) => (
            <RelatedWord key={`w${i}`} item={w} onEdit={onEdit} />
          ))}
        </div>
      )}

      {entry.related && entry.related.length > 0 && (
        <div className="td-dictsec td-dictsec--rels">
          {entry.related.map((w, i) => (
            <RelatedWord key={`r${i}`} item={w} onEdit={onEdit} />
          ))}
        </div>
      )}

      {entry.examples && entry.examples.length > 0 && (
        <div className="td-dictsec td-sentences">
          {entry.examples.map((ex, i) => (
            <div className="td-sentence" key={i}>
              <div className="td-sentence__src">{ex.source}</div>
              {ex.translation && <div className="td-sentence__tr">{ex.translation}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
