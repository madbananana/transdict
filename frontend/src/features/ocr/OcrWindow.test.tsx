import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetLocaleForTest } from '../../services/i18n'

const mocks = vi.hoisted(() => ({
  ocrPreview: vi.fn(),
  ocrWindowPinned: vi.fn(),
  setOCRWindowPinned: vi.fn(),
  copyText: vi.fn(),
  queryText: vi.fn(),
  closeOCR: vi.fn(),
  onCommand: vi.fn(() => () => undefined),
}))

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: {
      ...actual.Service,
      OCRPreview: mocks.ocrPreview,
      OCRWindowPinned: mocks.ocrWindowPinned,
      SetOCRWindowPinned: mocks.setOCRWindowPinned,
      CopyText: mocks.copyText,
      QueryText: mocks.queryText,
      CloseOCR: mocks.closeOCR,
    },
    onCommand: mocks.onCommand,
  }
})

import OcrWindow from './OcrWindow'

describe('OcrWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLocaleForTest('zh-CN')
    mocks.ocrWindowPinned.mockResolvedValue(false)
    mocks.copyText.mockResolvedValue(true)
    mocks.queryText.mockResolvedValue(undefined)
    mocks.ocrPreview.mockResolvedValue({
      image: 'data:image/png;base64,iVBORw0KGgo=',
      text: 'Hello world\nSecond line',
      outcomes: [
        {
          provider: 'apple',
          label: 'Apple Vision',
          blocks: [
            { text: 'Hello world', x: 10, y: 10, width: 100, height: 20, score: 0.99 },
            { text: 'Second line', x: 10, y: 40, width: 110, height: 20, score: 0.98 },
          ],
          elapsedMs: 42,
        },
      ],
      elapsedMs: 42,
    })
  })

  afterEach(() => cleanup())

  it('sends merged OCR text straight to main panel when clicking 翻译识别文本', async () => {
    render(<OcrWindow />)

    const translateBtn = await screen.findByRole('button', { name: '翻译识别文本' })
    fireEvent.click(translateBtn)

    await waitFor(() => {
      expect(mocks.queryText).toHaveBeenCalledWith('Hello world\nSecond line', 'main')
    })
  })

  it('uses compact English CTA label Translate text in en locale', async () => {
    resetLocaleForTest('en')
    render(<OcrWindow />)

    const translateBtn = await screen.findByRole('button', { name: 'Translate text' })
    fireEvent.click(translateBtn)

    await waitFor(() => {
      expect(mocks.queryText).toHaveBeenCalledWith('Hello world\nSecond line', 'main')
    })
  })
})
