import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const script = readFileSync(
  new URL('../runtime/visuals/shortcuts.js', import.meta.url),
  'utf8',
)

function keyboard(referrer) {
  const actions = []
  let handler
  const window = {
    addEventListener(name, fn) {
      assert.equal(name, 'keydown')
      handler = fn
    },
    simulationShortcut(action) {
      actions.push(action)
    },
    postMessage(message, origin) {
      actions.push([message.tscreepsShortcut, origin])
    },
  }
  window.parent = referrer ? { postMessage: window.postMessage } : window
  const document = { referrer, querySelector: () => null }
  runInNewContext(script, { window, document, URL })
  return {
    actions,
    document,
    press(key, options = {}) {
      handler({ key, target: {}, ...options })
    },
  }
}

test('dashboard shortcuts leave typing, modal controls and browser commands alone', () => {
  const { actions, document, press } = keyboard()
  press('p')
  press('n')
  press('N', { shiftKey: true })
  press('Escape')
  for (const key of [
    'repeat',
    'ctrlKey',
    'altKey',
    'metaKey',
    'defaultPrevented',
    'isComposing',
  ])
    press('n', { [key]: true })
  press('n', { target: { isContentEditable: true } })
  press('p', { target: { closest: () => true } })
  document.querySelector = () => true
  press('n')
  assert.deepEqual(actions, ['toggle', 'step', 'ten', 'restore'])
})

test('embedded room sends only shortcut actions to the referring dashboard origin', () => {
  for (const host of ['localhost', '127.0.0.1']) {
    const origin = 'http://' + host + ':43140'
    const { actions, press } = keyboard(origin + '/')
    press('m')
    press('p')
    press('N', { shiftKey: true })
    assert.deepEqual(actions, [
      ['toggle', origin],
      ['ten', origin],
    ])
  }
  const other = keyboard('https://example.com/')
  other.press('p')
  assert.deepEqual(other.actions, [])
})
