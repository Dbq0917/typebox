#!/usr/bin/env node
/*--------------------------------------------------------------------------

Ledger reconciliation CLI.

Examples:
  node task/ledger/cli.ts evaluate --demo --side page
  node task/ledger/cli.ts evaluate --demo --side night
  node task/ledger/cli.ts evaluate --input orders.json --side batch

The side label is diagnostic only. Both labels call the same
reconcileOrders implementation and therefore produce the same conclusion
digest for the same rows.

---------------------------------------------------------------------------*/

import { readFile, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { createLedgerDataset } from './dataset.ts'
import { reconcileOrders, type ReconcileReport } from './ledger.ts'

interface CliReport extends ReconcileReport {
  elapsedMs: number
  maxRssBytes: number
  nodeVersion: string
}

interface CliArguments {
  demo: boolean
  help: boolean
  input?: string
  out?: string
  ledgerOut?: string
  side: string
  count: number
}

function printHelp(): void {
  process.stdout.write(`Usage:
  node task/ledger/cli.ts evaluate [--demo | --input <path>] [options]

Options:
  --demo              Generate the deterministic 4,000-row fixture.
  --input <path>      Read a JSON array or { rows: [...] } document.
  --side <label>      Diagnostic side label (default: canonical).
  --count <n>         Fixture row count (default: 4000).
  --out <path>        Write the full report as JSON.
  --ledger-out <path> Write the normalized accepted ledger as JSON.
  --help              Show this help.
`)
}

function parseCliArguments(argv: string[]): CliArguments {
  const parsed = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      demo: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
      input: { type: 'string' },
      out: { type: 'string' },
      'ledger-out': { type: 'string' },
      side: { type: 'string', default: 'canonical' },
      count: { type: 'string', default: '4000' }
    }
  })
  const count = Number(parsed.values.count)
  if (!Number.isInteger(count) || count <= 0) {
    throw new RangeError(`Invalid --count: ${String(parsed.values.count)}`)
  }
  return {
    demo: parsed.values.demo,
    help: parsed.values.help,
    input: parsed.values.input,
    out: parsed.values.out,
    ledgerOut: parsed.values['ledger-out'],
    side: parsed.values.side,
    count
  }
}

async function loadRows(arguments_: CliArguments): Promise<unknown[]> {
  if (arguments_.demo) {
    return createLedgerDataset(arguments_.count).rows
  }
  if (arguments_.input === undefined) {
    throw new Error('Provide --demo or --input <path>')
  }
  const document = JSON.parse(await readFile(arguments_.input, 'utf8')) as unknown
  if (Array.isArray(document)) return document
  if (typeof document === 'object' && document !== null && Array.isArray((document as { rows?: unknown }).rows)) {
    return (document as { rows: unknown[] }).rows
  }
  throw new Error('Input JSON must be an array or an object with a rows array')
}

async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const arguments_ = parseCliArguments(argv)
  if (arguments_.help || argv[0] === 'help') {
    printHelp()
    return 0
  }

  const rows = await loadRows(arguments_)
  const startedAt = performance.now()
  const report = reconcileOrders(rows, { side: arguments_.side })
  const elapsedMs = performance.now() - startedAt
  const maxRssBytes = process.resourceUsage().maxRSS * 1024
  const cliReport: CliReport = {
    ...report,
    elapsedMs: Number(elapsedMs.toFixed(3)),
    maxRssBytes,
    nodeVersion: process.version
  }

  if (arguments_.out !== undefined) {
    await writeFile(arguments_.out, `${JSON.stringify(cliReport, null, 2)}\n`, 'utf8')
  } else {
    process.stdout.write(`${JSON.stringify(cliReport, null, 2)}\n`)
  }
  if (arguments_.ledgerOut !== undefined) {
    await writeFile(arguments_.ledgerOut, `${JSON.stringify(report.ledger, null, 2)}\n`, 'utf8')
  }
  return 0
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error)
  process.stderr.write(`ledger reconciliation failed: ${message}\n`)
  process.exitCode = 1
})
