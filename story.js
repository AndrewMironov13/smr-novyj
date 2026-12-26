// Общее для сборки страницы и фильма
export const VERSION = 11
// Подпапка сайта. На своём домене пустая, в черновике её подставляет tools/demo.mjs
export const BASE = '/smr-novyj'
export const assetURL = path => BASE + path + '?v=' + VERSION
export const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const smooth = t => t * t * (3 - 2 * t)
export const portrait = '(max-aspect-ratio: 4/5)'
// Сколько прокрутки занимает включение света перед первым кадром фильма
export const DAWN = 480
// Куда ведёт меню: номера кадров
export const stops = { wrap: 527, tint: 1136, polish: 1243, armor: 1413, clean: 1754 }
// Какая услуга на экране. full: зоны риска целиком, такой пункт уже есть в прайсе
const scenes = [[0, ''], [110, 'wrap'], [722, 'tint'], [1222, 'polish'], [1359, 'full'], [1650, 'clean'], [1935, 'school']]
export const serviceAt = frame => scenes.findLast(([from]) => frame >= from)[1]
