function selectedQuery(): HTMLTextAreaElement | HTMLInputElement | null {
  const el = document.activeElement
  if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) return null
  return el.selectionStart === el.selectionEnd ? null : el
}

export function copySelection(): boolean {
  if (!selectedQuery()) {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.toString()) return false
  }
  return document.execCommand('copy')
}

export function cutSelection(): boolean {
  return selectedQuery() ? document.execCommand('cut') : false
}
