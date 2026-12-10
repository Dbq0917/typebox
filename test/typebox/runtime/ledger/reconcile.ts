import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { createLedgerDataset } from '../../../../task/ledger/dataset.ts'
import { BLANK_REMARK, createLedgerEngine, reconcileOrders } from '../../../../task/ledger/ledger.ts'

const testDirectory = dirname(fileURLToPath(import.meta.url))
const repositoryRoot = join(testDirectory, '../../../../')
const cliPath = join(repositoryRoot, 'task/ledger/cli.ts')

function freezeLedgerRows(rows: readonly unknown[]): void {
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue
    Object.freeze(row)
    const prototype = Object.getPrototypeOf(row)
    if (prototype !== null && prototype !== Object.prototype) Object.freeze(prototype)
  }
}

function runCli(side: 'page' | 'night'): { report: Record<string, unknown>; wallMs: number } {
  const startedAt = Date.now()
  const stdout = execFileSync(process.execPath, [
    cliPath,
    'evaluate',
    '--demo',
    '--side',
    side,
    '--count',
    '4000'
  ], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 15_000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, NODE_NO_WARNINGS: '1' }
  })
  return { report: JSON.parse(stdout) as Record<string, unknown>, wallMs: Date.now() - startedAt }
}

test('ledger fixture reproduces 4000 rows, 80 layered rows, and 3200 blank remarks', () => {
  const dataset = createLedgerDataset()
  assert.equal(dataset.count, 4000)
  assert.equal(dataset.layeredCount, 80)
  assert.equal(dataset.blankRemarkCount, 3200)

  const layeredRows = dataset.rows.filter((row) => typeof row === 'object' && row !== null && Object.getPrototypeOf(row) !== Object.prototype)
  assert.equal(layeredRows.length, 80)
  for (const row of layeredRows) {
    assert.deepEqual(Object.getOwnPropertyNames(row), ['id'])
  }
})

test('both canonical paths accept all 4000 and fill every blank remark with 无', () => {
  const dataset = createLedgerDataset()
  freezeLedgerRows(dataset.rows)

  const report = reconcileOrders(dataset.rows, { side: 'page' })
  const rejected = report.verdicts.filter((verdict) => !verdict.accepted)
  assert.equal(report.total, 4000)
  assert.equal(report.acceptedCount, 4000, JSON.stringify(rejected.slice(0, 5), null, 2))
  assert.equal(report.rejectedCount, 0)
  assert.equal(report.layeredRowCount, 80)
  assert.equal(report.remarkFilledCount, 3200)
  assert.equal(report.ledger.length, 4000)
  assert.equal(report.ledger.filter((order) => order.remark === BLANK_REMARK).length, 3200)
  assert.ok(report.ledger.every((order) => order.remark.length > 0))
  assert.equal(new Set(report.ledger.map((order) => order.id)).size, 4000)
})

test('reconciliation never adds or changes fields on the source draft', () => {
  const source = [{ id: 'ORD-0001', amount: 12, stage: 'reviewed' }]
  const sourceSnapshot = structuredClone(source)
  const shapeBefore = Object.getOwnPropertyNames(source[0]).slice().sort()
  const prototypeBefore = Object.getPrototypeOf(source[0])

  const report = reconcileOrders(source, { side: 'page' })

  assert.deepEqual(source, sourceSnapshot)
  assert.deepEqual(Object.getOwnPropertyNames(source[0]).slice().sort(), shapeBefore)
  assert.equal(Object.getPrototypeOf(source[0]), prototypeBefore)
  assert.equal((source[0] as Record<string, unknown>).remark, undefined)
  assert.equal(report.ledger[0]?.remark, BLANK_REMARK)

  const frozenSource = [Object.freeze({ id: 'ORD-0002', amount: 1, stage: 'approved' })]
  const frozenReport = reconcileOrders(frozenSource, { side: 'night' })
  assert.equal(frozenReport.acceptedCount, 1)
  assert.equal((frozenSource[0] as Record<string, unknown>).remark, undefined)
})

test('page and night labels produce identical in-process conclusions', () => {
  const dataset = createLedgerDataset()
  const page = reconcileOrders(dataset.rows, { side: 'page' })
  const night = reconcileOrders(dataset.rows, { side: 'night' })

  assert.notEqual(page.side, night.side)
  assert.equal(page.conclusionDigest, night.conclusionDigest)
  assert.deepEqual(page.verdicts, night.verdicts)
  assert.deepEqual(page.ledger, night.ledger)
})

test('separate processes and reversed side order produce one conclusion digest', () => {
  const firstPage = runCli('page')
  const firstNight = runCli('night')
  const secondNight = runCli('night')
  const secondPage = runCli('page')

  const runs = [firstPage, firstNight, secondNight, secondPage]
  for (const run of runs) {
    assert.equal(run.report.total, 4000)
    assert.equal(run.report.acceptedCount, 4000)
    assert.equal(run.report.rejectedCount, 0)
    assert.equal(run.report.layeredRowCount, 80)
    assert.equal(run.report.remarkFilledCount, 3200)
    assert.ok(Number(run.report.elapsedMs) < 2000, `elapsedMs=${String(run.report.elapsedMs)}`)
  }

  const digests = new Set(runs.map((run) => String(run.report.conclusionDigest)))
  assert.equal(digests.size, 1)
  assert.deepEqual(firstPage.report.ledger, firstNight.report.ledger)
})

test('invalid rows are rejected with stable issues instead of being silently accepted', () => {
  const invalidRows = [
    { id: 'BAD-ID', amount: 1, stage: 'reviewed', remark: '' },
    { id: 'ORD-0002', amount: -1, stage: 'reviewed', remark: 'ok' },
    { id: 'ORD-0003', amount: 1, stage: 'unknown', remark: 'ok' },
    { id: 'ORD-0004', amount: 1, stage: 'reviewed', remark: 123 }
  ]
  const report = reconcileOrders(invalidRows)
  assert.equal(report.acceptedCount, 0)
  assert.equal(report.rejectedCount, 4)
  assert.ok(report.verdicts.every((verdict) => verdict.issues.length > 0))
})

test('four thousand rows reconcile well below the two second budget', () => {
  const dataset = createLedgerDataset()
  const engine = createLedgerEngine()
  const startedAt = performance.now()
  const report = reconcileOrders(dataset.rows, { engine })
  const elapsedMs = performance.now() - startedAt
  assert.equal(report.acceptedCount, 4000)
  assert.ok(elapsedMs < 2000, `elapsedMs=${elapsedMs.toFixed(2)}`)
})

test('CLI reads a JSON rows document and writes normalized ledger output', () => {
  const inputPath = join(testDirectory, 'ledger-input.tmp.json')
  const outputPath = join(testDirectory, 'ledger-report.tmp.json')
  const ledgerPath = join(testDirectory, 'ledger-output.tmp.json')
  writeFileSync(
    inputPath,
    JSON.stringify([
      { id: 'ORD-0001', amount: 10, stage: 'reviewed', remark: '' }
    ]),
    'utf8'
  )
  try {
    execFileSync(process.execPath, [
      cliPath,
      'evaluate',
      '--input',
      inputPath,
      '--side',
      'batch',
      '--out',
      outputPath,
      '--ledger-out',
      ledgerPath
    ], { cwd: repositoryRoot, encoding: 'utf8', timeout: 10_000, env: { ...process.env, NODE_NO_WARNINGS: '1' } })
    const report = JSON.parse(readFileSync(outputPath, 'utf8')) as Record<string, unknown>
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) as Array<Record<string, unknown>>
    assert.equal(report.acceptedCount, 1)
    assert.equal(report.remarkFilledCount, 1)
    assert.equal(ledger[0]?.remark, BLANK_REMARK)
  } finally {
    for (const path of [inputPath, outputPath, ledgerPath]) {
      rmSync(path, { force: true })
    }
  }
})
