# Ledger Reconciliation

This module gives the interactive page path and the nightly batch path one
deterministic judgment core for the same order batch.

## Invariants

- The same `reconcileOrders` function and compiled `ORDER_SCHEMA` are used by
  every side and process.
- Declared columns are resolved from own properties first and then the
  prototype layer. Values found only on an upper layer are copied into a new
  plain canonical record; the source row and its prototype are never written.
- Blank `remark` values (`undefined`, `null`, or `""`) become the literal
  string `无` in the normalized ledger. Non-empty remarks are preserved.
- Validation runs on the canonical copy. The implementation does not call
  `Value.Default` on the source draft, so validation cannot add default
  columns to the input.
- The conclusion digest is SHA-256 over row verdicts and the normalized
  ledger. Timing and RSS metrics are excluded.

The deterministic fixture contains exactly 4,000 rows, 80 rows with declared
columns on a prototype layer, and 3,200 blank remarks.

## Commands

Run the focused regression suite:

```sh
npm run ledger:test
```

Run the same fixture through two diagnostic side labels in separate processes:

```sh
node task/ledger/cli.ts evaluate --demo --side page
node task/ledger/cli.ts evaluate --demo --side night
```

Check a JSON document containing an array of order rows:

```sh
node task/ledger/cli.ts evaluate --input orders.json --side batch --out report.json --ledger-out ledger.json
```

The focused suite also spawns the CLI in reversed page/night order and asserts
that all processes produce the same `conclusionDigest`.

## Verified locally

- `npm run ledger:test`: 8 focused tests pass.
- `node --test test/typebox/runtime/schema/additional.ts`: 20 tests pass,
  including the inherited-prototype regression.
- `npm run check`: TypeScript 7.0.2 project check passes.
- `npm run lint`: Deno lint checks 708 source files.
- `npm run fast`: 40,968 JSON Schema and runtime tests pass with 0 failures.

For the deterministic 4,000-row demo, the CLI reports 4,000 accepted rows,
80 layered rows, and 3,200 blank remarks normalized to `无`. The measured
reconciliation core is about 22 ms for 4,000 rows; the complete Node CLI
process finishes in about 0.3 seconds on the verification machine. The
page/night digests and normalized ledgers are identical across separate
processes and reversed execution order.

## TypeBox consistency fix

`src/schema/engine/additionalProperties.ts` previously used an own-property
count fast path for `additionalProperties: false` when every schema property
was required. That count rejected rows whose required columns were readable
through a prototype, while the dynamic `Check` engine accepted them because
`Guard.HasPropertyKey` uses `key in value`. The fast path now verifies each own
key against the declared property list, matching the dynamic engine.

`test/typebox/runtime/schema/additional.ts` covers inherited required columns,
ordinary own rows, own unknown properties, and inherited extra properties.
