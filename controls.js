// Кнопки цветов и регулятор тонировки поверх фильма
import { assetURL, clamp, smooth } from './story.js'

const COLOURS = [['seraya', 527, 'Серый сатин', 'grey'], ['izumrud', 583, 'Изумруд', 'emerald'], ['hameleon', 645, 'Хамелеон', 'chameleon'], ['sinyaya', 711, 'Синий', 'blue']]
const HALF = [553, 613, 676]                     // середины волн в фильме: чей цвет сейчас на машине
const LEVELS = [5, 15, 20, 35, 75, 100]
// Видимая яркость салона за плёнкой. Подобрано на глаз между одним и двумя проходами света, чтобы 15, 20 и 35 различались
const seen = v => (v / 100) ** .7, CLEAR = LEVELS.map(v => (seen(v) - seen(5)) / (1 - seen(5)))
const WAVE = 850, MELT = 220

export function createControls({ stage, shape, stop, wake, jump, calm, live }) {
  const all = document.querySelector('#colors'), film = document.querySelector('#levels')
  const colour = [...all.querySelectorAll('input')], level = [...film.querySelectorAll('input')]
  const colourName = document.querySelector('#color-name'), levelName = document.querySelector('#tint-name')
  const FILES = [...COLOURS.map(c => c[0]), 'volna', 'stekla', 'stekla-maska']
  let ready = null, waiting = [], waves = [], away = 0, chosen = 0, from = 0, since = -1e4, mix = 0, shownColour = -1, shownLevel = -1

  // Картинки лёгкие (меньше 200 КБ), приезжают заранее и по одной уходят на видеокарту
  function load() {
    return ready ??= Promise.all(FILES.map(async name => {
      const blob = await (await fetch(assetURL(`/img/film/${name}.webp`))).blob()
      const image = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      waiting.push([name, image]); wake()
    })).catch(() => { ready = null })
  }
  const upload = () => { const [name, image] = waiting.shift(); stage.store(name, { w: image.width, h: image.height, image }) }

  async function paint(i) {
    if (!live()) return jump(COLOURS[i][1])
    await load()
    while (waiting.length) upload()
    waves.push({ i, start: performance.now(), scroll: scrollY, done: 0 })
    wake()
  }
  colour.forEach((input, i) => input.addEventListener('change', () => { load(); paint(i) }))
  function dim(i) {
    if (i === chosen) return
    load(); from = mix; since = performance.now(); chosen = i; wake()
  }
  level.forEach((input, i) => input.addEventListener('change', () => dim(i)))
  // По образцам плёнки можно вести пальцем
  for (const [row, list] of [[film, level], [all, colour]]) {
    let held = false
    row.addEventListener('pointerdown', () => { held = true })
    addEventListener('pointerup', () => { held = false }); addEventListener('pointercancel', () => { held = false })
    row.addEventListener('pointermove', event => {
      if (!held || row === all) return
      const box = row.getBoundingClientRect(), i = clamp(Math.floor((event.clientX - box.left) / box.width * list.length), 0, list.length - 1)
      if (!list[i].checked) { list[i].checked = true; dim(i) }
    })
  }

  return {
    // Что сейчас на машине: уходит в заявку вместе с услугой
    get colour() { return COLOURS[Math.max(0, shownColour)][3] },
    get level() { return LEVELS[chosen] },
    lost() { ready = null; waiting = []; waves = [] },
    // Подпись и отмеченный образец идут за цветом машины на экране
    follow(at) {
      const now = waves.length ? waves.at(-1).i : HALF.filter(k => at >= k).length
      if (now === shownColour) return
      shownColour = now
      colour[now].checked = true
      colourName.textContent = COLOURS[now][2]
    },
    // Что положить поверх кадра at. clip: кадр фильма под накладкой
    layers(at, clip, now, moved) {
      const out = []
      if (at > 380 && at < stop.ton + 61) load()
      if (waiting.length && !moved) { upload(); if (waiting.length) wake() }
      // Цвет: волна дошла до конца, фильм под ней тихо переставлен на этот цвет, накладка тает
      const here = Math.min(clamp((at - 521.5) / 2), clamp((720 - at) / 3))
      for (const wave of waves) {
        const t = calm ? 1 : clamp((now - wave.start) / WAVE), e = .55 * t + .45 * smooth(t)
        wave.full = t === 1
        out.push({ key: COLOURS[wave.i][0], map: 'volna', box: shape.cvet, alpha: here, edge: [e * (1 + shape.kraj) + (t === 1 ? shape.kraj : 0), 1 / shape.kraj] })
      }
      const top = waves.at(-1)
      if (top?.full) {
        waves = [top]; out.splice(0, out.length - 1)
        if (!top.done) {
          top.done = now
          top.stay = Math.abs(scrollY - top.scroll) > 4      // человек уже листает дальше, не мешаем
          if (!top.stay) jump(COLOURS[top.i][1])
        }
        const same = top.stay || Math.abs(clip.a.i - COLOURS[top.i][1]) < 2 && (clip.a.quality === 2 || now - top.done > 1500)
        if (same) top.melt ??= now
        const left = top.melt ? 1 - clamp((now - top.melt) / MELT) : 1
        out[0].alpha *= left
        if (!left || !here) { waves = []; out.length = 0 }
      }
      this.follow(at)

      // Тонировка: прозрачные стёкла поверх кадра с плёнкой 5 %. К нырку плёнка возвращается сама
      const stay = Math.min(clamp((at - stop.ton + 8) / 6), 1 - smooth(clamp((at - stop.ton - .82) / .17)))
      const t = clamp((now - since) / 260); mix = from + (CLEAR[chosen] - from) * smooth(t)
      if (mix * stay > .001) out.push({ key: 'stekla', map: 'stekla-maska', box: shape.stekla, alpha: +(mix * stay).toFixed(4) })
      const levelNow = stay > .5 ? chosen : 0
      if (levelNow !== shownLevel) {
        shownLevel = levelNow; level[levelNow].checked = true
        levelName.textContent = levelNow === 5 ? 'Без плёнки' : `Плёнка ${LEVELS[levelNow]}%`
      }
      if (waves.length || t < 1) wake()
      return out
    }
  }
}
