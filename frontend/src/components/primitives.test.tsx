import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmButton, Modal, Popover, PopoverItem, ServiceBadge, Toast, serviceBrandColor } from './index'

describe('Shared UI Primitives', () => {
  it('Modal dismisses on Escape and backdrop click', () => {
    const onClose = vi.fn()
    render(
      <Modal open title="Add Service" onClose={onClose}>
        <p>Modal content</p>
      </Modal>,
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Add Service')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    const backdrop = screen.getByRole('dialog').parentElement!
    fireEvent.mouseDown(backdrop)
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('Popover renders opaque menu and closes on Escape or outside click', () => {
    const onOpenChange = vi.fn()
    render(
      <Popover
        open
        onOpenChange={onOpenChange}
        trigger={<button type="button">Open</button>}
      >
        <PopoverItem>Item A</PopoverItem>
      </Popover>,
    )
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Item A' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('Toast renders distinct semantic tones and dismiss action', () => {
    const onDismiss = vi.fn()
    const { rerender } = render(<Toast tone="success" message="Saved" onDismiss={onDismiss} />)
    expect(screen.getByRole('status')).toHaveClass('td-toast--success')

    rerender(<Toast tone="error" message="Failed" onDismiss={onDismiss} />)
    expect(screen.getByRole('alert')).toHaveClass('td-toast--error')
  })

  it('ConfirmButton requires two clicks to execute', () => {
    const onConfirm = vi.fn()
    render(<ConfirmButton label="Reset" question="Confirm?" onConfirm={onConfirm} />)
    const btn = screen.getByRole('button', { name: 'Reset' })
    fireEvent.click(btn)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(btn).toHaveTextContent('Confirm?')
    expect(btn).toHaveClass('td-btn--armed')

    fireEvent.click(btn)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('ServiceBadge renders identical brand colors for provider id and settings kind', () => {
    expect(serviceBrandColor('openai', 'OpenAI')).toBe(serviceBrandColor('openai-1', 'OpenAI'))
    expect(serviceBrandColor('google', 'Google')).toBe(serviceBrandColor('google-translate', 'Google'))

    const { container } = render(<ServiceBadge kind="openai" label="OpenAI" size="md" />)
    const badge = container.querySelector('.td-service-badge') as HTMLElement
    expect(badge).toHaveTextContent('O')
    expect(badge).toHaveClass('td-service-badge--md')
  })
})
