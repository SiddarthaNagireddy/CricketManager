// Draws what the game says to draw, and tells it what was touched. The game itself is game.wasm.
import {system} from './system.js'
import {load, save, askToKeep} from './store.js'

const app = document.getElementById('app'), wait = document.getElementById('wait'), bar = wait.querySelector('i'), first = [...wait.childNodes]
const asked = new URLSearchParams(location.search), utf8 = new TextDecoder(), toUtf8 = new TextEncoder()
let game, timer, canvases = new Map(), moving = false, lock, newest, warned = false

// MARK: Talking to the game
const bytes = (at, count) => new Uint8Array(game.memory.buffer, at, count)
const halves = key => [parseInt(key.slice(0, 8), 16), parseInt(key.slice(8), 16)]
const hand = data => { bytes(game.web_buffer(data.length), data.length).set(data); return data.length }
/// Every call into the game goes through here. If the game ever breaks, nothing it does afterwards may reach the save.
let isBroken = false
function call(name, ...values) {
  if (isBroken) return 0
  try { return game[name](...values) } catch (error) { isBroken = true; clearTimeout(timer); console.error(error); broken(); return 0 }
}
const touch = (key, kind, x0 = 0, y0 = 0, x = 0, y = 0) => { call('web_touch', ...halves(key), kind, x0, y0, x, y); move() }
const later = ms => { clearTimeout(timer); timer = setTimeout(() => { call('web_pump'); move() }, ms) }

/// Keeps drawing while something on the screen moves.
function move() {
  if (moving) return
  moving = true
  const step = () => { if (call('web_tick') && !document.hidden) requestAnimationFrame(step); else moving = false }
  requestAnimationFrame(step)
}

// MARK: Drawing the page
const px = n => n + 'px', namespace = 'http://www.w3.org/2000/svg'
const make = {
  v() { const el = document.createElementNS(namespace, 'svg'); el.append(document.createElementNS(namespace, 'path')); return el },
  c: () => document.createElement('canvas'),
  i(item) {
    const el = document.createElement('input')
    Object.assign(el, {type: 'text', autocomplete: 'off', spellcheck: false, maxLength: 24, enterKeyHint: 'done'})
    el.oninput = () => { const data = toUtf8.encode(el.value); call('web_typed', ...halves(el.key), hand(data)) }
    el.onkeydown = e => { if (e.key === 'Enter') el.blur() }
    // The keyboard pushes the page up, and Safari doesn't always bring it back.
    el.onblur = () => scrollTo(0, 0)
    return el
  },
  a() {
    const el = document.createElement('div')
    el.setAttribute('role', 'button')
    el.onclick = e => { e.stopPropagation(); if (el.held) { el.held = false; return } touch(el.key, 0) }
    return el
  },
  h() {
    const el = document.createElement('div')
    let press
    const stop = () => clearTimeout(press)
    let from
    el.onpointerdown = e => { from = [e.clientX, e.clientY]; el.held = false; press = setTimeout(() => { el.held = true; touch(el.key, 4) }, 480) }
    el.onpointermove = e => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) stop() }
    el.onpointerup = el.onpointercancel = stop
    el.addEventListener('click', e => { if (el.held) { e.stopPropagation(); el.held = false } }, true)
    el.oncontextmenu = e => e.preventDefault()
    return el
  },
  d() {
    const el = document.createElement('div')
    let from
    const at = e => { const box = el.getBoundingClientRect(); return [e.clientX - box.left, e.clientY - box.top] }
    el.onpointerdown = e => { el.setPointerCapture(e.pointerId); from = at(e); touch(el.key, 1, ...from, ...from) }
    el.onpointermove = e => { if (from) touch(el.key, 2, ...from, ...at(e)) }
    el.onpointerup = el.onpointercancel = e => { if (from) { const start = from; from = null; touch(el.key, 3, ...start, ...at(e)) } }
    return el
  },
  s() { const el = document.createElement('div'); el.inner = el.appendChild(document.createElement('div')); return el },
}

function update(el, item) {
  const old = el.item ?? {}, style = el.style, differs = name => old[name] !== item[name]
  if (differs('x')) style.left = px(item.x)
  if (differs('y')) style.top = px(item.y)
  if (differs('w')) style.width = px(item.t === 't' ? Math.ceil(item.w * 3 + 1) / 3 : item.w)
  if (differs('h')) style.height = px(item.h)
  switch (item.t) {
  case 't':
    if (differs('s')) el.textContent = item.s
    if (differs('f')) style.fontFamily = 'f' + item.f
    if (differs('z')) style.fontSize = px(item.z)
    if (differs('c')) style.color = item.c
    if (differs('a')) style.textAlign = ['left', 'center', 'right'][item.a ?? 0]
    break
  case 'b':
    // An outline alone lets touches through.
    if (differs('c') || !old.t) { style.background = item.c ?? ''; style.pointerEvents = item.c ? '' : 'none' }
    if (differs('r')) style.borderRadius = px(item.r ?? 0)
    if (differs('e')) style.border = item.e ?? ''
    break
  case 'v': {
    const path = el.firstChild, set = (name, value) => value === undefined ? path.removeAttribute(name) : path.setAttribute(name, value)
    if (differs('d')) set('d', item.d)
    if (differs('c')) set('fill', item.c ?? 'none')
    if (differs('e')) set('stroke', item.e)
    if (differs('q')) set('stroke-width', item.q)
    if (differs('n')) set('stroke-linecap', item.n ? 'round' : undefined)
    if (differs('j')) set('stroke-linejoin', item.j ? 'round' : undefined)
    if (differs('m')) { set('stroke-dasharray', item.m); set('pathLength', item.o === undefined ? undefined : 100) }
    if (differs('o')) set('stroke-dashoffset', item.o === undefined ? undefined : -item.o)
    if (!old.t && item.c === undefined) set('fill', 'none')
    break
  }
  case 'g':
    if (differs('o')) style.opacity = item.o ?? ''
    if (differs('r')) { style.borderRadius = item.r ? px(item.r) : ''; style.overflow = item.r === undefined ? '' : 'hidden' }
    if (differs('u')) style.transform = item.u ? `rotate(${item.u}deg)` : ''
    if (differs('p')) style.pointerEvents = item.p ? 'none' : ''
    if (differs('full')) el.classList.toggle('full', !!item.full)
    if (differs('hid')) el.classList.toggle('hid', !!item.hid)
    break
  case 'a':
    if (differs('dim')) el.classList.toggle('dim', !!item.dim)
    if (differs('off')) { el.classList.toggle('off', !!item.off); el.setAttribute('aria-disabled', !!item.off) }
    if (differs('n')) item.label === undefined ? el.removeAttribute('aria-label') : el.setAttribute('aria-label', item.label)
    break
  case 's':
    if (differs('ax')) el.classList.toggle('wide', item.ax === 1)
    if (differs('cw')) el.inner.style.width = px(item.cw)
    if (differs('ch')) el.inner.style.height = px(item.ch)
    break
  case 'i':
    if (differs('s') && el.value !== item.s) el.value = item.s
    if (differs('n')) el.placeholder = item.n
    if (differs('f')) style.fontFamily = 'f' + item.f
    if (differs('z')) style.fontSize = px(item.z)
    if (differs('c')) style.color = item.c
    break
  case 'w': if (differs('c')) style.color = item.c; break
  case 'c': el.wide = item.w; el.tall = item.h; break
  }
  el.item = item
}

/// Makes what `box` holds match the list, keeping everything that is still there.
function patch(box, items, isFirst) {
  const had = box.kids ?? new Map(), has = new Map()
  let place = box.firstChild
  for (const item of items) {
    let name = item.t + item.k
    while (has.has(name)) name += '+'
    let el = had.get(name)
    if (el) had.delete(name)
    else {
      el = make[item.t]?.(item) ?? document.createElement('div')
      el.classList.add(item.t)
      el.key = item.k
      if (item.i && !isFirst && box.kids) el.classList.add('in-' + item.i)
    }
    has.set(name, el)
    if (item.t === 'c') canvases.set(item.k, el)
    while (place?.leaving) place = place.nextSibling
    if (el === place) place = place.nextSibling
    else box.insertBefore(el, place)
    update(el, item)
    const inside = item.n
    if (Array.isArray(inside)) patch(el.inner ?? el, inside, isFirst)
  }
  for (const el of had.values()) {
    if (el.item.t === 'c' && canvases.get(el.key) === el) canvases.delete(el.key)
    const how = el.item.i
    if (!how) { el.remove(); continue }
    el.leaving = true
    el.classList.remove('in-' + how)
    void el.offsetWidth
    el.classList.add('out-' + how)
    setTimeout(() => el.remove(), 260)
  }
  box.kids = has
}

const raised = new Map()
function overlays(list, build) {
  const kind = build.name, now = new Set(list.map(one => kind + one.k))
  for (const [name, el] of raised) if (name.startsWith(kind) && !now.has(name)) { el.forEach(part => part.remove()); raised.delete(name) }
  for (const one of list) raised.set(kind + one.k, build(one, raised.get(kind + one.k)))
}
const shade = key => { const el = document.body.appendChild(document.createElement('div')); el.className = 'shade'; el.onclick = () => touch(key, 0, 0, 0, -1); return el }
function sheet(one, known) {
  const [back, el] = known ?? [shade(one.k), document.body.appendChild(document.createElement('div'))]
  if (!known) {
    el.className = 'up'
    let from
    el.ontouchstart = e => { from = e.touches[0].clientY - el.getBoundingClientRect().top < 70 ? e.touches[0].clientY : null }
    el.ontouchmove = e => { if (from !== null) el.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - from)}px)` }
    el.ontouchend = e => { const far = from !== null && e.changedTouches[0].clientY - from > 90; el.style.transform = ''; if (far) touch(one.k, 0) }
  }
  el.style.height = px(one.h)
  patch(el, one.n, !known)
  return [back, el]
}
function choice(one, known) {
  if (known) return known
  const back = shade(one.k), el = document.body.appendChild(document.createElement('div'))
  el.className = 'ask'
  if (one.title) el.appendChild(document.createElement('p')).textContent = one.title
  const add = (words, role, index) => { const button = el.appendChild(document.createElement('button')); button.textContent = words; button.className = 'r' + role; button.onclick = () => touch(one.k, 0, 0, 0, index) }
  one.b.forEach((button, index) => add(button.s, button.r, index))
  if (!one.b.some(button => button.r === 1)) add('Cancel', 1, -1)
  return [back, el]
}

// MARK: Drawing pictures
const caps = ['butt', 'round', 'square'], joins = ['miter', 'round', 'bevel']
function trace(pen, data, at, end) {
  pen.beginPath()
  while (at < end) switch (data[at]) {
  case 0: pen.moveTo(data[at + 1], data[at + 2]); at += 3; break
  case 1: pen.lineTo(data[at + 1], data[at + 2]); at += 3; break
  case 2: pen.quadraticCurveTo(data[at + 1], data[at + 2], data[at + 3], data[at + 4]); at += 5; break
  case 3: pen.bezierCurveTo(data[at + 1], data[at + 2], data[at + 3], data[at + 4], data[at + 5], data[at + 6]); at += 7; break
  case 4: pen.closePath(); at += 1; break
  case 5: pen.moveTo(data[at + 1] + data[at + 3], data[at + 2]); pen.ellipse(data[at + 1], data[at + 2], Math.max(0, data[at + 3]), Math.max(0, data[at + 4]), 0, 0, 7); at += 5; break
  case 6: pen.rect(data[at + 1], data[at + 2], data[at + 3], data[at + 4]); at += 5; break
  case 7: pen.roundRect(data[at + 1], data[at + 2], data[at + 3], data[at + 4], data[at + 5]); at += 6; break
  default: return
  }
}
const colour = (data, at) => `rgba(${data[at] | 0},${data[at + 1] | 0},${data[at + 2] | 0},${data[at + 3]})`
function draw(el, data) {
  const dpr = Math.min(3, devicePixelRatio || 1), wide = Math.round(el.wide * dpr), tall = Math.round(el.tall * dpr)
  if (el.drawn && el.width === wide && el.height === tall && el.drawn.length === data.length && el.drawn.every((n, i) => n === data[i])) return
  el.drawn = data.slice()
  if (el.width !== wide || el.height !== tall) { el.width = wide; el.height = tall }
  const pen = el.pen ??= el.getContext('2d')
  pen.setTransform(1, 0, 0, 1, 0, 0)
  pen.clearRect(0, 0, wide, tall)
  pen.setTransform(dpr, 0, 0, dpr, 0, 0)
  for (let at = 0; at < data.length;) switch (data[at]) {
  case 1: pen.setTransform(...[1, 2, 3, 4, 5, 6].map(i => data[at + i] * dpr)); at += 7; break
  case 2: { pen.fillStyle = colour(data, at + 1); const start = at + 6, end = start + data[at + 5]; trace(pen, data, start, end); pen.fill(); at = end; break }
  case 3: {
    pen.strokeStyle = colour(data, at + 1); pen.lineWidth = data[at + 5]; pen.lineCap = caps[data[at + 6]]; pen.lineJoin = joins[data[at + 7]]
    const dashes = data[at + 8], start = at + 10 + dashes, end = start + data[at + 9 + dashes]
    pen.setLineDash(Array.from(data.slice(at + 9, at + 9 + dashes)))
    trace(pen, data, start, end); pen.stroke(); at = end; break
  }
  case 4: {
    const light = pen.createRadialGradient(data[at + 1], data[at + 2], data[at + 3], data[at + 1], data[at + 2], data[at + 4]), stops = data[at + 5]
    for (let i = 0; i < stops; i++) light.addColorStop(i / Math.max(1, stops - 1), colour(data, at + 6 + i * 4))
    pen.fillStyle = light
    const start = at + 7 + stops * 4, end = start + data[start - 1]
    trace(pen, data, start, end); pen.fill(); at = end; break
  }
  case 5: {
    const count = data[at + 9], start = at + 10
    pen.font = `${data[at + 2]}px f${data[at + 1]}`; pen.fillStyle = colour(data, at + 3); pen.textAlign = 'center'; pen.textBaseline = 'alphabetic'
    pen.fillText(String.fromCharCode(...data.slice(start, start + count)), data[at + 7], data[at + 8] + data[at + 2] * 0.4); at = start + count; break
  }
  default: return
  }
}

// MARK: What the game can ask for
const ruler = document.createElement('canvas').getContext('2d')
const web = {
  measure(face, at, count) { ruler.font = `100px f${face}`; return ruler.measureText(utf8.decode(bytes(at, count))).width },
  patch(at, count) {
    const page = JSON.parse(utf8.decode(bytes(at, count)))
    app.classList.toggle('moves', page.anim)
    patch(app, page.n, !app.kids)
    overlays(page.sheets, sheet)
    overlays(page.asks, choice)
  },
  draw(high, low, at, count) {
    const el = canvases.get((high >>> 0).toString(16).padStart(8, '0') + (low >>> 0).toString(16).padStart(8, '0'))
    if (el) draw(el, new Float64Array(game.memory.buffer, at, count))
  },
  save(at, count) {
    if (isBroken) return
    newest = bytes(at, count).slice()
    if (asked.has('screen') || save(newest) || warned) return
    warned = true
    note("Your game couldn't be saved. Is the phone full? Save a copy from Season, Career.")
  },
  export() {
    if (!newest) return
    const file = new File([newest], `Cricket ${new Date().toISOString().slice(0, 10)}.json`, {type: 'application/json'})
    if (navigator.canShare?.({files: [file]})) { navigator.share({files: [file]}).catch(() => {}); return }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  },
  import() {
    const pick = document.createElement('input')
    pick.type = 'file'
    pick.accept = '.json,application/json'
    pick.onchange = async () => { if (pick.files[0]) { call('web_open', hand(new Uint8Array(await pick.files[0].arrayBuffer()))); move() } }
    pick.click()
  },
  blur() { document.activeElement?.blur() },
  awake(on) {
    if (on) navigator.wakeLock?.request('screen').then(one => { lock = one }, () => {})
    else { lock?.release(); lock = null }
  },
}

// MARK: Starting
function measure() {
  const probe = document.body.appendChild(document.createElement('div'))
  probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);width:env(safe-area-inset-bottom);visibility:hidden'
  const box = probe.getBoundingClientRect()
  probe.remove()
  const top = asked.has('inset') ? 59 : box.height, bottom = asked.has('inset') ? 34 : box.width
  call('web_size', app.clientWidth, app.clientHeight, Math.max(top, 10), Math.max(bottom, 6))
  move()
}

async function fetchGame() {
  const reply = await fetch(document.documentElement.dataset.game ?? 'game.wasm.gz'), whole = Number(reply.headers.get('content-length')) || 9e6, parts = []
  if (!reply.ok) throw new Error('The game file is missing')
  let got = 0
  const reader = reply.body.getReader()
  for (;;) {
    const {done, value} = await reader.read()
    if (done) break
    parts.push(value); got += value.length
    bar.style.width = Math.min(96, got / whole * 96) + '%'
  }
  const blob = new Blob(parts), start = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  // Some servers unpack the file on the way.
  const stream = start[0] === 0x1f && start[1] === 0x8b ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream()
  return new Response(stream).arrayBuffer()
}

/// Covers the screen with a few words and perhaps a button.
function say(lines, word, action) {
  wait.replaceChildren(...lines.map((line, index) => { const p = document.createElement('p'); p.textContent = line; if (index === 0) p.className = 'big'; return p }))
  if (word) { const button = wait.appendChild(document.createElement('button')); button.textContent = word; button.onclick = action }
  wait.classList.remove('done')
}
const broken = () => say(['Something went wrong', 'Your career is safe up to the last time play stopped.'], 'Carry on', () => location.reload())

/// A line at the top for a few seconds.
function note(words) {
  const el = document.body.appendChild(document.createElement('div'))
  el.className = 'note'
  el.textContent = words
  setTimeout(() => el.remove(), 6000)
}

/// Copies the game to the phone. Says so once it's all there, because then the signal can go.
async function keep() {
  if (!('serviceWorker' in navigator) || document.documentElement.dataset.tryout || asked.has('screen')) return
  try {
    const worker = await navigator.serviceWorker.register('sw.js')
    await navigator.serviceWorker.ready
    const name = (await caches.keys()).filter(name => name.startsWith('cricket-')).pop()
    if (name && !worker.installing && localStorage.kept !== name) { localStorage.kept = name; note('Ready to play with no signal') }
  } catch (error) { console.error(error) }
}

/// In Safari itself the game would be kept apart from the one on the home screen, so it asks to be put there first.
function guide() {
  return new Promise(done => {
    say(['Put it on your home screen', '1. In Safari, tap Share. It may be behind the … button.', '2. Choose Add to Home Screen.', '3. Open Cricket from there once while you still have a signal.'], 'Play here instead', () => { wait.replaceChildren(...first); done() })
  })
}

async function begin() {
  if (navigator.standalone === false && !document.documentElement.dataset.tryout && !asked.has('screen') && !asked.has('here')) await guide()
  const names = ['teams', 'grounds', 'world']
  const [code, saved, ...files] = await Promise.all([fetchGame(), asked.has('screen') || asked.has('new') ? null : load(),
    ...names.map(name => fetch(`data/${name}.json`).then(reply => reply.arrayBuffer())), ...[0, 1, 2, 3, 4].map(face => document.fonts.load(`20px f${face}`).then(() => null))])
  const {instance} = await WebAssembly.instantiate(code, {web, wasi_snapshot_preview1: system(() => game.memory.buffer, later)})
  game = instance.exports
  if (asked.has('time')) window.testing = game
  game._initialize()
  names.forEach((_, index) => game.web_file(index, hand(new Uint8Array(files[index]))))
  if (saved) game.web_saved(hand(saved))
  const [wide, tall] = [app.clientWidth, app.clientHeight]
  game.web_start(hand(toUtf8.encode(asked.get('screen') ?? '')))
  measure()
  bar.style.width = '100%'
  wait.classList.add('done')
  document.documentElement.dataset.ready = 'yes'
  askToKeep()
  keep()
  addEventListener('resize', () => { if (document.activeElement?.tagName !== 'INPUT') measure() })
  addEventListener('visibilitychange', () => { if (document.hidden) call('web_leave'); else { call('web_pump'); move() } })
  addEventListener('pagehide', () => call('web_leave'))
}
document.addEventListener('touchstart', () => {}, {passive: true})
document.addEventListener('gesturestart', e => e.preventDefault())
begin().catch(error => {
  console.error(error)
  if (navigator.onLine) say(['The game could not start', String(error.message)], 'Try again', () => location.reload())
  else say(['No signal yet', 'This phone has no copy of the game. Open it once while online.'], 'Try again', () => location.reload())
})
