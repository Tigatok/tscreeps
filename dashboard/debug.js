// The dashboard only renders data. The XXScreeps player isolate runs expressions.
const element = (tag, text, css) => {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (css) node.className = css
  return node
}
const openPaths = (box) =>
  new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.path))
function inspectValue(value, path, expanded) {
  if (value?.entries && Array.isArray(value.entries)) {
    const box = element('details', null, 'object')
    box.dataset.path = JSON.stringify(path)
    const preview = value.entries
      .slice(0, 3)
      .map(([key]) => key)
      .join(', ')
    const more = value.more || value.entries.length > 3 ? '…' : ''
    box.append(element('summary', value.label + ' { ' + preview + more + ' }'))
    for (const [key, child] of value.entries) {
      const row = element('div', null, 'property')
      row.append(
        element('span', key, 'key'),
        inspectValue(child, [...path, key], expanded),
      )
      box.append(row)
    }
    if (value.more) box.append(element('span', '… preview truncated', 'dim'))
    box.open = expanded.has(box.dataset.path)
    return box
  }
  const type = value === null ? 'special' : typeof value
  return element(
    'span',
    value?.text ?? JSON.stringify(value),
    'literal ' + type,
  )
}

function consoleResult(row, expanded) {
  const line = element('div', null, 'evaluation')
  const input = element('button', row.expr, 'reuse')
  input.title = 'Copy to input'
  input.onclick = () => {
    field.value = row.expr
    historyIndex = null
    field.focus()
    inputState()
  }
  const output = element('div', null, 'result')
  output.append(
    row.failure != null
      ? element('span', row.failure, 'failedResult')
      : inspectValue(row.value, ['eval', row.tick], expanded),
  )
  line.append(element('time', '#' + row.tick), input, output)
  return line
}

let debugWorld,
  historyIndex,
  draft = '',
  viewTick = null,
  requestKey,
  pinsKey
const field = $('expression')
const isStopped = (s) => !s.running && s.target == null && !s.remaining
const canDebug = () => state?.ready && connected && !busy && !state.resetting
const complete = () => {
  const text = field.value.trim()
  if (!text) return ''
  return (
    [
      'Game.time',
      'Game.creeps',
      'Game.rooms',
      'Game.spawns',
      'Game.spawns.Spawn1',
      'Game.spawns.Spawn1.pos',
      'Object.keys(Game.creeps)',
      'Object.keys(Game.rooms)',
      'Memory',
      'Memory.creeps',
      'Memory.rooms',
      'Memory.runs',
      ...(state.commands ?? []),
    ].find((name) => name !== text && name.startsWith(text)) ?? ''
  )
}
function inputState() {
  if (!state?.worldId) return
  const expr = field.value.trim()
  const paused = isStopped(state)
  const enabled = canDebug() && !state.buildError && !!expr
  const pinned = state.pins?.includes(expr)
  $('pin').disabled = !enabled || (!pinned && state.pins?.length >= 8)
  $('pin').title = pinned
    ? 'Remove this expression'
    : 'Evaluate on each future tick. Side effects repeat.'
  put('pin', pinned ? 'Unpin' : 'Pin')
  $('evaluate').disabled = !enabled || state.refreshing || !!state.pending
  put('evaluate', paused ? 'Evaluate & step' : 'Evaluate')
  const suggestion = complete()
  put(
    'replHint',
    state.refreshing
      ? 'Step once to finish reloading the sandbox.'
      : state.pending
        ? 'Queued for the next tick…'
        : suggestion
          ? 'Tab → ' + suggestion + '  ·  ↑ ↓ history'
          : 'JS runs after loop() and can change this world. Pins repeat every tick.',
  )
}
field.oninput = () => {
  historyIndex = null
  inputState()
}
field.onkeydown = (e) => {
  if (e.key === 'Tab' && !e.shiftKey && complete()) {
    e.preventDefault()
    field.value = complete()
    historyIndex = null
    inputState()
  }
  if (!['ArrowUp', 'ArrowDown'].includes(e.key) || !state.commands?.length)
    return
  e.preventDefault()
  const list = state.commands
  if (historyIndex === null) {
    historyIndex = list.length
    draft = field.value
  }
  historyIndex = Math.max(
    0,
    Math.min(list.length, historyIndex + (e.key === 'ArrowUp' ? -1 : 1)),
  )
  field.value = list[historyIndex] ?? draft
  field.setSelectionRange(field.value.length, field.value.length)
  inputState()
}
async function runProbe(action, expr) {
  const world = debugWorld
  const ok = await command(action, {
    expr,
    generation: state.generation,
    step: isStopped(state),
  })
  if (!ok || world !== debugWorld) return
  historyIndex = null
  if (action === 'eval') {
    if (field.value.trim() === expr) field.value = ''
    field.focus()
    $('lines').scrollTop = 0
  } else if (action === 'pin') {
    viewTick = null
    select('watches')
  }
  inputState()
}
$('repl').onsubmit = (e) => {
  e.preventDefault()
  if (!$('evaluate').disabled) void runProbe('eval', field.value.trim())
}
$('pin').onclick = () => {
  const expr = field.value.trim()
  void runProbe(state.pins.includes(expr) ? 'unpin' : 'pin', expr)
}

function trend(values) {
  const spark = element('span', null, 'spark')
  const numbers = values.filter((n) => n != null)
  const low = Math.min(...numbers),
    high = Math.max(...numbers)
  for (const n of values) {
    const bar = element('b')
    bar.style.height =
      n == null
        ? '0'
        : low === high
          ? '50%'
          : 10 + (90 * (n - low)) / (high - low) + '%'
    spark.append(bar)
  }
  spark.title = 'Recent values · ' + values.map((v) => v ?? '—').join(', ')
  return spark
}
function drawWatches(frame) {
  const box = $('watched'),
    expanded = openPaths(box)
  const scroll = box.scrollTop
  box.replaceChildren()
  const { tick, first, rows, series, pause } = frame
  const notes = [
    viewTick === null ? 'Following latest' : 'History only · world unchanged',
    'Build ' + (frame.revision ?? '—'),
    'Ticks ' + first + '–' + frame.last,
  ]
  if (pause) notes.push(pause.reason)
  if (frame.truncated) notes.push('Watch limit reached')
  put('watchInfo', notes.join('   /   '))
  if (!rows.length) {
    const help = element('div', null, 'watchEmpty')
    help.append(
      element('strong', 'No watches at tick ' + tick),
      element(
        'span',
        'Pin an expression in Console or capture a local variable in your bot.',
      ),
      element('code', 'debug.watch({ count })'),
    )
    box.append(help)
    return
  }
  const header = element('div', null, 'watchRow watchLabels')
  for (const label of ['Name', 'Value', 'Previous', 'Change', 'Trend'])
    header.append(element('span', label))
  box.append(header)
  rows.forEach((row, i) => {
    const line = element('div', null, 'watchRow')
    const name = element('span', row.name, 'watchName')
    name.title = row.pin
      ? 'Pinned console expression'
      : 'Captured by debug.watch'
    if (row.pin) name.prepend(element('small', '◆ '))
    line.append(
      name,
      row.failure != null
        ? element('span', row.failure, 'failedResult')
        : inspectValue(row.value, [row.pin ?? false, row.name], expanded),
    )
    const values = series[i]
    const previous = values?.at(-2)
    const delta = previous != null ? row.value - previous : null
    line.append(
      element('span', previous ?? '—', 'dim'),
      element(
        'span',
        delta == null
          ? '—'
          : (delta > 0 ? '+' : '') + Number(delta.toPrecision(5)),
        delta ? 'changed' : 'dim',
      ),
      values ? trend(values) : element('span', '—', 'dim'),
    )
    box.append(line)
  })
  box.scrollTop = scroll
}
async function loadWatches(force) {
  const s = state
  if (s.tick == null || !connected) return
  const tick = viewTick ?? s.tick
  const key = [debugWorld, tick, viewTick == null].join('/')
  if (!force && requestKey === key) return
  requestKey = key
  try {
    const res = await fetch(
      '/watches?generation=' + s.generation + '&tick=' + tick,
      {
        headers: { 'X-TScreeps-World': s.worldId, 'X-TScreeps-Session': s.id },
        signal: AbortSignal.timeout(2500),
      },
    )
    if (!res.ok) throw Error()
    const data = await res.json()
    if (key === requestKey) drawWatches(data)
  } catch {
    if (key === requestKey) {
      requestKey = null
      put('watchInfo', 'Snapshot unavailable. Choose a more recent tick.')
    }
  }
}
function timeline(force) {
  const s = state
  const first = s.historyStart ?? 0,
    last = s.tick ?? 0
  if (viewTick !== null && viewTick < first) {
    viewTick = first
    notify('Older watch snapshots have expired.')
  }
  const tick = viewTick ?? last
  for (const id of ['watchTick', 'scrub']) {
    const input = $(id)
    input.min = first
    input.max = last
    if (id === 'scrub' || input !== document.activeElement) input.value = tick
  }
  $('prevTick').disabled = tick <= first
  $('nextTick').disabled = tick >= last
  $('follow').disabled = viewTick == null
  const pins = JSON.stringify(s.pins)
  if (pinsKey !== pins) {
    pinsKey = pins
    $('pins').hidden = !s.pins?.length
    $('pins').replaceChildren(
      ...(s.pins ?? []).map((expr) => {
        const b = element('button', expr + '  ×')
        b.title = 'Unpin ' + expr
        b.onclick = () => runProbe('unpin', expr)
        return b
      }),
    )
  }
  for (const b of $('pins').children) b.disabled = !canDebug()
  void loadWatches(force)
}
function seek(tick) {
  if (tick !== null)
    tick = Math.min(state.tick, Math.max(state.historyStart, Math.round(tick)))
  viewTick = tick
  timeline(true)
}
$('prevTick').onclick = () => seek((viewTick ?? state.tick) - 1)
$('nextTick').onclick = () => seek((viewTick ?? state.tick) + 1)
$('scrub').oninput = (e) => seek(e.target.valueAsNumber)
$('watchTick').onchange = (e) => {
  if (Number.isFinite(e.target.valueAsNumber)) seek(e.target.valueAsNumber)
  e.target.blur()
}
$('follow').onclick = () => seek(null)
$('inspectPause').onclick = () => {
  select('watches')
  seek(state.pausedBy.tick)
  $('tabs').scrollIntoView({ block: 'nearest' })
}
function debuggerPanel(force) {
  const s = state
  const key = s.worldId + '/' + s.generation
  if (debugWorld !== key) {
    debugWorld = key
    historyIndex = viewTick = requestKey = pinsKey = null
    field.value = draft = ''
    $('watched').replaceChildren()
    put('watchInfo', 'Waiting for the next tick…')
  }
  const count = s.watchCount ?? 0
  $('watchCount').hidden = !count
  put('watchCount', count)
  $('pauseBanner').hidden = !s.pausedBy
  if (s.pausedBy) {
    const { tick, reason, at } = s.pausedBy
    put(
      'pauseReason',
      'Paused after tick ' + tick + ' · ' + reason + (at ? ' · ' + at : ''),
    )
  }
  $('feed').dataset.active = active
  $('watchPanel').hidden = active !== 'watches'
  $('lines').hidden = active === 'watches'
  $('repl').hidden = active !== 'console'
  if (active === 'console') inputState()
  if (active === 'watches') timeline(force)
}
