// Фильм первого экрана: одна лента, один холст, прокрутка ведёт кадр
import { createStage } from './stage.js'
import { createFlights } from './flight.js'
import { createControls } from './controls.js'
import { DAWN, assetURL, clamp, portrait, serviceAt, smooth } from './story.js'

const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]

const WING = .08   // то же число в film.css, --wing

export function setupFilm() {
  const { count, put, stop, shape, stills, clips } = JSON.parse($('#film-data').textContent)
  const root = document.documentElement, film = $('#film'), screen = $('.screen'), plane = $('.plane')
  const canvas = $('#stage'), glow = $('#glow'), images = all('.still'), titles = all('.t')
  const header = $('.mast'), shell = $('.mast-shell'), toggle = $('.menu-toggle'), links = all('#menu a'), dock = $('.dock'), book = $('.captions .btn')
  const prices = $('#prices'), training = $('#training'), reviews = $('#reviews'), request = $('#request')
  const total = put.at(-1) + DAWN, narrow = matchMedia(portrait)
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const ranges = titles.map(node => node.dataset.k.split(',').map(Number)), raised = titles.map(node => titles.indexOf($('#' + (node.dataset.lift || 'none'))))
  let queued = false, target = 0, first = 0, eye = 0, before = 0, last = 0, reverse = false, at = 0
  let past = 0, k = 1, top = 0, height = 0, low = false, marks = {}, active, light, held = 'temno', front = 0, dawn = 0, waiting = false

  // Для проверки: сколько раз экран обновился без нового кадра, пока лента двигалась
  const stat = window.stat = { shown: 0, missed: 0, at: 0 }
  const wake = () => { if (!queued) { queued = true; last = performance.now(); requestAnimationFrame(frame) } }
  const stage = createStage(canvas, { lost: () => { controls.lost(); lamps(); wake() } })
  const flights = createFlights({ clips, count, enabled: stage.video, invalidate: wake, change: plain })
  const controls = createControls({ stage, shape, stop, wake, calm, jump, live: () => flights.alive })
  if (!flights.alive) plain()
  lamps()

  // Фильма не будет: старый браузер или экономия трафика. Остаются неподвижные кадры
  function plain() {
    root.classList.add('stills')
    delete root.dataset.ready
  }

  // Включение света: тёмный и светлый первый кадр и карта, какая лампа куда светит
  function lamps() {
    if (!flights.alive || !stage.video) return
    waiting = true
    Promise.all([['temno', 'temno'], ['svetlo', 'kadr-0'], ['map', 'karta-sveta']].map(([key, file]) =>
      fetch(assetURL(`/img/film/${file}.webp`)).then(answer => answer.blob())
        .then(blob => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
        .then(image => { stage.store(key, { w: image.width, h: image.height, image }) })))
      .catch(() => {}).then(() => { waiting = false; wake() })
  }

  function jump(n) {
    scrollTo({ top: top + (put[n] + DAWN) * k, behavior: 'instant' })
    target = first = eye = before = clamp(scrollY - top, 0, total * k)
    wake()
  }

  function measure() {
    height = screen.offsetHeight
    k = Math.max(.01, (film.offsetHeight - height) / total)
    const y = node => node.getBoundingClientRect().top + scrollY
    top = y(film)
    // gone: своя кнопка фильма ушла под верх экрана, можно показывать нижнюю панель
    marks = { end: top + total * k, gone: y(book) + book.offsetHeight - (y(screen) - top) + total * k, prices: y(prices), training: y(training), reviews: y(reviews), request: y(request) }
    low = innerHeight <= 620
    const ratio = Math.min(devicePixelRatio || 1, 2.5), w = plane.clientWidth, h = plane.clientHeight
    const size = Math.min(1, 1440 / (h * ratio))
    // На широком экране холст заходит за край кадра: там он тает, а машина остаётся целой
    stage.resize(Math.round(w * ratio * size), Math.round(h * ratio * size), narrow.matches ? 0 : WING)
    wake()
  }

  // Прокрутка → номер кадра по карте: стоячие места короче
  function frameAt(y) {
    const v = clamp(y / k - DAWN, 0, total - DAWN)
    let a = 0, b = put.length - 1
    while (b - a > 1) { const m = (a + b) >> 1; put[m] <= v ? a = m : b = m }
    return Math.min(count - 1, a + (v - put[a]) / (put[b] - put[a]))
  }

  const span = ([a, b]) => Math.min(a ? clamp((at - a) / 9) : 1, b < count ? clamp((b - at) / 9) : 1)

  function caption() {
    titles.forEach((node, i) => {
      const o = span(ranges[i])
      const lift = raised[i] < 0 || !flights.alive ? 0 : (low ? 56 : 62) * smooth(span(ranges[raised[i]]))   // подпись уступает место кнопкам
      const style = `opacity:${+o.toFixed(3)};transform:translate3d(0,${((1 - o) * 14 - lift).toFixed(1)}px,0);visibility:${o ? 'visible' : 'hidden'}`
      if (node.at !== style) node.style.cssText = node.at = style
    })
  }

  // Ближайший неподвижный кадр: пока фильм не приехал или вместо него
  function still() {
    const near = dawn < .5 ? 'temno' : stills.reduce((best, n) => Math.abs(put[n] - put[Math.round(at)]) < Math.abs(put[best] - put[Math.round(at)]) ? n : best)
    if (held === near) return
    held = near
    const next = images[1 - front]
    next.src = assetURL(`/img/film/${near === 'temno' ? near : 'kadr-' + near}.webp`)
    next.decode().then(() => {
      if (held !== near) return
      images[front].classList.remove('show')
      next.classList.add('show')
      front = 1 - front
    }, () => {})
  }

  // На широком экране вокруг кадра разливается его же свет
  function shine() {
    if (narrow.matches) return
    light ??= glow.getContext('2d', { alpha: false })
    light.drawImage(canvas, 0, 0, glow.width, glow.height)
  }

  function frame(now) {
    queued = false
    const dt = Math.min(64, now - last || 16), f = calm ? 1 : 1 - Math.exp(-dt / 62)
    last = now
    target = clamp(scrollY - top, 0, total * k)
    // Ушли ниже фильма: догонять нечего
    if (scrollY > marks.end + height) first = eye = before = target
    first += (target - first) * f
    eye += (first - eye) * f
    if (Math.abs(target - eye) < .15) first = eye = target
    if (Math.abs(eye - before) > .01) reverse = eye < before
    at = frameAt(eye)
    // Свет загорается с самого начала прокрутки и к первому кадру горит весь
    dawn = calm ? Number(eye / k > DAWN / 2) : clamp((eye / k - 12) / (DAWN - 30))
    const speed = Math.abs(eye - before), moving = speed > .3, band = .02 + .26 * Math.min(1, speed / 5)
    before = eye
    stat.at = at
    if (scrollY <= marks.end + height) {
      const clip = flights.pick(at, reverse, dawn > 0)
      if (flights.alive && (dawn < 1 || at < 1 && !clip?.a) && stage.has('temno') && stage.has('svetlo') && stage.has('map')) {
        stage.draw({ a: 'temno', b: 'svetlo', mode: 'light', t: dawn, fade: [1, 1] })
        if (stage.fresh) shine()
        if (!root.dataset.ready) root.dataset.ready = '1'
        stat.shown++
      } else if (clip?.a && !(waiting && dawn < 1)) {        // лампы ещё едут: держим тёмную заставку, светлым кадром не мигаем
        // Чем тише едем, тем меньше смешиваем: в покое один чёткий кадр
        if (clip.b) clip.mix = smooth(clamp((clip.mix - .5 + band) / (2 * band)))
        stage.draw({ a: null, clip: { ...clip, alpha: 1, fade: 1 }, layers: controls.layers(at, clip, now, moving) })
        if (stage.fresh) shine()
        if (!root.dataset.ready) root.dataset.ready = '1'
        stat.shown++
        stat.near = Math.max(0, Math.round(Math.abs(clip.a.i - at) - 1))
        if (moving && stat.near > 1) stat.missed++
      } else {
        if (moving) stat.missed++
        if (!root.dataset.ready) still()
        if (!flights.alive) controls.follow(at)
      }
      caption()
    }
    page()
    if (eye !== target || !flights.ready(at) && scrollY <= marks.end + height) wake()
  }

  // Меню и нижняя панель следят за прокруткой
  function page() {
    const y = scrollY, line = y + innerHeight * .3
    dock.hidden = !narrow.matches || y < marks.gone || y + innerHeight > marks.request || header.classList.contains('open')
    // Ниже фильма шапка стоит на чёрном. На телефоне прячется, пока листают вниз
    const below = y > marks.end + 2
    shell.classList.toggle('solid', below)
    if (!below || y < past - 4 || header.classList.contains('open')) shell.classList.remove('away')
    else if (y > past + 4 && (narrow.matches || innerHeight <= 500)) shell.classList.add('away')
    past = y
    const id = serviceAt(at)
    const section = line >= marks.request ? 'request' : line >= marks.reviews ? 'reviews' : line >= marks.training ? 'training' : line >= marks.prices ? 'prices' : id === 'full' ? 'armor' : id === 'school' ? 'training' : id
    if (active === section) return
    active = section
    for (const link of links) {
      if (link.hash === '#' + section) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    }
  }

  function menu(open) {
    header.classList.toggle('open', open)
    toggle.setAttribute('aria-expanded', String(open))
    toggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню')
    wake()
  }
  toggle.addEventListener('click', () => menu(!header.classList.contains('open')))
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('open')) { menu(false); toggle.focus() }
  })
  document.addEventListener('click', event => {
    if (event.target.closest('a') || !header.contains(event.target)) menu(false)
  })
  for (const link of all('[data-frame]')) link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    jump(Number(link.dataset.frame))
  })

  addEventListener('scroll', wake, { passive: true })
  addEventListener('resize', measure, { passive: true })
  const observer = new ResizeObserver(measure)
  for (const node of [screen, film, prices, training, reviews]) observer.observe(node)
  measure()
  const wanted = Number(new URLSearchParams(location.search).get('k') ?? NaN)
  if (Number.isFinite(wanted)) jump(clamp(Math.round(wanted), 0, count - 1))
  first = eye = before = target = clamp(scrollY - top, 0, total * k)
  window.film = { put, count, frameAt, get k() { return k }, get top() { return top + DAWN * k }, get dawn() { return dawn } }

  return {
    // Услуга, которая сейчас на экране: её добавляет в заявку кнопка «Записаться»
    get service() { return scrollY > marks.end + height / 2 ? '' : serviceAt(at) },
    get color() { return at < 515 ? 'grey' : controls.colour },
    get tint() { return controls.level }
  }
}
