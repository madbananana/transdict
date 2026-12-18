import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  requirementLabel,
  resetLocaleForTest,
  revealInFileManagerLabel,
  setLocale,
  t,
  uiLocale,
  useLocale,
} from './i18n'

function LocaleSample() {
  const locale = useLocale()
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="label">{t('设置')}</span>
      <span data-testid="pct">{t('{n}%', { n: 80 })}</span>
    </div>
  )
}

describe('i18n reactive service', () => {
  afterEach(() => {
    resetLocaleForTest('zh-CN')
  })

  it('switches locale reactively without reloading the window', () => {
    render(<LocaleSample />)
    expect(screen.getByTestId('locale')).toHaveTextContent('zh-CN')
    expect(screen.getByTestId('label')).toHaveTextContent('设置')

    act(() => {
      setLocale('en')
    })
    expect(uiLocale()).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByTestId('locale')).toHaveTextContent('en')
    expect(screen.getByTestId('label')).toHaveTextContent('Settings')
    expect(screen.getByTestId('pct')).toHaveTextContent('80%')
  })

  it('translates requirement badges and platform file manager labels', () => {
    resetLocaleForTest('zh-CN')
    expect(requirementLabel('built-in')).toBe('内置')
    expect(requirementLabel('no-key')).toBe('免密钥')
    expect(requirementLabel('cli')).toBe('命令行')
    expect(requirementLabel('key')).toBe('需密钥')
    expect(revealInFileManagerLabel({ isMac: true })).toBe('在 Finder 中显示')
    expect(revealInFileManagerLabel({ isMac: false, isWindows: true })).toBe('在文件资源管理器中显示')
    expect(revealInFileManagerLabel({ isMac: false, isWindows: false })).toBe('在文件管理器中显示')

    setLocale('en')
    expect(requirementLabel('built-in')).toBe('Built-in')
    expect(requirementLabel('no-key')).toBe('No key')
    expect(requirementLabel('cli')).toBe('CLI')
    expect(requirementLabel('key')).toBe('API key')
    expect(t('Anki Connect')).toBe('Anki Connect')
    expect(revealInFileManagerLabel({ isMac: true })).toBe('Reveal in Finder')
    expect(revealInFileManagerLabel({ isMac: false, isWindows: true })).toBe('Show in Explorer')
    expect(revealInFileManagerLabel({ isMac: false, isWindows: false })).toBe('Show in File Manager')
  })
})
