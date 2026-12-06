import { translate, locale } from './language'
// Категории опроса. Код хранится в базе, эмодзи и подпись только на фронте.
const rawCategories: Record<string, [string, string]> = {
  books: ['📚', 'Книги'],
  boardgames: ['🎲', 'Настолки'],
  tech: ['🎧', 'Техника'],
  clothes: ['🧣', 'Одежда'],
  care: ['🧴', 'Уход'],
  sweets: ['🍫', 'Сладкое'],
  art: ['🎨', 'Рисование'],
  coffee: ['☕', 'Кофе и чай'],
  sport: ['⚽', 'Спорт'],
  plants: ['🌱', 'Растения'],
  travel: ['🧳', 'Поездки'],
  events: ['🎟️', 'Концерты, кино'],
  handmade: ['🧶', 'Своими руками'],
  candles: ['🕯️', 'Свечи'],
  mugs: ['🍵', 'Кружки'],
  toys: ['🧸', 'Мягкие игрушки'],
  alcohol: ['🍷', 'Алкоголь'],
  souvenirs: ['🗿', 'Сувениры'],
}
export const LIKE_KEYS = [
  'books',
  'boardgames',
  'tech',
  'clothes',
  'care',
  'sweets',
  'art',
  'coffee',
  'sport',
  'plants',
  'travel',
  'events',
  'handmade',
]
export const DISLIKE_KEYS = [
  'candles',
  'mugs',
  'toys',
  'alcohol',
  'souvenirs',
  'sweets',
  'care',
  'clothes',
  'tech',
  'plants',
]

export const CATEGORIES: Record<string, [string, string]> = Object.fromEntries(
  Object.entries(rawCategories).map(([key, value]) => [
    key,
    new Proxy(value, {
      get(target, prop) {
        return prop === '1' ? translate(target[1]) : Reflect.get(target, prop)
      },
    }),
  ]),
)
