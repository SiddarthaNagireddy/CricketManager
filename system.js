// The few system calls the game's code makes, answered by the page.
export function system(memory, later) {
  const view = () => new DataView(memory()), utf8 = new TextDecoder()
  let line = ''
  const calls = {
    clock_time_get(id, _, out) { view().setBigUint64(out, BigInt(Math.round((id === 0 ? Date.now() : performance.now()) * 1e6)), true); return 0 },
    clock_res_get(_, out) { view().setBigUint64(out, 1000n, true); return 0 },
    random_get(at, count) { for (let i = 0; i < count; i += 65536) crypto.getRandomValues(new Uint8Array(memory(), at + i, Math.min(65536, count - i))); return 0 },
    environ_sizes_get(count, size) { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0 },
    environ_get: () => 0,
    args_sizes_get(count, size) { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0 },
    args_get: () => 0,
    fd_write(_, list, count, out) {
      let total = 0
      for (let i = 0; i < count; i++) { const at = view().getUint32(list + i * 8, true), size = view().getUint32(list + i * 8 + 4, true); line += utf8.decode(new Uint8Array(memory(), at, size)); total += size }
      const lines = line.split('\n')
      line = lines.pop()
      lines.forEach(text => console.log(text))
      view().setUint32(out, total, true)
      return 0
    },
    fd_fdstat_get(_, out) { new Uint8Array(memory(), out, 24).fill(0); view().setUint8(out, 2); return 0 },
    /// Swift wants to sleep until its next task. The page sets a timer instead, and says the time is up.
    poll_oneoff(list, events, count, out) {
      let ms = Infinity
      for (let i = 0; i < count; i++) {
        const one = list + i * 48, event = events + i * 32
        if (view().getUint8(one + 8) === 0) {
          let wait = Number(view().getBigUint64(one + 24, true)) / 1e6
          if (view().getUint16(one + 40, true) & 1) wait -= view().getUint32(one + 16, true) === 0 ? Date.now() : performance.now()
          ms = Math.min(ms, Math.max(0, wait))
        }
        view().setBigUint64(event, view().getBigUint64(one, true), true)
        view().setUint16(event + 8, 0, true)
        view().setUint8(event + 10, 0)
      }
      view().setUint32(out, count, true)
      if (ms < Infinity) later(ms)
      return 0
    },
    sched_yield: () => 0,
    proc_exit(code) { throw new Error('The game stopped (' + code + ')') },
  }
  // Files are not used: 8 means there is no such file.
  return new Proxy(calls, {get: (all, name) => all[name] ?? (() => 8), has: () => true})
}
