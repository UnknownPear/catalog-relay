// Preflight a partial catalog feed. Absence is never a delete operation.
const field = (value, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 160) {
    throw new Error('Invalid ' + label)
  }
  return value.trim().replace(/\s+/g, ' ')
}

function identifier(value, label) {
  const id = field(value, label)
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(id)) throw new Error('Invalid ' + label)
  return id.toUpperCase()
}

function integer(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 999999999) {
    throw new Error('Invalid ' + label)
  }
  return value
}

// Convert decimal strings by splitting digits, without floating-point multiplication.
function cents(value) {
  if (typeof value !== 'string' || !/^\d{1,7}(\.\d{1,2})?$/.test(value)) {
    throw new Error('Expected a USD price like 19.95')
  }
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

function normalize(row) {
  const sku = identifier(row.sku, 'SKU')
  const product = identifier(row.product, 'product ID')
  const title = field(row.title, 'title')
  const color = field(row.color, 'color').toLowerCase()
  const priceCents = integer(row.priceCents, 'price in cents')
  const stock = integer(row.stock, 'stock')
  return { sku, product, title, color, priceCents, stock }
}

function adapt(row) {
  if (row.source === 'studio') {
    return normalize({ ...row, priceCents: cents(row.usd) })
  }
  if (row.source === 'depot') {
    return normalize({
      sku: row.code, product: row.family, title: row.name,
      color: row.finish, stock: row.available, priceCents: row.cents
    })
  }
  throw new Error('Expected a studio or depot source')
}

function same(a, b) {
  return Object.keys(a).every(key => a[key] === b[key])
}

export function reconcile(input) {
  if (!Array.isArray(input?.current) || !Array.isArray(input.feed)) {
    throw new Error('Provide a JSON object with current and feed arrays.')
  }
  if (input.current.length + input.feed.length > 10000) throw new Error('Limit: 10,000 total rows')
  const index = new Map()
  for (const row of input.current) {
    const item = normalize(row)
    if (index.has(item.sku)) throw new Error('Duplicate SKU in current catalog: ' + item.sku)
    index.set(item.sku, item)
  }

  // Group before planning writes. One malformed sibling blocks the entire SKU.
  const groups = new Map()
  const rows = []
  const changes = []
  for (const [i, raw] of input.feed.entries()) {
    const record = { row: i + 1, sku: '—', source: String(raw?.source ?? '—'), status: 'review' }
    rows.push(record)
    try {
      record.sku = identifier(raw?.source === 'depot' ? raw.code : raw?.sku, 'SKU')
      if (!groups.has(record.sku)) groups.set(record.sku, [])
      groups.get(record.sku).push(record)
      record.item = adapt(raw)
    } catch (error) {
      record.reason = error.message
    }
  }

  for (const [sku, group] of groups) {
    const [first, ...duplicates] = group
    const next = first.item
    const prev = index.get(sku)
    if (!next || duplicates.some(r => !r.item || !same(r.item, next))) {
      for (const row of group) row.reason ??= 'Conflicting records for this SKU'
      continue
    }
    if (prev && prev.product !== next.product) {
      for (const row of group) row.reason = 'SKU already belongs to ' + prev.product
      continue
    }
    for (const row of duplicates) {
      row.status = 'skip'
      row.reason = 'Duplicate of row ' + first.row
    }
    const diff = prev ? Object.keys(next).filter(k => next[k] !== prev[k]) : []
    first.status = !prev ? 'create' : diff.length ? 'update' : 'skip'
    first.reason = !prev ? 'New variant' : diff.length ? diff.join(', ') : 'Already in sync'
    if (first.status !== 'skip') changes.push(next)
  }

  // A variant filter must match a single buyable SKU, even within a family.
  const facets = new Map()
  for (const item of changes) {
    if (item.stock === 0) continue
    facets.set(item.color, (facets.get(item.color) ?? 0) + 1)
  }
  return { current: [...index.values()], changes, rows, colors: Object.fromEntries(facets) }
}
