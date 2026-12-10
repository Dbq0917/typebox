/*--------------------------------------------------------------------------

Ledger Reconciliation

A single deterministic judgment core for the interactive and batch ledger
paths. The core reads declared columns through the object layer, creates a
plain canonical record, validates that copy with one compiled TypeBox
schema, and returns a separate normalized ledger. The source rows are never
written.

---------------------------------------------------------------------------*/

import { createHash } from 'node:crypto'
import { Type } from 'typebox'
import Schema from 'typebox/schema'
import type { TLocalizedValidationError } from 'typebox/error'

export const LEDGER_SCHEMA_VERSION = 'order-ledger-v1'
export const BLANK_REMARK = '无'

export const ORDER_STAGES = ['pending', 'reviewed', 'approved', 'closed'] as const
export type OrderStage = (typeof ORDER_STAGES)[number]

const ORDER_KEYS = ['id', 'amount', 'stage', 'remark'] as const
export type OrderKey = (typeof ORDER_KEYS)[number]

export interface NormalizedOrder {
  id: string
  amount: number
  stage: OrderStage
  remark: string
}

export interface OrderVerdict {
  index: number
  id: string | null
  accepted: boolean
  layeredFields: OrderKey[]
  issues: string[]
}

export interface ReconcileReport {
  schemaVersion: string
  side: string
  total: number
  acceptedCount: number
  rejectedCount: number
  remarkFilledCount: number
  layeredRowCount: number
  verdicts: OrderVerdict[]
  ledger: NormalizedOrder[]
  conclusionDigest: string
}

export interface ReconcileOptions {
  side?: string
  engine?: LedgerValidationEngine
}

export interface LedgerValidationEngine {
  check(value: unknown): boolean
  errors(value: unknown): TLocalizedValidationError[]
}

type FieldState = 'own' | 'inherited' | 'missing'

interface ResolvedField {
  key: OrderKey
  value: unknown
  state: FieldState
}

interface CanonicalOrder {
  id: unknown
  amount: unknown
  stage: unknown
  remark: unknown
}

interface CanonicalizeResult {
  canonical: CanonicalOrder
  layeredFields: OrderKey[]
  remarkFilled: boolean
}

export const ORDER_SCHEMA = Type.Object({
  id: Type.String({ pattern: '^ORD-[0-9]{4,8}$' }),
  amount: Type.Number({ minimum: 0, maximum: 100_000_000 }),
  stage: Type.Union(ORDER_STAGES.map((stage) => Type.Literal(stage))),
  remark: Type.String({ minLength: 1, maxLength: 200 })
}, { additionalProperties: false })

export function createLedgerEngine(): LedgerValidationEngine {
  const validator = Schema.Compile(ORDER_SCHEMA)
  return {
    check: (value: unknown): boolean => validator.Check(value),
    errors: (value: unknown): TLocalizedValidationError[] => validator.Errors(value)[1]
  }
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function conclusionDigest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function resolveField(row: unknown, key: OrderKey): ResolvedField {
  if (typeof row !== 'object' || row === null) {
    return { key, value: undefined, state: 'missing' }
  }
  const record = row as Record<PropertyKey, unknown>
  if (Object.prototype.hasOwnProperty.call(record, key)) {
    return { key, value: record[key], state: 'own' }
  }
  if (key in record) {
    return { key, value: record[key], state: 'inherited' }
  }
  return { key, value: undefined, state: 'missing' }
}

export function isBlankRemark(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.length === 0)
}

export function canonicalizeOrder(row: unknown): CanonicalizeResult {
  const fields = ORDER_KEYS.map((key) => resolveField(row, key))
  const byKey = new Map(fields.map((field) => [field.key, field]))
  const remarkField = byKey.get('remark') as ResolvedField
  const remarkFilled = isBlankRemark(remarkField.value)

  return {
    canonical: {
      id: byKey.get('id')?.value,
      amount: byKey.get('amount')?.value,
      stage: byKey.get('stage')?.value,
      remark: remarkFilled ? BLANK_REMARK : remarkField.value
    },
    layeredFields: fields.filter((field) => field.state === 'inherited').map((field) => field.key),
    remarkFilled
  }
}

function formatIssue(error: TLocalizedValidationError): string {
  const instancePath = error.instancePath.length > 0 ? error.instancePath : '/'
  return `${instancePath} ${error.keyword}: ${error.message}`
}

export function reconcileOrders(rows: readonly unknown[], options: ReconcileOptions = {}): ReconcileReport {
  const side = options.side ?? 'canonical'
  const engine = options.engine ?? createLedgerEngine()
  const verdicts: OrderVerdict[] = []
  const ledger: NormalizedOrder[] = []

  let acceptedCount = 0
  let remarkFilledCount = 0
  let layeredRowCount = 0

  rows.forEach((row, index) => {
    const { canonical, layeredFields, remarkFilled } = canonicalizeOrder(row)
    if (layeredFields.length > 0) layeredRowCount += 1
    if (remarkFilled) remarkFilledCount += 1

    const accepted = engine.check(canonical)
    const issues = accepted ? [] : engine.errors(canonical).map(formatIssue)
    if (accepted) {
      acceptedCount += 1
      ledger.push(canonical as unknown as NormalizedOrder)
    }

    verdicts.push({
      index,
      id: typeof canonical.id === 'string' ? canonical.id : null,
      accepted,
      layeredFields,
      issues
    })
  })

  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    side,
    total: rows.length,
    acceptedCount,
    rejectedCount: rows.length - acceptedCount,
    remarkFilledCount,
    layeredRowCount,
    verdicts,
    ledger,
    conclusionDigest: conclusionDigest({
      schemaVersion: LEDGER_SCHEMA_VERSION,
      verdicts: verdicts.map((verdict) => ({
        index: verdict.index,
        id: verdict.id,
        accepted: verdict.accepted,
        layeredFields: verdict.layeredFields,
        issues: verdict.issues
      })),
      ledger
    })
  }
}
