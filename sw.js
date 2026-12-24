// Keeps the whole game on the phone, so that it opens with no signal.
const version = '53ef9d3b35c9', store = 'cricket-' + version
const files = ['./', 'index.html', 'app.css', 'app.js', 'system.js', 'store.js', 'game.wasm.gz', 'manifest.webmanifest', 'icon.png',
  'data/teams.json', 'data/grounds.json', 'data/world.json',
  'fonts/Barlow-400.ttf', 'fonts/Barlow-500.ttf', 'fonts/Barlow-600.ttf', 'fonts/BarlowSemiCondensed-600.ttf', 'fonts/BarlowSemiCondensed-700.ttf']

addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(store)
  await Promise.all(files.map(file => cache.add(new Request(file, {cache: 'reload'}))))
  await skipWaiting()
})()))
addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('cricket-') && name !== store) await caches.delete(name)
  await clients.claim()
})()))
addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return
  event.respondWith(caches.open(store).then(cache => cache.match(event.request, {ignoreSearch: true})).then(kept => kept ?? fetch(event.request)))
})
