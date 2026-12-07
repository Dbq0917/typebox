import { type Static, type StaticDecode, Type } from 'typebox'
import { Assert } from 'test'

// ------------------------------------------------------------------
// Tenant bill: Right overrides same-named property, Left annotation
// layer (Readonly + Codec + Default) is retained and the Decode
// inference agrees with the runtime decoded value.
// ------------------------------------------------------------------
{
  const CommonBill = Type.Object({
    id: Type.Readonly(Type.String()),
    createdAt: Type.Readonly(
      Type.Codec(Type.String({ default: '2026-01-01T00:00:00.000Z' }))
        .Decode((value: string) => new Date(value))
        .Encode((value: Date) => value.toISOString())
    ),
    currency: Type.String({ default: 'CNY' })
  })
  const TenantBill = Type.Object({
    createdAt: Type.String({ minLength: 1 }),
    amount: Type.Number({ minimum: 0 })
  })
  const Bill = Type.Merge(CommonBill, TenantBill)
  type BillStatic = Static<typeof Bill>
  type BillDecoded = StaticDecode<typeof Bill>

  Assert.IsExtendsMutual<BillStatic, {
    readonly id: string
    readonly createdAt: string
    currency: string
    amount: number
  }>(true)
  Assert.IsExtendsMutual<BillDecoded, {
    readonly id: string
    readonly createdAt: Date
    currency: string
    amount: number
  }>(true)
  Assert.IsExtendsMutual<BillDecoded, { amount: string }>(false)
}

// ------------------------------------------------------------------
// Left Optional marker survives a Right required override.
// ------------------------------------------------------------------
{
  const Left = Type.Object({ note: Type.Optional(Type.String()) })
  const Right = Type.Object({ note: Type.String(), amount: Type.Number() })
  const Merged = Type.Merge(Left, Right)
  type MergedDecoded = StaticDecode<typeof Merged>
  Assert.IsExtendsMutual<MergedDecoded, { note?: string; amount: number }>(true)
}

// ------------------------------------------------------------------
// Right Readonly+Optional modifiers combine with the override core.
// ------------------------------------------------------------------
{
  const Left = Type.Object({ x: Type.Number() })
  const Right = Type.Object({ x: Type.Readonly(Type.Optional(Type.String())) })
  const Merged = Type.Merge(Left, Right)
  type MergedStatic = Static<typeof Merged>
  Assert.IsExtendsMutual<MergedStatic, { readonly x?: string }>(true)
}

// ------------------------------------------------------------------
// Intersect segments flatten into one inferred Object type.
// ------------------------------------------------------------------
{
  const Left = Type.Intersect([Type.Object({ a: Type.String() }), Type.Object({ b: Type.Number() })])
  const Right = Type.Object({ c: Type.Boolean() })
  const Merged = Type.Merge(Left, Right)
  type MergedStatic = Static<typeof Merged>
  Assert.IsExtendsMutual<MergedStatic, { a: string; b: number; c: boolean }>(true)
}

// ------------------------------------------------------------------
// Ref segment resolved through Instantiate context.
// ------------------------------------------------------------------
{
  const Common = Type.Object({ id: Type.Readonly(Type.String()) })
  const Merged = Type.Instantiate(
    { Common },
    Type.Merge(Type.Ref('Common'), Type.Object({ amount: Type.Number() }))
  )
  type MergedStatic = Static<typeof Merged>
  Assert.IsExtendsMutual<MergedStatic, { readonly id: string; amount: number }>(true)
}

// ------------------------------------------------------------------
// Context-first Merge overload resolves Ref segments directly.
// ------------------------------------------------------------------
{
  const Common = Type.Object({ id: Type.String() })
  const Merged = Type.Merge({ Common }, Type.Ref('Common'), Type.Object({ amount: Type.Number() }))
  type MergedStatic = Static<typeof Merged>
  Assert.IsExtendsMutual<MergedStatic, { id: string; amount: number }>(true)
}
