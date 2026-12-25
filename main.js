import { setupFilm } from './film.js'

const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const rubles = n => String(n).replace(/\B(?=(\d{3})+$)/g, ' ') + ' ₽'

function campaign() {
  const values = {}
  for (const [name, value] of new URLSearchParams(location.search)) {
    if (/^utm_[a-z0-9_]{1,32}$/i.test(name) && Object.keys(values).length < 10) {
      values[name.toLowerCase()] = value.slice(0, 160)
    }
  }
  try {
    if (Object.keys(values).length) sessionStorage.setItem('smr-utm', JSON.stringify(values))
    else return JSON.parse(sessionStorage.getItem('smr-utm') || '{}')
  } catch { /* The form also works without storage. */ }
  return values
}

function goals() {
  const id = Number(document.documentElement.dataset.metrika)
  if (!id) return () => {}
  const ym = window.ym = window.ym || function () { (ym.a = ym.a || []).push(arguments) }
  ym.l = Date.now()
  const tag = document.createElement('script')
  tag.async = true
  tag.src = 'https://mc.yandex.ru/metrika/tag.js'
  document.head.append(tag)
  ym(id, 'init', { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: false })
  const reach = name => window.ym(id, 'reachGoal', name)
  document.addEventListener('click', event => {
    const name = event.target.closest('[data-goal]')?.dataset.goal
    if (name && name !== 'email') reach(name)
  })
  return reach
}

const utm = campaign(), reach = goals(), film = setupFilm()
const form = $('#lead'), { phone, consent, website } = form.elements
const submit = form.querySelector('[type=submit]')
const failure = $('.failure'), success = $('.success'), list = $('#selected')
const buttons = all('button[data-id]'), counters = all('.count')
const services = new Map()
const selected = new Set()
let wrapColor = null, tintLevel = null
const colorNames = { grey: 'Серый сатин', emerald: 'Изумруд', chameleon: 'Хамелеон', blue: 'Синий' }
const included = $('.service[data-id="full"]').dataset.includes?.split(' ') || []
for (const row of all('.service')) {
  const { id, price, group } = row.dataset
  services.set(id, { name: row.firstElementChild.textContent, price: Number(price), group })
}

function showForm() {
  success.hidden = true
  form.hidden = false
}

function update() {
  let sum = 0
  for (const button of buttons) {
    button.setAttribute('aria-pressed', String(selected.has(button.dataset.id)))
  }
  list.replaceChildren()
  for (const id of selected) {
    const item = services.get(id)
    const row = document.createElement('button')
    let text = item.name
    if (id === 'wrap' && wrapColor) text += ' · ' + colorNames[wrapColor]
    if (id === 'tint' && tintLevel) text += ` · ${tintLevel}%`
    if (item.group === 'film') {
      sum += item.price
      text += ' · ' + rubles(item.price)
    }
    row.type = 'button'
    row.dataset.remove = id
    row.setAttribute('aria-label', 'Убрать из заявки. ' + item.name)
    row.append(text, document.createElement('i'))
    list.append(row)
  }
  if (sum) {
    const line = document.createElement('div')
    line.className = 'total'
    const amount = document.createElement('strong')
    amount.textContent = rubles(sum)
    line.append('Бронеплёнка', amount)
    list.append(line)
  }
  for (const counter of counters) counter.textContent = selected.size || ''
}

function choose(id, on = !selected.has(id), seen = false) {
  if (!services.has(id) || submit.disabled) return
  showForm()
  if (on) {
    if (id === 'full') for (const part of included) selected.delete(part)
    if (included.includes(id)) selected.delete('full')
    // Цвет и плёнку берём с экрана, только если услугу выбрали прямо в фильме
    if (id === 'wrap') wrapColor = seen ? film.color : null
    if (id === 'tint') tintLevel = seen && film.tint < 100 ? film.tint : null
    selected.add(id)
  } else selected.delete(id)
  update()
}

document.addEventListener('click', event => {
  if (event.target.closest('a[href="#request"]')) showForm()
  const target = event.target.closest('[data-id], [data-remove], [data-book]')
  if (!target) return
  if (target.dataset.remove) {
    const next = target.nextElementSibling?.matches('button') ? target.nextElementSibling : target.previousElementSibling
    const id = next?.dataset.remove
    choose(target.dataset.remove, false)
    const focus = [...list.querySelectorAll('button')].find(el => el.dataset.remove === id)
    const destination = focus || $('.order .add')
    destination.focus({ preventScroll: true })
  } else if (target.dataset.id) choose(target.dataset.id)
  else if (services.has(film.service)) choose(film.service, true, true)
})
$('.success button').addEventListener('click', () => {
  showForm()
  phone.focus()
})

function error(field, text) {
  field.setAttribute('aria-invalid', String(Boolean(text)))
  $('#' + field.name + '-error').textContent = text
}

const digits = s => s.replace(/\D/g, '')
function formatPhone() {
  const value = phone.value
  const caret = phone.selectionStart ?? value.length
  const input = digits(value)
  if (!input) { phone.value = ''; return }
  // Accept a complete 8…, +7… or local number in one paste.
  const country = /^[78]/.test(input) && (input.length !== 10 || value.startsWith('+7') || input[0] === '8')
  const local = country ? input.slice(1) : input
  if (local.length > 10 || /[^\d+()\s–‑-]/.test(value)) return
  const parts = [local.slice(0,3), local.slice(3,6), local.slice(6,8), local.slice(8)]
  phone.value = '+7' + parts.map((part, i) => part ? (i < 2 ? ' ' : '-') + part : '').join('')
  let remaining = digits(value.slice(0, caret)).length + (country ? 0 : 1)
  let index = 0
  while (remaining && index < phone.value.length) {
    if (/\d/.test(phone.value[index++])) remaining--
  }
  phone.setSelectionRange(index, index)
}
phone.addEventListener('input', () => {
  error(phone, '')
  formatPhone()
})
phone.addEventListener('paste', e => {
  const pasted = e.clipboardData?.getData('text')
  if (!pasted || !/^(?:[78])?\d{10}$/.test(digits(pasted))) return
  e.preventDefault()
  const value = digits(pasted)
  phone.value = value.length === 10 ? '+7' + value : value
  phone.setSelectionRange(phone.value.length, phone.value.length)
  formatPhone()
  error(phone, '')
})
consent.addEventListener('change', () => error(consent, ''))

form.addEventListener('submit', async e => {
  e.preventDefault()
  if (submit.disabled) return
  failure.hidden = true
  const number = phone.value.replace(/[\s()–‑-]/g, '')
  const valid = /^(?:\+?7|8)?\d{10}$/.test(number)
  error(phone, valid ? '' : 'Введите номер телефона с кодом города или оператора')
  error(consent, consent.checked ? '' : 'Подтвердите согласие на обработку данных')
  if (!valid || !consent.checked) {
    const field = valid ? consent : phone
    field.focus()
    return
  }
  const body = JSON.stringify({
    phone: '+7' + number.slice(-10),
    name: form.elements.namedItem('name').value.trim(),
    consent: consent.checked, website: website.value,
    services: [...selected], color: selected.has('wrap') ? wrapColor : null,
    tint: selected.has('tint') ? tintLevel : null, utm
  })
  submit.textContent = 'Отправляем…'
  submit.disabled = true
  form.setAttribute('aria-busy', 'true')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await Promise.reject(new Error('demo')) && fetch('/api/lead', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body, signal: controller.signal
    })
    const answer = await response.json()
    if (!response.ok || !answer.ok) {
      if (answer.error === 'phone' || answer.error === 'consent') {
        const bad = answer.error === 'phone' ? phone : consent
        error(bad, bad === phone ? 'Проверьте номер телефона' : 'Подтвердите согласие')
        bad.focus()
        return
      }
      throw new Error(response.status === 429 ? 'limit' : 'server')
    }
    form.reset()
    form.hidden = true
    success.hidden = false
    selected.clear()
    update()
    success.focus()
    reach('form_ok')
  } catch (reason) {
    failure.querySelector('p').textContent = reason.message === 'demo' ? 'Это черновик сайта, заявки пока не отправляются' : reason.message === 'limit'
      ? 'Слишком много заявок. Попробуйте через 10 минут или свяжитесь с нами'
      : 'Не получилось отправить заявку. Позвоните или напишите нам'
    failure.hidden = false
    failure.scrollIntoView({ block: 'nearest' })
  } finally {
    clearTimeout(timeout)
    form.removeAttribute('aria-busy')
    submit.disabled = false
    submit.textContent = 'Записаться'
  }
})
