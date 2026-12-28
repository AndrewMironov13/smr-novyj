export const levels = [5, 15, 20, 35, 75]
export const money = n => String(n).replace(/\B(?=(\d{3})+$)/g, ' ') + ' ₽'

export function colorName(palette, color) {
  if (!color || typeof color.finish !== 'string' || !Object.hasOwn(palette.finishes, color.finish)) return ''
  const colors = color.finish === 'shift' ? palette.shift : palette.colors
  const paint = colors.find(c => c.id === color.id)
  return paint ? paint.name + ', ' + palette.finishes[color.finish].toLowerCase() : ''
}

// Базовую цену берём один раз за раздел, даже если выбрано несколько стёкол
export function total(items) {
  const groups = new Map()
  for (const item of items) {
    if (!groups.has(item.group)) groups.set(item.group, [])
    groups.get(item.group).push(item)
  }
  let price = 0, least = false, ask = 0
  for (const parts of groups.values()) {
    const base = parts[0].base
    const lines = base && parts.every(p => p.price == null) ? [base] : parts
    for (const item of lines) {
      if (item.price == null) ask++
      else price += item.price
      if (item.least) least = true
    }
  }
  return { price, least, ask }
}

export function cost({ price, least, ask = 0 }) {
  if (price == null) return 'по запросу'
  if (!price && ask) return 'Цену назовём после осмотра'
  return (least ? 'от ' : '') + money(price) + (ask ? ' и ещё ' + ask + ' по запросу' : '')
}
