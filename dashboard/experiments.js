// World selection is per tab. The CLI never needs to guess which engine a
// browser control belongs to, even if several tabs are open.
let selectedWorld, lastRoster, pickerMode, rooms, shownSetup, noticeTimer
const liveName = 'Live source'
function notify(text) {
  const dialog = document.querySelector('dialog[open]')
  ;(dialog ?? document.body).append($('notice'))
  put('notice', text)
  $('notice').hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('notice').hidden = true), 5000)
}

function item(name, hint, action) {
  const button = document.createElement('button')
  const label = document.createElement('span')
  const small = document.createElement('small')
  label.textContent = name
  small.textContent = hint
  button.title = name
  button.append(label, small)
  button.onclick = action
  return button
}
function roster(s) {
  const enabled = connected && s.prepared && !busy
  put('worldCount', s.worlds.length)
  $('worlds').disabled = !s.prepared
  $('newWorld').disabled = $('settings').disabled = !enabled || s.firstRun
  $('saveVersion').disabled =
    !enabled || !s.ready || !s.revision || !!s.baseline || !!s.buildError
  $('closeWorld').disabled = !enabled || s.resetting
  $('until').disabled = !enabled || !s.ready || !!s.buildError
  $('empty').hidden = !!s.worldId
  $('workbench').hidden = !s.worldId
  put(
    'emptyTitle',
    !connected
      ? 'Disconnected'
      : !s.prepared
        ? 'Preparing local runtime'
        : s.firstRun
          ? 'Choose a starting room'
          : 'No open worlds',
  )
  put(
    'emptyHint',
    s.error ||
      (!s.prepared
        ? s.stage
        : s.firstRun
          ? 'Choose your default room and spawn position.'
          : 'Launch live source or a saved baseline to start again.'),
  )
  $('emptyStart').hidden = !enabled
  if (s.firstRun && enabled && shownSetup !== s.id) {
    shownSetup = s.id
    void openSetup('first')
  }
  const key = JSON.stringify([
    s.id,
    s.worldId,
    s.worlds.map(({ tick, ...w }) => w),
    s.versions,
  ])
  if (lastRoster !== key) {
    lastRoster = key
    $('worldList').replaceChildren(
      ...s.worlds.map((w) => {
        const b = item(w.name, '', async () => {
          if (busy || !connected) return
          $('library').hidePopover()
          selectedWorld = w.id
          await refresh()
        })
        b.setAttribute('aria-pressed', String(w.id === s.worldId))
        b.className = w.error ? 'broken' : w.running && w.ready ? 'playing' : ''
        return b
      }),
    )
    $('versionList').replaceChildren(
      ...s.versions.map((v) => {
        const hint =
          v.world.room +
          ' · ' +
          (v.commit
            ? 'Git ' + v.commit.slice(0, 7)
            : new Date(v.created).toLocaleDateString())
        const b = item(v.name, hint, () => openSetup('new', v.id))
        b.title = 'Launch ' + v.name + ' in a new world'
        return b
      }),
    )
    if (!s.versions.length)
      put('versionList', 'Save a build to run it again later.')
  }
  s.worlds.forEach((w, i) => {
    const button = $('worldList').children[i]
    button.querySelector('small').textContent =
      w.room +
      ' · ' +
      (w.error
        ? 'Error'
        : !w.ready
          ? 'Starting…'
          : (w.running ? '' : 'Paused · ') + '#' + w.tick)
  })
  for (const el of $('versionList').children)
    el.disabled = !enabled || s.firstRun
  if (!s.worldId) return
  const version = s.versions.find((v) => v.id === s.baseline)
  put(
    'context',
    (version ? 'Baseline · ' + version.name : liveName) +
      '   /   ' +
      s.room +
      '   /   Spawn (' +
      s.spawn.x +
      ', ' +
      s.spawn.y +
      ')' +
      (s.target != null ? '   /   Running to tick ' + s.target : ''),
  )
  $('context').title = $('context').textContent
  $('source').querySelector('strong').textContent = version
    ? 'Frozen build'
    : 'Bot source'
  $('bundle').querySelector('strong').textContent = version
    ? 'Saved bundle'
    : 'esbuild'
}

function ask(mode) {
  $('library').hidePopover()
  const save = mode === 'save'
  const field = $('inputValue')
  put('inputTitle', save ? 'Save as baseline' : 'Run to tick')
  put(
    'inputHint',
    save
      ? 'Freeze this compiled bot, its bundled imports and source map. Future edits only update live worlds. Memory is excluded.'
      : 'Advance ' +
          state.name +
          ' at full speed and pause at the target bot tick. Current tick ' +
          state.tick +
          '.',
  )
  put('inputLabel', save ? 'Baseline name' : 'Target tick')
  field.type = save ? 'text' : 'number'
  field.maxLength = 60
  field.min = state.tick + 1
  field.value = save ? '' : state.tick + 100
  field.placeholder = 'Working v1'
  put('submitValue', save ? 'Save baseline' : 'Run to tick')
  $('inputForm').onsubmit = async (event) => {
    event.preventDefault()
    if (
      await command(
        mode,
        save ? { name: field.value } : { target: field.valueAsNumber },
      )
    ) {
      $('inputDialog').close()
      if (save) notify('Baseline saved. Open Worlds to launch it.')
    }
  }
  $('inputDialog').showModal()
  field.select()
}

function terrain(canvas, layout, scale) {
  const ctx = canvas.getContext('2d')
  const palette = {
    '-': '#1c2c34',
    '#': '#384650',
    '?': '#384650',
    ' ': '#111d25',
    ',': '#1a3c39',
    '@': '#c3b6ff',
    E: '#fec463',
    M: '#69a8df',
  }
  canvas.width = canvas.height = 50 * scale
  layout.forEach((row, y) => {
    for (let x = 0; x < 50; x++) {
      ctx.fillStyle = palette[row[x]] || '#495d70'
      ctx.fillRect(x * scale, y * scale, scale, scale)
    }
  })
  return ctx
}
const pos = () => ({
  x: $('coordX').valueAsNumber,
  y: $('coordY').valueAsNumber,
})
const roomName = () => $('roomChoice').value
const legal = (x, y) =>
  x > 0 &&
  x < 49 &&
  y > 0 &&
  y < 49 &&
  [' ', ','].includes(rooms[roomName()]?.[y]?.[x])
function paint() {
  const canvas = $('terrain')
  const ctx = terrain(canvas, rooms[roomName()], 10)
  const { x, y } = pos()
  const ok = legal(x, y)
  if (Number.isInteger(x) && Number.isInteger(y)) {
    ctx.beginPath()
    ctx.arc(x * 10 + 5, y * 10 + 5, 16, 0, Math.PI * 2)
    ctx.lineWidth = 3
    ctx.strokeStyle = ctx.fillStyle = ok ? '#7dfac5' : '#ff8787'
    ctx.stroke()
    ctx.fillRect(x * 10, y * 10, 10, 10)
  }
  $('submitSetup').disabled = !ok
  put(
    'tileHint',
    ok
      ? 'Spawn · ' + roomName() + ' (' + x + ', ' + y + ')'
      : 'Select an open tile inside the border.',
  )
  $('tileHint').classList.toggle('invalid', !ok)
}
function choose(room, spawn) {
  $('roomChoice').value = room
  for (const tile of $('sector').children)
    if (tile.dataset.room)
      tile.setAttribute('aria-pressed', String(tile.dataset.room === room))
  if (!spawn) {
    let distance = Infinity
    for (let y = 1; y < 49; y++)
      for (let x = 1; x < 49; x++) {
        const d = (25 - x) ** 2 + (25 - y) ** 2
        if (d < distance && legal(x, y)) {
          spawn = { x, y }
          distance = d
        }
      }
  }
  $('coordX').value = spawn?.x ?? 25
  $('coordY').value = spawn?.y ?? 25
  paint()
}
function initAtlas() {
  for (let y = 10; y >= 0; y--)
    for (let x = 10; x >= 0; x--) {
      const name = 'W' + x + 'N' + y
      const tile = document.createElement('button')
      tile.type = 'button'
      tile.disabled = !rooms[name]
      tile.title = tile.disabled ? name + ' · Unavailable' : name
      tile.setAttribute('aria-label', tile.title)
      if (!tile.disabled) {
        const mini = document.createElement('canvas')
        terrain(mini, rooms[name], 1)
        tile.append(mini)
        tile.dataset.room = name
        tile.tabIndex = -1
        tile.onclick = () => choose(name)
      }
      $('sector').append(tile)
    }
  for (const name of Object.keys(rooms).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  ))
    $('roomChoice').add(new Option(name, name))
}
$('terrain').onclick = (e) => {
  const r = e.target.getBoundingClientRect()
  choose(roomName(), {
    x: Math.floor((50 * (e.clientX - r.left)) / r.width),
    y: Math.floor((50 * (e.clientY - r.top)) / r.height),
  })
}
$('coordX').oninput = $('coordY').oninput = paint
$('roomChoice').onchange = () => choose(roomName())
$('random').onclick = () => {
  const names = Object.keys(rooms).filter((name) => name !== roomName())
  choose(names[Math.floor(Math.random() * names.length)])
}
$('autoTile').onclick = () => choose(roomName())
$('restore').onclick = () => choose('W1N1')
function changeVersion() {
  const version = state.versions.find((v) => v.id === $('version').value)
  $('worldName').placeholder = version?.name ?? 'Development'
  const world = version?.world ?? state.settings.world
  choose(world.room, world.spawn)
}
$('version').onchange = changeVersion
async function openSetup(mode, id) {
  $('library').hidePopover()
  if (busy || !connected || !state.prepared) return
  if (!rooms) {
    try {
      const res = await fetch('/atlas')
      if (!res.ok) throw Error()
      rooms = await res.json()
      initAtlas()
    } catch {
      notify('Map unavailable. Retry when the runtime is ready.')
      return
    }
  }
  pickerMode = mode
  const first = mode === 'first',
    creating = mode === 'new',
    reset = mode === 'reset'
  const config = state.settings
  const [title, hint, submit] = {
    first: [
      'Choose a starting room',
      'Choose a room and click a tile to place your spawn. This becomes your project default.',
      'Save & start',
    ],
    settings: [
      'Project settings',
      'Room and speed apply to new worlds. The entry file takes effect next time you start the CLI.',
      'Save settings',
    ],
    new: [
      'New world',
      'Each world has its own server, clock and Memory. Saved builds use their original starting position.',
      'Start world',
    ],
    reset: [
      'Reset ' + state.name + '?',
      'This replaces the selected world and clears its Memory. Your other worlds and saved versions stay intact.',
      'Reset world',
    ],
  }[mode]
  put('setupTitle', title)
  put('setupHint', hint)
  put('submitSetup', submit)
  $('setup').classList.toggle('quickReset', reset)
  $('placement').hidden = $('cancelReset').hidden = !reset
  $('picker').hidden = $('restore').hidden = reset
  if (reset)
    put(
      'resetLocation',
      state.room + ' · Spawn (' + state.spawn.x + ', ' + state.spawn.y + ')',
    )
  $('exitSetup').hidden = first
  $('newFields').hidden = !creating
  $('pauseOption').hidden = !creating && !reset
  $('options').hidden = mode !== 'settings'
  $('entryPath').disabled = $('interval').disabled = mode !== 'settings'
  $('entryPath').value = config.entry
  $('interval').value = config.tickSpeed
  $('gitHistory').checked = config.git
  $('worldName').value = ''
  $('startPaused').checked = creating || (reset && !state.running)
  if (creating) {
    $('version').replaceChildren(
      new Option(liveName, ''),
      ...state.versions.map((v) => new Option(v.name, v.id)),
    )
    $('version').value = id ?? ''
    changeVersion()
  } else {
    const setup = reset ? state : config.world
    if (rooms[setup.room]) choose(setup.room, setup.spawn)
    else choose('W1N1')
  }
  if (state.error && first) put('setupHint', state.error)
  $('setup').showModal()
}
$('setupForm').onsubmit = async (e) => {
  e.preventDefault()
  const world = { room: roomName(), spawn: pos() }
  const paused = $('startPaused').checked
  const data =
    pickerMode === 'new'
      ? {
          name: $('worldName').value,
          version: $('version').value,
          paused,
          world,
        }
      : pickerMode === 'reset'
        ? { world, paused }
        : {
            world,
            entry: $('entryPath').value,
            git: $('gitHistory').checked,
            tickSpeed: $('interval').valueAsNumber,
          }
  const button = $('submitSetup'),
    label = button.textContent
  button.disabled = true
  button.textContent = pickerMode === 'settings' ? 'Saving…' : 'Starting world…'
  const success = await command(
    ['new', 'reset'].includes(pickerMode) ? pickerMode : 'settings',
    data,
  )
  button.disabled = false
  button.textContent = label
  if (success) $('setup').close()
}
$('newWorld').onclick = () => openSetup('new')
$('emptyStart').onclick = () => openSetup(state.firstRun ? 'first' : 'new')
$('settings').onclick = () => openSetup('settings')
$('saveVersion').onclick = () => ask('save')
$('until').onclick = () => ask('until')
$('reset').onclick = () => openSetup('reset')
$('changeLocation').onclick = () => {
  $('setup').classList.remove('quickReset')
  $('placement').hidden = $('cancelReset').hidden = true
  $('picker').hidden = $('restore').hidden = false
  $('roomChoice').focus()
}
$('closeWorld').onclick = () => confirmAction('close')
poll()
