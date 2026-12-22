// Compare a flattened product index to an index that preserves variant boundaries.
export function audit(current, changes, {color, ceiling}) {
  if (!Number.isSafeInteger(ceiling) || ceiling < 0) throw new Error('Invalid price ceiling')
  const after = new Map([...current, ...changes].map(row => [row.sku, row]))
  const families = Map.groupBy([...after.values()], v => v.product)
  const results = []
  const inColor = row => row.color === color
  const affordable = row => row.priceCents <= ceiling
  const stocked = row => row.stock > 0
  for (const [product, variants] of families) {
    // Each predicate can independently match a different sibling in a flat index.
    if (![inColor, affordable, stocked].every(test => variants.some(test))) continue
    const valid = variants.filter(v => inColor(v) && affordable(v) && stocked(v))
    valid.sort((a,b) => a.priceCents - b.priceCents || a.sku.localeCompare(b.sku,'en'))
    const evidence = variants.map(v => ({
      sku:v.sku, color:v.color, priceCents:v.priceCents, stock:v.stock,
      failures:[!inColor(v) && 'color', !affordable(v) && 'price', !stocked(v) && 'sold out'].filter(Boolean)
    }))
    results.push({product, match:valid[0]?.sku ?? null, evidence})
  }
  return results
}
