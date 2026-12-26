// Качает и разбирает фильм в отдельном потоке. У фильма две копии: лёгкая приходит первой и сразу
// годится для показа, полная заменяет её кадр за кадром. Обе порезаны на куски, едут только ближние к пальцу
const sent = new Map()   // номер кадра → 1 лёгкий, 2 полный
const decoders = new Map()
let clip = null, want = null, busy = false, expected = [], waiting = 0, drained
let loading = 0, moved = false, timer, opened = 0
let rate = 0, fresh = 0, mark = 0, heard = 0   // rate: скорость связи, КБ в секунду. Копим байты и раз в 250 мс уточняем
let lag = 200, left = 0                         // сколько мс сервер думает над ответом и сколько байт ещё в пути
const path = []                    // где был палец последние полторы секунды
const WAIT = 2500   // мс на первом экране, после которых считаем, что человек остался
const cost = { 1: .8, 2: 3 }   // мс на кадр времени, уточняется по ходу
let pool = []
let doubt = false, probe = 0, since = 0   // проверка связи, которую браузер назвал 2G

self.onmessage = ({ data }) => {
  if (data.type === 'open') {
    clip = { count: data.count, sources: data.sources.sort((a, b) => b.quality - a.quality) }
    doubt = data.doubt
    opened = performance.now()
    for (const source of clip.sources) for (const part of source.parts) Object.assign(part, { state: 0, loaded: 0, tries: 0, after: 0 })
    feed()
  } else if (data.type === 'want') {
    want = data
    moved ||= data.moved || data.at > 3
    path.push([performance.now(), data.at])
    for (const i of sent.keys()) if (!inside(i)) sent.delete(i)
    feed()
    pump()
  } else if (data.type === 'free') {
    // Память кадров ходит по кругу, иначе уборка мусора сама даёт рывки
    for (const buffer of data.buffers) if (pool.length < 24) pool.push(buffer)
  }
}

// Скорость пальца, кадров в мс: средняя за полторы секунды, взмахи и паузы вместе
function pace(now) {
  while (path.length > 1 && now - path[1][0] > 1500) path.shift()
  return path.length ? (want.at - path[0][1]) / Math.max(300, Math.min(1500, now - path[0][0])) : 0
}

// Куски едут по одному, так ближний приезжает раньше. Следующий просим, когда прошлый почти доехал:
// пока сервер думает, связь не простаивает
const room = () => !loading || loading < 4 && (rate ? left < rate * (lag + 100) : loading < 2)

// Что качать дальше. Лёгкая копия впереди всегда, полная рядом с пальцем и только та, что успеет к нему.
// Кто открыл и сразу ушёл, скачает одно начало. Кто задержался или листает, получает запас вперёд
function feed() {
  const at = want?.at ?? 0, now = performance.now(), run = want ? pace(now) : 0
  const stay = moved || now - opened > WAIT
  // На слабой связи полная копия ждёт, пока лёгкая не уйдёт далеко вперёд
  const later = !rate ? 40 : rate < 400 ? 160 : rate < 1500 ? 80 : 40
  while (clip && room()) {
    let best, least = Infinity, soon = stay ? Infinity : WAIT - (now - opened)
    for (const source of clip.sources) source.parts.forEach((part, n) => {
      if (part.state) return
      const span = source.per * source.step, from = n * span, to = from + span
      const ahead = Math.max(0, from - at), behind = Math.max(0, at - to + 1)
      const far = want?.reverse ? behind + ahead * 2 : ahead + behind * 2, light = source.quality === 1
      if (far > (light ? stay ? Infinity : 700 : moved ? 1000 : stay ? 480 : 150)) return
      if (part.after > now) { soon = Math.min(soon, part.after - now); return }
      let price = light ? far * .25 : later + far
      // Полный кусок, который палец проедет раньше, чем он приедет, только занимает связь: он в конец очереди
      if (!light && rate && Math.abs(run) > .004) {
        const gap = run > 0 ? from - at : at - to, ride = span / Math.abs(run)
        const trip = lag + (left + part.size) / rate
        if (gap / Math.abs(run) < Math.max(100, (trip - ride) * .7)) price += 5000
      }
      if (price < least) { least = price; best = part }
    })
    if (!best) {
      if (soon < Infinity) { clearTimeout(timer); timer = setTimeout(feed, soon + 20) }
      return
    }
    load(best)
  }
}

// Первые 96 КБ решают: быстрее 60 КБ в секунду показываем фильм, медленнее остаются неподвижные кадры
function check(bytes) {
  since ||= performance.now()
  probe += bytes
  if (probe < 96e3) return
  doubt = false
  if (probe / (performance.now() - since) < 60) fail('слабая связь')
}

function meter(bytes) {
  const now = performance.now()
  if (now - heard > 100) mark += now - Math.max(heard, mark)   // ждали ответа: это не скорость
  heard = now
  fresh += bytes
  left -= bytes
  if (now - mark >= 250) {
    rate = rate ? rate + (fresh / (now - mark) - rate) * .3 : fresh / (now - mark)
    mark = now
    fresh = 0
  }
  if (room()) feed()
}

async function load(part) {
  part.state = 1
  if (!loading++) { mark = heard = performance.now(); fresh = 0 }
  left += part.size
  const asked = performance.now()
  let received = 0
  try {
    const response = await fetch(part.url)
    if (!response.ok) throw new Error(part.url)
    lag += (Math.min(1500, performance.now() - asked) - lag) * .3
    const bytes = new Uint8Array(part.size)
    part.loaded = 0
    part.offsets = null
    part.bytes = bytes
    const push = piece => {
      if (doubt) check(piece.length)
      bytes.set(piece, received)
      received += piece.length
      if (!part.offsets && received >= 4) {
        const end = 4 + new DataView(bytes.buffer).getUint32(0, true)
        if (received < end) return
        let at = end
        part.offsets = [at, ...JSON.parse(new TextDecoder().decode(bytes.subarray(4, end))).map(n => at += n)]
      }
      if (!part.offsets) return
      const before = part.loaded
      while (part.loaded < part.offsets.length - 1 && part.offsets[part.loaded + 1] <= received) part.loaded++
      if (part.loaded > before && want) pump()
    }
    if (response.body) {
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        push(value)
        meter(value.length)
      }
    } else { push(new Uint8Array(await response.arrayBuffer())); meter(received) }
    if (received !== part.size || part.loaded !== part.offsets?.length - 1) throw new Error('Кусок оборвался ' + part.url)
    part.state = 2
  } catch {
    // Связь оборвалась: пробуем ещё, пока страница открыта, всё реже
    part.state = part.loaded = 0
    left -= part.size - received
    part.after = performance.now() + Math.min(8000, 500 * 2 ** part.tries++)
  }
  loading--
  feed()
}

const got = (source, j) => source.parts[Math.floor(j / source.per)].loaded > j % source.per
const slice = (source, j) => {
  const part = source.parts[Math.floor(j / source.per)], n = j % source.per
  return part.bytes.subarray(part.offsets[n], part.offsets[n + 1])
}

const inside = i => i >= want.low && i <= want.high

// Что разбирать дальше: сначала дыры на пути пальца, потом замена лёгких кадров полными.
// Полная копия идёт сразу, если телефон успеет разобрать её до прихода пальца, иначе лёгкая.
// Не успевает и она, тогда только ключевые кадры: на такой скорости их хватает глазу
function plan() {
  const [best, light] = [clip.sources[0], clip.sources.at(-1)], { gop } = best
  const last = Math.floor((clip.count - 1) / gop), step = want.reverse ? -1 : 1
  const here = Math.floor(want.at / gop), keys = want.speed * cost[light.quality] > .8
  const blocks = []
  for (let k = 0; k <= last + 1; k++) {
    const g = here + (k > last ? -1 : k) * step, start = g * gop, end = Math.min(clip.count, start + gop)
    if (g >= 0 && g <= last && end > want.low && start <= want.high) blocks.push(start)
  }
  // Кусок ролика, который закрывает этот отрезок. null, если он не скачан или уже отдан
  const piece = (source, start, quality, keys = false) => {
    const first = Math.floor(start / (gop * source.step)) * gop
    const next = Math.min(source.count, first + (keys ? 1 : gop))
    if (!got(source, next - 1)) return null
    const chunks = []
    let need = false
    for (let j = first; j < next; j++) {
      chunks.push(j)
      need ||= inside(j * source.step) && (sent.get(j * source.step) || 0) < quality
    }
    return need ? { source, chunks } : null
  }
  let spent = 0, batch
  for (const start of blocks) {
    if (keys) {
      const hole = piece(light, start, 1, true) || piece(best, start, 1, true)
      if (!hole) continue
      if (batch && (batch.source !== hole.source || batch.chunks.includes(hole.chunks[0]))) continue
      batch ??= { source: hole.source, chunks: [] }
      batch.chunks.push(hole.chunks[0])
      if (batch.chunks.length === 4) return batch
      continue
    }
    const hole = piece(light, start, 1) || piece(best, start, 1)
    if (!hole) continue
    spent += cost[best.quality] * gop
    const arrival = Math.abs(start - want.at) / Math.max(want.speed, .001)
    return spent < arrival * .7 && piece(best, start, best.quality) || hole
  }
  if (batch) return batch
  if (keys) {
    // Ключевые уже на месте: заполняем промежутки там, куда палец ещё не дошёл
    for (const start of blocks) {
      if (Math.abs(start - want.at) < want.speed * cost[light.quality] * gop) continue
      const hole = piece(light, start, 1)
      if (hole) return hole
    }
  }
  if (want.speed * cost[best.quality] > .8) return
  for (const start of blocks) {
    const job = piece(best, start, best.quality)
    if (job) return job
  }
}

async function output(frame) {
  const { i, quality } = expected.shift() ?? {}
  if (i === undefined || !inside(i) || (sent.get(i) || 0) >= quality) {
    frame.close()
    return
  }
  sent.set(i, quality)
  waiting++
  try {
    const w = frame.displayWidth, h = frame.displayHeight, cw = (w + 1) >> 1, ch = (h + 1) >> 1
    const common = { type: 'frame', i, quality, w, h }
    if (frame.format === 'I420' || frame.format === 'NV12') {
      const size = w * h + 2 * cw * ch, at = pool.findIndex(buffer => buffer.byteLength === size)
      const buffer = at < 0 ? new ArrayBuffer(size) : pool.splice(at, 1)[0], bytes = new Uint8Array(buffer)
      const pairs = frame.format === 'NV12'
      await frame.copyTo(bytes, { layout: pairs ? [{ offset: 0, stride: w }, { offset: w * h, stride: 2 * cw }]
        : [{ offset: 0, stride: w }, { offset: w * h, stride: cw }, { offset: w * h + cw * ch, stride: cw }] })
      postMessage({ ...common, bytes, pairs, full: range(bytes, w * h, quality) }, [buffer])
    } else {
      // Кадр живёт в памяти видеокарты и точек не отдаёт
      const bitmap = await createImageBitmap(frame)
      postMessage({ ...common, bitmap }, [bitmap])
    }
  } catch (error) {
    fail(error)
  }
  frame.close()
  if (!--waiting) drained?.()
}

// Браузеры по-разному подписывают диапазон яркости, поэтому смотрим на сами точки:
// в видеодиапазоне темнее 14 не бывает, а чёрного в наших кадрах много
const ranges = new Map()
function range(bytes, size, key) {
  if (!ranges.has(key)) {
    let dark = 0, all = 0
    for (let i = 0; i < size; i += 41, all++) if (bytes[i] < 13) dark++
    ranges.set(key, dark / all > .004 ? 1 : 0)
  }
  return ranges.get(key)
}

function fail(error) {
  postMessage({ type: 'fail', error: String(error) })
}

// У каждой копии свой разборщик: перенастройка на ходу стоит паузы
function decoderFor({ quality, codec, description, w, h }) {
  if (decoders.get(quality)?.state !== 'configured') {
    const decoder = new VideoDecoder({ output, error: fail })
    decoder.configure({ codec, optimizeForLatency: true, codedWidth: w, codedHeight: h,
      description: Uint8Array.from(atob(description), c => c.charCodeAt(0)) })
    decoders.set(quality, decoder)
  }
  return decoders.get(quality)
}

async function pump() {
  if (busy || doubt) return
  busy = true
  try {
    for (;;) {
      const job = want && plan()
      if (!job) break
      const { source, chunks } = job, from = performance.now()
      const cold = !decoders.has(source.quality), decoder = decoderFor(source)
      expected = []
      for (const j of chunks) {
        expected.push({ i: j * source.step, quality: source.quality })
        decoder.decode(new EncodedVideoChunk({
          type: j % source.gop ? 'delta' : 'key', timestamp: j * 20833,
          data: slice(source, j)
        }))
      }
      await decoder.flush()
      if (waiting) await new Promise(done => { drained = done })
      drained = null
      if (chunks.length > 1 && chunks[1] - chunks[0] > 1) {
        // Ключевые кадры о скорости не говорят, понемногу пробуем снова полный ход
        cost[source.quality] *= .85
      } else if (!cold && chunks.length > 1) {
        const spent = (performance.now() - from) / (chunks.length * source.step)
        cost[source.quality] += (spent - cost[source.quality]) * .3
      }
    }
  } catch (error) {
    fail(error)
  }
  busy = false
}
