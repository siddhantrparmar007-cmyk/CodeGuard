import { formatCurrency } from '../ui/format.js'

export function total(prices: number[]) {
  return formatCurrency(prices.reduce((sum, price) => sum + price, 0))
}
