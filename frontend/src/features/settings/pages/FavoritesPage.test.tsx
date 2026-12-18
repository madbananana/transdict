import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetLocaleForTest } from '../../../services/i18n'

const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  historyServices: vi.fn(),
  starHistory: vi.fn(),
  deleteHistory: vi.fn(),
  clearFavorites: vi.fn(),
  clearHistory: vi.fn(),
  saveHistoryFile: vi.fn(),
  queryText: vi.fn(),
  onCommand: vi.fn(() => () => undefined),
}))

vi.mock('../../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/api')>()
  return {
    ...actual,
    Service: {
      ...actual.Service,
      History: mocks.history,
      HistoryServices: mocks.historyServices,
      StarHistory: mocks.starHistory,
      DeleteHistory: mocks.deleteHistory,
      ClearFavorites: mocks.clearFavorites,
      ClearHistory: mocks.clearHistory,
      SaveHistoryFile: mocks.saveHistoryFile,
      QueryText: mocks.queryText,
    },
    onCommand: mocks.onCommand,
  }
})

import { FavoritesPage } from './FavoritesPage'

describe('FavoritesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLocaleForTest('zh-CN')
    mocks.historyServices.mockResolvedValue([
      { name: 'google', label: 'Google 翻译', entries: 5 },
      { name: 'openai', label: 'OpenAI', entries: 3 },
    ])
    mocks.history.mockResolvedValue([
      {
        id: 'row-1',
        kind: 'translate',
        context: 'main',
        source: 'ephemeral',
        target: '短暂的',
        services: ['google'],
        favorite: true,
        createdAt: 1_700_000_000,
      },
      {
        id: 'row-2',
        kind: 'translate',
        context: 'main',
        source: 'ubiquitous',
        target: '无处不在的',
        services: ['openai'],
        favorite: false,
        createdAt: 1_700_000_500,
      },
    ])
    mocks.starHistory.mockResolvedValue(false)
    mocks.saveHistoryFile.mockResolvedValue('/tmp/export.csv')
  })

  afterEach(() => cleanup())

  it('wires search input, service filter dropdown, star toggle, and export popover cleanly', async () => {
    const setStatus = vi.fn()
    render(<FavoritesPage setStatus={setStatus} />)

    await screen.findByText('ephemeral')

    // Filter by search input.
    const searchInput = screen.getByLabelText('搜索历史或收藏…')
    fireEvent.change(searchInput, { target: { value: 'ephem' } })
    await waitFor(() => {
      expect(mocks.history).toHaveBeenCalledWith('ephem', true, '', 2000)
    })

    // Filter by service dropdown.
    const serviceSelect = screen.getByLabelText('按服务筛选')
    await screen.findByRole('option', { name: 'Google 翻译 (5)' })
    fireEvent.change(serviceSelect, { target: { value: 'google' } })
    await waitFor(() => {
      expect(mocks.history).toHaveBeenCalledWith('ephem', true, 'google', 2000)
    })

    // Toggle star on first row.
    const unstarBtn = screen.getByRole('button', { name: '取消收藏' })
    fireEvent.click(unstarBtn)
    await waitFor(() => {
      expect(mocks.starHistory).toHaveBeenCalledWith('row-1')
    })
    expect(setStatus).toHaveBeenCalledWith('已取消收藏', 'success')

    // Open Export Popover and trigger export.
    fireEvent.click(screen.getByRole('button', { name: '导出' }))
    const exportFavItem = screen.getByRole('menuitem', { name: '导出收藏' })
    fireEvent.click(exportFavItem)
    await waitFor(() => {
      expect(mocks.saveHistoryFile).toHaveBeenCalledWith('ephem', true, 'google', 'csv')
    })
  })
})
