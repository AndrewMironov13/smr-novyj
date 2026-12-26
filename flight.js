// Держит вокруг пальца готовые кадры фильма, их присылает clip-worker.js.
// Если браузер видео так не разбирает, фильма просто нет и сцены идут на неподвижных кадрах
import { assetURL, BASE } from './story.js'

const BACK = 10, AHEAD = 34

export function createFlights({ clips, count, enabled, invalidate, change }) {
  const connection = navigator.connection, frames = new Map()
  let worker = null, sent = '', last = 0, lastAt = 0, uid = 0, spare = []

  if (enabled && typeof VideoDecoder === 'function' && !new URLSearchParams(location.search).has('still') &&
    !connection?.saveData) {
    try {
      worker = window.threads?.[0] ?? new Worker(assetURL('/clip-worker.js'))
      worker.onerror = event => fail(event.message)
      worker.onmessage = receive
      // Браузер часто зря называет связь 2G, например через VPN. На слово не верим, worker меряет сам
      worker.postMessage({ type: 'open', count, doubt: ['slow-2g', '2g'].includes(connection?.effectiveType), sources: clips.map(({ name, parts, ...clip }) => ({ ...clip,
        parts: parts.map(([size, v], i) => ({ size,
          url: new URL(`${BASE}/film/${name}-${String(i).padStart(2, '0')}.bin?v=${v}`, location.href).href })) })) })
    } catch { worker = null }
  }

  function release(frame) {
    frame.bitmap?.close()
    if (frame.bytes) spare.push(frame.bytes.buffer)
  }

  function fail(error) {
    console.warn('Фильм не разобрался, остаются кадры', error)
    worker?.terminate()
    worker = null
    for (const frame of frames.values()) release(frame)
    frames.clear()
    change()
    invalidate()
  }

  function receive({ data }) {
    if (data.type === 'frame') {
      const old = frames.get(data.i)
      if (old?.quality >= data.quality) { release(data); return }
      if (old) release(old)
      frames.set(data.i, { ...data, uid: ++uid })
      invalidate()
    } else if (data.type === 'fail') fail(data.error)
  }

  function ask(at, reverse, moved) {
    const now = performance.now(), near = Math.round(at)
    const speed = Math.abs(at - last) / Math.max(8, now - lastAt)
    last = at
    lastAt = now
    // На броске смотрим дальше вперёд, иначе разбор не успевает к пальцу
    const reach = Math.min(130, Math.max(AHEAD, Math.round(speed * 140)))
    const low = near - (reverse ? reach : BACK), high = near + (reverse ? BACK : reach)
    for (const [i, frame] of frames) if (i < low || i > high) { release(frame); frames.delete(i) }
    if (spare.length > 5) {
      worker.postMessage({ type: 'free', buffers: spare }, spare)
      spare = []
    }
    const key = near + ',' + reverse + ',' + moved
    if (key !== sent) worker.postMessage({ type: 'want', at: near, low, high, reverse, speed, moved })
    sent = key
  }

  return {
    get alive() { return Boolean(worker) },
    // Кадры для этого момента: пустой объект, если кадр ещё в пути
    pick(at, reverse, moved = false) {
      if (!worker) return null
      ask(at, reverse, moved)
      let a, b
      for (const i of frames.keys()) {
        if (i <= at && (a === undefined || i > a)) a = i
        if (i >= at && (b === undefined || i < b)) b = i
      }
      if (a === undefined && b === undefined) return {}
      if (a === b) return { a: frames.get(a) }
      if (a !== undefined && b !== undefined && b - a <= 2) {
        return { a: frames.get(a), b: frames.get(b), mix: (at - a) / (b - a) }
      }
      // Соседи далеко. Кадр позади незаметен, кадр впереди потом выглядит как откат
      const behind = reverse ? b : a, before = reverse ? a : b
      const best = behind === undefined ? before
        : before === undefined || Math.abs(at - behind) <= 1.6 * Math.abs(before - at) ? behind : before
      return { a: frames.get(best) }
    },
    ready: at => !worker || frames.has(Math.floor(at)) && frames.has(Math.ceil(at))
  }
}
