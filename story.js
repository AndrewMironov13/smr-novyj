// Общее для сборки страницы и фильма
export const VERSION = 2
// Подпапка сайта. На своём домене пустая, в черновике её подставляет tools/demo.mjs
export const BASE = '/smr-novyj'
export const assetURL = path => BASE + path + '?v=' + VERSION
export const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const smooth = t => t * t * (3 - 2 * t)
export const portrait = '(max-aspect-ratio: 4/5)'
// Куда ведёт меню: номера кадров
export const stops = { wrap: 527, tint: 939, polish: 1092, armor: 1256, clean: 1392 }
// Какая услуга на экране. full: зоны риска целиком, такой пункт уже есть в прайсе
const scenes = [[0, ''], [110, 'wrap'], [722, 'tint'], [1040, 'polish'], [1225, 'full'], [1362, 'clean']]
export const serviceAt = frame => scenes.findLast(([from]) => frame >= from)[1]
