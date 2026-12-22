import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcile } from './relay.mjs'
import { sample } from './sample.mjs'

const item = sample.feed[0]
const run = (...feed) => reconcile({current: [], feed})
test('sample isolates conflicting sources', () => {
  assert.deepEqual(reconcile(sample).rows.map(r => r.status),
    ['update','create','skip','review','review','create','create','create'])
})
test('replaying the accepted batch produces no writes', () => {
  const {changes} = reconcile(sample)
  const db = new Map([...sample.current, ...changes].map(r => [r.sku, r]))
  assert.deepEqual(reconcile({...sample, current: [...db.values()]}).changes, [])
})
test('deduplicates after case folding', () => {
  assert.equal(run(item, {...item,sku:' P-10 '}).changes.length, 1)
})
test('never merges contradictory stock, even if a sibling is malformed', () => {
  for (const stock of [9, -2, null, 1.1]) {
    assert.deepEqual(run(item, {...item,stock}).changes, [])
  }
})
test('exact decimal conversion and malformed prices', () => {
  assert.equal(run({...item,usd:'1.15'}).changes[0].priceCents, 115)
  for (const usd of ['3.009','1e5','NaN',2]) assert.equal(run({...item,usd}).changes.length, 0)
})
test('keeps zero stock updates out of available facets', () => {
  const result = run({...item,stock:0})
  assert.deepEqual(result.colors,{})
  assert.equal(result.changes[0].stock,0)
})
test('blocks product reassignment and invalid source rows', () => {
  assert.deepEqual(reconcile({...sample,feed:[null,{...item,product:'NO'},{}]}).changes,[])
})
test('ambiguous baseline fails the batch', () => {
  assert.throws(()=>reconcile({...sample,current:[...sample.current,sample.current[0]]}),/Duplicate/)
})

import { audit } from './audit.mjs'
test('NOVA has ink and stock, but never on the same variant', () => {
  const plan = reconcile(sample)
  const hits = audit(plan.current,plan.changes,{color:'ink',ceiling:6500})
  assert.deepEqual(hits.map(h=>h.match), ['P-11',null])
  assert.deepEqual(hits[1].evidence.map(e=>e.failures), [['color'],['sold out']])
})
test('a sibling price cannot make a variant affordable', () => {
  const red = {product:'A', sku:'Z', color:'red', stock:1, priceCents:1100}
  const blue = {...red,sku:'B',color:'blue',priceCents:1000}
  assert.equal(audit([red,blue],[],{color:'red',ceiling:1000})[0].match,null)
  assert.equal(audit([red,blue],[{...red,priceCents:1000}],{color:'red',ceiling:1000})[0].match,'Z')
})
