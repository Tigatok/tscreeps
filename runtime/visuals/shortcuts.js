// Shared by the dashboard and embedded room. Never forward typed text.
window.addEventListener('keydown', (event) => {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    document.querySelector(
      'dialog[open], [popover]:popover-open, [role="dialog"][aria-modal="true"]',
    )
  )
    return
  const key = event.key.toLowerCase()
  if (
    key !== 'escape' &&
    (event.target.isContentEditable ||
      event.target.closest?.(
        'input, textarea, select, [role="textbox"], [role="combobox"]',
      ))
  )
    return
  let action
  if (key === 'p' && !event.shiftKey) action = 'toggle'
  else if (key === 'n') action = event.shiftKey ? 'ten' : 'step'
  else if (key === 'escape' && !event.shiftKey) action = 'restore'
  else return

  if (window.parent === window) {
    window.simulationShortcut?.(action)
  } else if (
    /^http:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(document.referrer)
  ) {
    window.parent.postMessage(
      { tscreepsShortcut: action },
      new URL(document.referrer).origin,
    )
  }
})
