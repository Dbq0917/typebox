# Type.Merge

Merges two object-like segments into a single flat Object type. The Right segment
overrides same-named properties of the Left segment, while the Left annotation
layer is retained: `Default` values, `Readonly` / `Optional` modifiers and
property Codecs are carried onto the overriding property when the Right side
does not replace them. The result is one Object schema (not an `allOf` /
Intersect union), so serialization, validation, defaulting and codecs all
operate on the merged structure directly.

`Merge` accepts `Object`, `Tuple` and `Intersect` segments. `Ref` segments are
resolved through the Instantiate context, or via the context-first overload.

## Example

```typescript
const CommonBill = Type.Object({
  id: Type.Readonly(Type.String()),
  createdAt: Type.Readonly(
    Type.Codec(Type.String())
      .Decode((value: string) => new Date(value))
      .Encode((value: Date) => value.toISOString())
  ),
  currency: Type.String({ default: 'CNY' })
})

const TenantBill = Type.Object({
  createdAt: Type.String({ minLength: 1 }), // overrides the wire core
  amount: Type.Number()
})

const Bill = Type.Merge(CommonBill, TenantBill)
// Bill is a flat TObject with keys id, createdAt, currency and amount.
// StaticDecode<typeof Bill> resolves createdAt as Date; the retained
// Readonly marker and the CommonBill default for currency are preserved.

const decoded = Value.Decode(Bill, {
  id: 'INV-1',
  createdAt: '2026-05-04T00:00:00.000Z',
  currency: 'CNY',
  amount: 12.5
})
// decoded.createdAt is a Date
```

## Refs and Intersections

```typescript
const Common = Type.Object({ id: Type.Readonly(Type.String()) })

// Ref segment resolved through an Instantiate context
const Merged = Type.Instantiate(
  { Common },
  Type.Merge(Type.Ref('Common'), Type.Object({ amount: Type.Number() }))
)

// Context-first overload
const AlsoMerged = Type.Merge(
  { Common },
  Type.Ref('Common'),
  Type.Object({ amount: Type.Number() })
)

// Intersect segments are flattened
const FromIntersect = Type.Merge(
  Type.Intersect([Type.Object({ a: Type.String() }), Type.Object({ b: Type.Number() })]),
  Type.Object({ c: Type.Boolean() })
)
```
