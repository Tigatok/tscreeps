const $ = (id) => document.getElementById(id)
const icons = {
  watch: 'M2 12Q12 -3 22 12Q12 27 2 12M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  settings: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z',
  square: 'M5 5h14v14H5z',
  map: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  room: 'M3 4h18v13H3zM8 21h8M12 18v3M4 8h16',
  topology: 'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4M5 16v-4h14v4',
  computer: 'M4 4h16v12H4zM2 20h20',
  step: 'M5 4l11 8-11 8zM19 4v16',
  play: 'M6 4l13 8-13 8z',
  pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
  power: 'M12 2v10M6 5a9 9 0 1 0 12 0',
  reset: 'M3 4v6h6M3.4 10a8.7 8.7 0 1 1 1.3 7',
  down: 'M6 9l6 6 6-6',
  bolt: 'M14 2 4 14h7l-1 8 10-13h-7z',
  cursor: 'M4 4l16 6-7 3-3 7zM14 14l6 6',
  db: 'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0M3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  clock: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 6v6l4 2',
  server: 'M2 3h20v7H2zM2 14h20v7H2zM6 6.5h1m-1 11h1',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  activity: 'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
  terminal: 'M3 6l6 6-6 6m9 0h8',
  external: 'M13 3h8v8M10 14 21 3m-12 2H4v15h15v-5',
}
function icon(name) {
  const i = document.createElement('i')
  i.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    icons[name] +
    '"/></svg>'
  return i
}
for (const el of document.querySelectorAll('[data-icon]'))
  el.replaceChildren(...icon(el.dataset.icon).childNodes)
for (let k = 1; k < 10; k++) {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  line.setAttribute(
    'd',
    'M' +
      (14 + k * 8) +
      ' ' +
      (55 - 4 * k) +
      'l80 40M' +
      (14 + k * 8) +
      ' ' +
      (55 + 4 * k) +
      'l80 -40',
  )
  $('grid').append(line)
}

let state,
  active = 'events',
  busy = false,
  roomGeneration = -1,
  connected = false
const put = (id, value) => {
  if ($(id).textContent !== String(value)) $(id).textContent = value
}
const bytes = (n) => (n > 1023 ? (n / 1024).toFixed(1) + ' KB' : n + ' B')
const url = () => 'http://127.0.0.1:' + state.gamePort + '/room/' + state.room
const isRoom = () => location.hash === '#room'
function view() {
  if (!state?.worldId) return
  const room = isRoom()
  $('overview').hidden = room
  $('game').hidden = !room
  put('title', room ? 'Room ' + (state?.room ?? '') : state.name)
  for (const key of ['overview', 'room']) {
    if ((key === 'room') === room)
      $(key + 'Link').setAttribute('aria-current', 'page')
    else $(key + 'Link').removeAttribute('aria-current')
  }
  if (!state) return
  const session = state.worldId + '-' + state.generation
  if ((!state.ready || roomGeneration !== session) && $('frame'))
    $('frame').remove()
  if (room && connected && state.api && !$('frame')) {
    const frame = document.createElement('iframe')
    frame.id = 'frame'
    frame.title = 'Screeps client · ' + state.room
    frame.src = url()
    $('gameSlot').append(frame)
    roomGeneration = session
  }
  $('gameLoading').hidden = !!$('frame')
}
window.addEventListener('hashchange', view)
function select(tab) {
  active = tab
  for (const el of document.querySelectorAll('[data-tab]'))
    el.setAttribute('aria-pressed', String(el.dataset.tab === tab))
  feed(true)
}
for (const el of document.querySelectorAll('[data-tab]'))
  el.onclick = () => select(el.dataset.tab)
let lastFeed = ''
function feed(force = false) {
  if (!state?.worldId) return
  debuggerPanel(force)
  if (active === 'watches') return
  const log = state[active],
    key = active + JSON.stringify(log)
  if (key === lastFeed && !force) return
  lastFeed = key
  const box = $('lines')
  const follow = force || box.scrollTop < 10,
    prev = box.scrollHeight - box.scrollTop
  const expanded = openPaths(box)
  box.replaceChildren()
  if (active === 'memory') {
    const pre = document.createElement('pre')
    try {
      pre.textContent = JSON.stringify(JSON.parse(log), null, 2)
    } catch {
      pre.textContent = log
    }
    if (state.truncated)
      pre.textContent += '…\n[Preview limited to 32,768 characters]'
    box.append(pre)
  } else {
    if (!log.length) box.textContent = 'Waiting for bot output…'
    for (const row of active === 'console' ? [...log].reverse() : log) {
      if (row.expr) {
        box.append(consoleResult(row, expanded))
        continue
      }
      const div = document.createElement('div')
      div.className = 'line'
      const time = document.createElement('time'),
        tag = document.createElement('span'),
        msg = document.createElement('span')
      time.textContent = row.at
        ? new Date(row.at).toTimeString().slice(0, 8)
        : '#' + row.tick
      tag.textContent = row.component ?? (row.error ? 'Error' : 'Bot')
      tag.className = 'tag ' + tag.textContent
      msg.textContent = row.text
      div.append(time, tag, msg)
      box.append(div)
    }
  }
  box.scrollTop = follow ? 0 : box.scrollHeight - prev
}
function chart(s) {
  const values = s.samples
  const avg = values.reduce((a, b) => a + b, 0) / values.length
  put('tick', s.tick?.toLocaleString('en-US') ?? '—')
  put('sampleCount', values.length ? 'Last ' + values.length + ' ticks' : '')
  put('roomTick', s.tick === null ? '' : '· Bot tick ' + s.tick)
  for (const [id, n] of [
    ['average', avg],
    ['duration', values.at(-1)],
  ]) {
    if (!Number.isFinite(n)) put(id, '—')
    else $(id).innerHTML = n.toFixed(1) + ' <small>ms</small>'
  }
  const high = Math.max(8, ...values) * 1.1
  const points = values.map((v, i) =>
    [((i + 60 - values.length) * 360) / 59, 75 - (v * 72) / high].join(' '),
  )
  $('trace').setAttribute('d', points.length ? 'M' + points.join(' L') : '')
  $('fill').setAttribute(
    'd',
    points.length
      ? 'M' + points.join(' L') + ' V82 H' + points[0].split(' ')[0] + 'Z'
      : '',
  )
}

function online(node, wire, on, error = false) {
  $(node).classList.toggle('online', on)
  $(node).classList.toggle('failed', error)
  if (wire)
    $(wire).classList.toggle(
      'lit',
      !!on && state.running && !state.buildError && state.ready,
    )
}
let stopped = false
function render() {
  const s = state
  if (!s) return
  put('project', s.project)
  put('host', location.host)
  $('shutdown').disabled = !connected || busy
  roster(s)
  if (!s.worldId) {
    $('frame')?.remove()
    return
  }
  put('entry', s.entry)
  put(
    'bundleInfo',
    s.buildError
      ? 'Build failed'
      : s.revision
        ? 'main.js · #' + s.revision
        : 'Compiling…',
  )
  put('engineInfo', 'v' + s.version + ' · :' + s.gamePort)
  put('roomInfo', s.api ? s.room + ' · Browser' : 'Waiting')
  put(
    'storageInfo',
    s.ready
      ? 'Memory · ' + bytes(s.memoryBytes ?? new Blob([s.memory]).size)
      : 'Local files',
  )
  put(
    'session',
    !connected
      ? stopped
        ? 'Servers stopped · Run pnpm dev to start a new world'
        : 'Connection lost'
      : s.ready
        ? 'XXScreeps · PID ' + s.enginePid + ' · 127.0.0.1:' + s.gamePort
        : s.stage,
  )
  put(
    'uptime',
    new Date(Math.max(0, Date.now() - s.started)).toISOString().slice(11, 19),
  )
  $('external').href = url()
  const issue = s.buildError || s.error
  const run = connected && s.ready && (s.running || s.target != null) && !issue
  put(
    'status',
    !connected
      ? stopped
        ? 'Stopped'
        : 'Disconnected'
      : issue
        ? 'Error'
        : !s.ready
          ? 'Starting'
          : run
            ? 'Running'
            : s.remaining
              ? 'Stepping'
              : 'Paused',
  )
  $('status').className =
    'badge ' + (!connected || issue ? 'error' : run ? 'live' : '')
  $('warning').hidden = !issue
  put('warning', issue || '')
  const types = s.types
  const count = types?.count || 0
  $('diagnostics').hidden = !connected || !types?.message || !!s.buildError
  put(
    'diagnosticTitle',
    types?.status === 'error'
      ? 'TypeScript · ' +
          count +
          (count === 1 ? ' error' : ' errors') +
          (count > 20 ? ' (first 20 shown)' : '')
      : 'TypeScript checks unavailable',
  )
  put('diagnosticText', types?.message ?? '')
  $('shutdown').disabled = !connected || busy
  if (connected && s.refreshing && !issue)
    put('session', 'New code loaded · next tick refreshes the sandbox')
  const disabled = !connected || !s.ready || busy || !!s.buildError
  const label = run ? 'Pause' : 'Run'
  if ($('play').textContent.trim() !== label)
    $('play').replaceChildren(icon(run ? 'pause' : 'play'), label)
  for (const b of document.querySelectorAll('[data-command],#play,#speed'))
    b.disabled = disabled
  $('reset').disabled = !connected || s.resetting || busy
  if (document.activeElement !== $('speed')) $('speed').value = s.speed + 'x'
  online('source', 'sourceWire', connected, types?.status === 'error')
  online(
    'bundle',
    'engineWire',
    connected && !!s.revision && !s.buildError,
    !!s.buildError,
  )
  online('world', null, connected && s.ready, !s.ready && !!s.error)
  online('client', 'apiWire', connected && s.api)
  online('store', 'storeWire', connected && s.ready)
  feed()
  chart(s)
  view()
}
function detail(which) {
  if (!state) return
  const s = state
  const [description, info, tab] = {
    source: [
      s.baseline
        ? 'This snapshot is frozen. Editing the live source will not change it.'
        : 'The CLI watches this entry file and its imports for changes. Save an edit to rebuild the bot.',
      {
        Entry: s.entry,
        Project: s.project,
        Watcher: s.baseline ? 'Off' : 'esbuild',
        TypeScript: s.baseline ? 'Snapshot' : (s.types?.status ?? 'Starting'),
        Process: 'CLI · ' + s.pid,
      },
      'events',
    ],
    bundle: [
      'A successful build sends a CommonJS module to the local engine. A failed build pauses the simulation.',
      {
        Output: 'main.js',
        Size: bytes(s.bytes),
        Build: s.revision,
        SourceMap: 'Local',
        Destination: 'Local bot · main',
      },
      'events',
    ],
    world: [
      'XXScreeps runs in a child process on this machine. Its workers execute your bot and process the world. The dashboard controls tick scheduling.',
      {
        Version: s.version,
        Process: s.enginePid ?? 'Starting',
        Server: '127.0.0.1:' + s.gamePort,
        Room: s.room,
        World: 'Disposable',
        State: s.stage,
      },
      'console',
    ],
    client: [
      'The community browser client connects to the local game server. It opens in guest mode. Edit your bot in your editor.',
      {
        Client: 'screeps-client',
        URL: url(),
        Protocol: 'HTTP + WebSocket',
        API: s.api ? 'Available' : 'Waiting',
      },
      'room',
    ],
    store: [
      'XXScreeps stores the world and bot Memory on this machine. Changes survive code edits. Resetting or stopping removes this world.',
      {
        Backend: 'Local files',
        Runtime: s.runtime,
        World: s.folder ?? 'Preparing',
        Memory: 'Preview up to 32,768 characters',
      },
      'memory',
    ],
  }[which]
  put('dialogTitle', $(which).querySelector('strong').textContent)
  put('description', description)
  const dl = document.querySelector('dl')
  dl.replaceChildren()
  for (const [k, v] of Object.entries(info)) {
    const dt = document.createElement('dt'),
      dd = document.createElement('dd')
    dt.textContent = k
    dd.textContent = v
    dl.append(dt, dd)
  }
  put(
    'inspect',
    {
      events: 'Show activity',
      room: 'Open room',
      memory: 'Show Memory',
      console: 'Show console',
    }[tab],
  )
  $('inspect').onclick = () => {
    $('details').close()
    if (tab === 'room') location.hash = 'room'
    else {
      select(tab)
      $('tabs').scrollIntoView({ block: 'nearest' })
    }
  }
  $('details').showModal()
}
for (const el of document.querySelectorAll('[data-node]'))
  el.onclick = () => detail(el.id)
for (const el of document.querySelectorAll('[data-dismiss]'))
  el.onclick = () => el.closest('dialog').close()
for (const dialog of document.querySelectorAll('dialog'))
  dialog.onclick = (e) => {
    if (e.target === dialog && !dialog.matches(':hover')) dialog.close()
  }
let requestNumber = 0
async function refresh() {
  const request = ++requestNumber
  try {
    const res = await fetch('/state', {
      headers: selectedWorld ? { 'X-TScreeps-World': selectedWorld } : {},
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) throw Error('Unavailable')
    const result = await res.json()
    if (request !== requestNumber) return
    if (state && result.worldId !== state.worldId) {
      // A world may have been closed in another tab. Never submit a dialog
      // that was opened for a different world.
      for (const dialog of document.querySelectorAll('dialog[open]'))
        dialog.close()
      lastFeed = ''
    }
    state = result
    selectedWorld = state.worldId
    connected = true
    stopped = false
  } catch {
    if (request !== requestNumber) return
    connected = false
    put('status', 'Disconnected')
  }
  render()
}
async function command(name, body) {
  if (busy || !connected) return false
  busy = true
  render()
  try {
    const headers = { 'X-TScreeps': '1', 'X-TScreeps-Session': state.id }
    if (state.worldId) headers['X-TScreeps-World'] = state.worldId
    const res = await fetch('/control/' + name, {
      method: 'POST',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw Error((await res.text()) || 'Command refused')
    if (res.status === 200) {
      const result = await res.json()
      if (result.worldId) selectedWorld = result.worldId
    }
    if (name === 'stop') {
      stopped = true
      $('frame')?.remove()
    }
    return true
  } catch (err) {
    notify(err.message)
    return false
  } finally {
    busy = false
    await refresh()
  }
}
$('play').onclick = () =>
  command(state.running || state.target != null ? 'pause' : 'run')
$('speed').onchange = (e) => command(e.target.value)
function confirmAction(action) {
  const stop = action === 'stop'
  put(
    'confirmTitle',
    stop ? 'Shut down the dashboard?' : 'Stop ' + state.name + '?',
  )
  put(
    'confirmMessage',
    (stop
      ? 'All running worlds and their Memory will be discarded.'
      : 'Only this world and its Memory will be discarded.') +
      ' Saved baselines and your source files stay in place.',
  )
  put('discard', stop ? 'Shut down' : 'Stop world')
  $('discard').onclick = () => {
    $('confirm').close()
    command(action)
  }
  $('confirm').showModal()
}
$('shutdown').onclick = () => confirmAction('stop')
for (const b of document.querySelectorAll('[data-command]'))
  b.onclick = () => command(b.dataset.command)
async function poll() {
  if (!busy) await refresh()
  setTimeout(poll, stopped ? 3500 : document.hidden ? 1500 : 350)
}
