/*--------------------------------------------------------------------------

Deterministic 4,000-row ledger fixture.

The fixture reproduces the two reported discrepancies without randomness:

- exactly 80 rows keep declared columns on a prototype layer rather than as
  own properties;
- exactly 3,200 rows have a blank remark that the canonical pipeline fills
  with the literal value "无".

---------------------------------------------------------------------------*/

import { ORDER_STAGES } from './ledger.ts'

export interface GeneratedLedgerDataset {
  schemaVersion: string
  seed: number
  count: number
  layeredCount: number
  blankRemarkCount: number
  rows: unknown[]
}

export const LEDGER_DATASET_SEED = 20261211

export function createLedgerDataset(count: number = 4000): GeneratedLedgerDataset {
  if (!Number.isInteger(count) || count <= 0) {
    throw new RangeError('Ledger dataset count must be a positive integer')
  }

  const requestedLayeredCount = count >= 4000 ? 80 : Math.min(80, count)
  const requestedBlankRemarkCount = Math.min(3200, count)
  const layeredIndices = new Set<number>()
  for (let offset = 0; offset < requestedLayeredCount; offset += 1) {
    layeredIndices.add((offset * 50 + 17) % count)
  }
  const blankRemarkIndices = new Set<number>(
    Array.from({ length: requestedBlankRemarkCount }, (_, index) => index)
  )

  const rows: unknown[] = []
  let blankRemarkCount = 0

  for (let index = 0; index < count; index += 1) {
    const id = `ORD-${String(index + 1).padStart(4, '0')}`
    const amount = (index % 997) + 1
    const stage = ORDER_STAGES[index % ORDER_STAGES.length]
    const remarkIsBlank = blankRemarkIndices.has(index)
    if (remarkIsBlank) blankRemarkCount += 1
    const remark = remarkIsBlank ? '' : `备注-${index + 1}`

    if (layeredIndices.has(index)) {
      const upperLayer = { amount, stage, remark }
      const row = Object.create(upperLayer) as Record<string, unknown>
      row.id = id
      rows.push(row)
    } else {
      rows.push({ id, amount, stage, remark })
    }
  }

  return {
    schemaVersion: 'order-ledger-fixture-v1',
    seed: LEDGER_DATASET_SEED,
    count,
    layeredCount: layeredIndices.size,
    blankRemarkCount,
    rows
  }
}
