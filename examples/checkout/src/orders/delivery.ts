export function delivery(country: string, weight: number, urgent: boolean): number {
  const sizes = [1, 3, 5, 10]
  const domestic = [300, 500, 800, 1100]
  const regional = [600, 800, 1300, 1700]
  const international = [1400, 1800, 2400, 3200]
  let prices = international
  if (country === 'IN') prices = domestic
  if (country === 'NP') prices = regional
  const index = sizes.findIndex((limit) => weight <= limit)
  if (index < 0) throw new RangeError('Shipment too heavy')
  const base = prices[index]
  const handling = 50
  const express = 200
  const standard = base + handling
  if (urgent) return standard + express
  return standard
}
