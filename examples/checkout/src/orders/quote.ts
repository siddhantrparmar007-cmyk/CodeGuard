import { roundCents } from './round.js'

export function quote(prices: number[], member: boolean): number {
  const valid = prices.filter((price) => price > 0)
  const subtotal = valid.reduce((sum, price) => sum + price, 0)
  const rate = member ? 0.9 : 1
  const discounted = subtotal * rate
  return roundCents(discounted)
}
