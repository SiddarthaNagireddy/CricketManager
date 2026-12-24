// Keeps the saved game on the phone, twice: in localStorage, which writes at once even while the page is closing, and beside the
// game's own files. Safari's database would be the usual place, but it can hang on the second visit.
const name = 'career', shelf = 'saved-career'
const soon = (work, ms) => Promise.race([work, new Promise(done => setTimeout(done, ms, null))]).catch(() => null)
const isWhole = save => save?.text?.startsWith('{') && save.text.endsWith('}')

export async function load() {
  let near = null
  try { near = {text: localStorage.getItem(name), time: Number(localStorage.getItem(name + '-time'))} } catch {}
  const far = await soon((async () => {
    const kept = await (await caches.open(shelf)).match(name)
    return kept && {text: await kept.text(), time: Number(kept.headers.get('x-time'))}
  })(), 2500)
  const best = [near, far].filter(isWhole).sort((a, b) => b.time - a.time)[0]
  return best ? new TextEncoder().encode(best.text) : null
}

let next, isBusy = false
/// Says whether the save is safe in the first place. The second copy follows in its own time.
export function save(data) {
  const text = new TextDecoder().decode(data), time = Date.now()
  let isSafe = true
  try {
    localStorage.setItem(name, text)
    localStorage.setItem(name + '-time', time)
  } catch (error) { console.error(error); isSafe = false }
  next = {text, time}
  if (!isBusy) copy()
  return isSafe
}
async function copy() {
  isBusy = true
  while (next) {
    const {text, time} = next
    next = null
    await soon((async () => (await caches.open(shelf)).put(name, new Response(text, {headers: {'x-time': String(time)}})))(), 5000)
  }
  isBusy = false
}
export const askToKeep = () => navigator.storage?.persist?.().catch(() => {})
