import { quote } from '../orders/quote.js'

export function total(prices: number[]) {
  return quote(prices, false)
}
