import { audit } from "./audit.mjs"
import { reconcile } from './relay.mjs'
import { sample } from './sample.mjs'

const $ = selector => document.querySelector(selector)
const dialog = $('dialog')
const json = data => JSON.stringify(data, null, 2)
const dollars = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'})
const labels = {all:'All rows', create:'Create', update:'Update', review:'Review', skip:'Skip'}
let batch = sample
let plan = reconcile(batch)
let filter = 'all'

function element(tag, value, className = '') {
  const node = document.createElement(tag)
  node.textContent = value
  node.className = className
  return node
}

function render() {
  const {rows, changes} = plan
  $('#stats').replaceChildren()
  $('#filters').replaceChildren()
  for (const [status, name] of Object.entries(labels)) {
    const btn = element('button', name)
    btn.setAttribute('aria-pressed', filter === status)
    btn.onclick = () => { filter = status; render(); $('#filters [aria-pressed=true]').focus() }
    $('#filters').append(btn)
    if (status === 'all') continue
    const count = rows.filter(r => r.status === status).length
    const stat = element('div', '', status)
    stat.append(element('span',name), element('b',String(count).padStart(2,'0')))
    $('#stats').append(stat)
  }
  const search = $('#query').value.trim().toLowerCase()
  const visible = rows.filter(r => (filter === 'all' || filter === r.status) &&
    [r.sku, r.item?.title].some(x => x?.toLowerCase().includes(search)))
  const body = $('tbody')
  body.replaceChildren()
  for (const {item, sku, source, status, reason} of visible) {
    const tr = document.createElement('tr')
    tr.append(element('td',sku), element('td',item ? item.title + ' · ' + item.color : '—'),
      element('td', source), element('td', item ? dollars.format(item.priceCents / 100) : '—'),
      element('td',item?.stock ?? '—'))
    const cell = document.createElement('td')
    cell.append(element('span',labels[status],status))
    tr.append(cell, element('td', reason))
    body.append(tr)
  }
  $('#save').disabled = !changes.length
  $('#footer').textContent = visible.length + ' of ' + rows.length + ' rows shown · Export includes all ' +
    changes.length + ' accepted changes, regardless of filters.'
}

$('#query').oninput = render
$('#open').onclick = () => {
  $('textarea').value = json(batch)
  $('#error').textContent = ''
  $('#file').value = ''
  dialog.showModal()
}
$('#file').onchange = async event => {
  const file = event.target.files[0]
  if (!file) return
  try {
    if (file.size > 2_000_000) throw new Error('Choose a file under 2 MB.')
    $('textarea').value = await file.text()
    $('#error').textContent = ''
  } catch (error) { $('#error').textContent = error.message }
}
$('#reset').onclick = () => { $('textarea').value = json(sample); $('#error').textContent = '' }
$('#cancel').onclick = () => dialog.close()
$('#check').onclick = () => {
  try {
    const input = JSON.parse($('textarea').value)
    plan = reconcile(input)
    batch = input
    prepareAudit()
    filter = 'all'
    $('#query').value = ''
    $('#label').textContent = json(input) === json(sample) ? 'Sample batch · Tableware' : 'Custom batch · Local preview'
    render()
    dialog.close()
  } catch (error) { $('#error').textContent = error.message }
}
$('#save').onclick = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([json(plan.changes)], {type:'application/json'}))
  a.download = 'catalog-changes.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
render()

function prepareAudit() {
  const data = new Map([...plan.current, ...plan.changes].map(v => [v.sku,v]))
  const colors = [...new Set([...data.values()].map(v => v.color))].sort()
  $('#color').replaceChildren(...colors.map(color => element('option',color)))
  if (colors.includes('ink')) $('#color').value = 'ink'
  runAudit()
}

function runAudit() {
  const ceiling = Math.round($('#cap').valueAsNumber * 100)
  const target = $('#findings')
  if (!$('#cap').validity.valid) { target.textContent = 'Enter a valid price.'; return }
  const hits = audit(plan.current,plan.changes,{color:$('#color').value,ceiling})
  target.replaceChildren()
  if (!hits.length) target.textContent = 'Neither index finds a match.'
  for (const {product,match,evidence} of hits) {
    const box = element('details','',match ? 'create' : 'review')
    box.append(element('summary',product + (match ? ' · Available as ' + match : ' · False match in flat index')))
    for (const row of evidence) {
      const why = row.failures.length ? 'Fails on ' + row.failures.join(', ') : 'Matches'
      box.append(element('p',[row.sku,row.color,dollars.format(row.priceCents / 100),
        row.stock + ' in stock',why].join(' · ')))
    }
    target.append(box)
  }
}
$('#probe').onsubmit = event => {event.preventDefault(); runAudit()}
$('#color').onchange = runAudit
$('#cap').oninput = runAudit
prepareAudit()
