import { Assert } from 'test'
import { Guard } from 'typebox/guard'
import * as Type from 'typebox'
import * as Value from 'typebox/value'

const Test = Assert.Context('Type.Merge')

function CommonBill() {
  return Type.Object({
    id: Type.Readonly(Type.String({ description: 'Readonly document identifier' })),
    createdAt: Type.Readonly(
      Type.Codec(Type.String({ default: () => '2026-01-01T00:00:00.000Z' }))
        .Decode((value: string) => new Date(value))
        .Encode((value: Date) => value.toISOString())
    ),
    currency: Type.String({ default: 'CNY' })
  })
}

function TenantBill() {
  return Type.Object({
    createdAt: Type.String({ minLength: 1 }),
    amount: Type.Number({ minimum: 0 })
  })
}

// ------------------------------------------------------------------
// Structure
// ------------------------------------------------------------------
Test('Should Merge unique properties into a flat Object', () => {
  const Left = Type.Object({ x: Type.Number() })
  const Right = Type.Object({ y: Type.String() })
  const Result: Type.TObject<{ x: Type.TNumber; y: Type.TString }> = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsObject(Result))
  Assert.IsTrue(Type.IsNumber(Result.properties.x))
  Assert.IsTrue(Type.IsString(Result.properties.y))
  Assert.IsEqual(Object.keys(Result.properties).sort(), ['x', 'y'])
})

Test('Should Merge Right override same-named property core', () => {
  const Left = Type.Object({ x: Type.Number() })
  const Right = Type.Object({ x: Type.String() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsString(Result.properties.x))
  Assert.IsFalse(Type.IsNumber(Result.properties.x))
})

Test('Should Merge retain Left Readonly and Optional markers on overridden key', () => {
  const Left = Type.Object({ x: Type.Readonly(Type.Optional(Type.Number())) })
  const Right = Type.Object({ x: Type.String(), y: Type.Number() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsReadonly(Result.properties.x))
  Assert.IsTrue(Type.IsOptional(Result.properties.x))
  Assert.IsTrue(Type.IsString(Result.properties.x))
  Assert.IsEqual(Result.required, ['y'])
})

Test('Should Merge combine Right modifiers with Left markers', () => {
  const Left = Type.Object({ x: Type.Number() })
  const Right = Type.Object({ x: Type.Readonly(Type.Optional(Type.String())) })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsReadonly(Result.properties.x))
  Assert.IsTrue(Type.IsOptional(Result.properties.x))
  Assert.IsTrue(Type.IsString(Result.properties.x))
  Assert.IsFalse(Guard.HasPropertyKey(Result, 'required'))
})

Test('Should Merge preserve Left Default when Right omits it and prefer Right Default', () => {
  const Left = Type.Object({ x: Type.String({ default: 'left' }) })
  const Right = Type.Object({ x: Type.String() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Guard.HasPropertyKey(Result.properties.x, 'default'))
  const leftDefault = Guard.HasPropertyKey(Result.properties.x, 'default') ? Result.properties.x.default : undefined
  Assert.IsEqual(leftDefault, 'left')

  const WithRightDefault = Type.Merge(Left, Type.Object({ x: Type.String({ default: 'right' }) }))
  const rightDefault = Guard.HasPropertyKey(WithRightDefault.properties.x, 'default') ? WithRightDefault.properties.x.default : undefined
  Assert.IsEqual(rightDefault, 'right')

  const factory = () => 'factory-default'
  const WithFunctionDefault = Type.Merge(
    Type.Object({ x: Type.String({ default: factory }) }),
    Type.Object({ x: Type.String() })
  )
  const functionDefault = Guard.HasPropertyKey(WithFunctionDefault.properties.x, 'default') ? WithFunctionDefault.properties.x.default : undefined
  Assert.IsEqual(functionDefault, factory)
})

Test('Should Merge retain Left Codec on overridden property', () => {
  const Left = Type.Object({
    createdAt: Type.Readonly(Type.Decode(Type.String(), (value: string) => new Date(value)))
  })
  const Right = Type.Object({ createdAt: Type.String({ minLength: 1 }), amount: Type.Number() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsCodec(Result.properties.createdAt))
  Assert.IsTrue(Type.IsReadonly(Result.properties.createdAt))
  Assert.IsTrue(Type.IsString(Result.properties.createdAt))

  const serialized = JSON.parse(JSON.stringify(Result)) as {
    type: string
    allOf?: unknown
    properties: Record<string, { type?: string; minLength?: number }>
  }
  Assert.IsEqual(serialized.type, 'object')
  Assert.IsUndefined(serialized.allOf)
  Assert.IsEqual(serialized.properties.createdAt.type, 'string')
  Assert.IsEqual(serialized.properties.createdAt.minLength, 1)

  const decoded = Value.Decode(Result, { createdAt: '2026-05-04T00:00:00.000Z', amount: 1 })
  Assert.IsTrue(decoded.createdAt instanceof Date)
  Assert.IsEqual(decoded.createdAt.toISOString(), '2026-05-04T00:00:00.000Z')
})

Test('Should Merge prefer Right Codec when both sides attach one', () => {
  const Left = Type.Object({ x: Type.Decode(Type.String(), (value: string) => value.length) })
  const Right = Type.Object({ x: Type.Decode(Type.String(), (value: string) => value.toUpperCase()) })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsCodec(Result.properties.x))
  const decoded = Value.Decode(Result, { x: 'hello' }) as { x: string }
  Assert.IsEqual(decoded.x, 'HELLO')
})

// ------------------------------------------------------------------
// Tenant Bill scenario
// ------------------------------------------------------------------
Test('Should Merge tenant bill segments covering validation defaults and decode', () => {
  const Bill = Type.Merge(CommonBill(), TenantBill())

  const serialized = JSON.parse(JSON.stringify(Bill)) as {
    type: string
    allOf?: unknown
    required: string[]
    properties: Record<string, { type: string; minLength?: number; default?: unknown }>
  }
  Assert.IsEqual(serialized.type, 'object')
  Assert.IsUndefined(serialized.allOf)
  Assert.IsEqual(Object.keys(serialized.properties).sort(), ['amount', 'createdAt', 'currency', 'id'])
  Assert.IsEqual(serialized.required.sort(), ['amount', 'createdAt', 'currency', 'id'])
  Assert.IsEqual(serialized.properties.createdAt.type, 'string')
  Assert.IsEqual(serialized.properties.createdAt.minLength, 1)
  Assert.IsEqual(serialized.properties.currency.default, 'CNY')

  const defaulted = Value.Default(Bill, { id: 'INV-1', amount: 12.5 }) as {
    id: string
    amount: number
    createdAt: string
    currency: string
  }
  Assert.IsEqual(defaulted.currency, 'CNY')
  Assert.IsEqual(defaulted.createdAt, '2026-01-01T00:00:00.000Z')

  const wire = { id: 'INV-1', createdAt: '2026-05-04T00:00:00.000Z', currency: 'CNY', amount: 12.5 }
  Assert.IsTrue(Value.Check(Bill, wire))
  Assert.IsFalse(Value.Check(Bill, { ...wire, amount: -1 }))
  Assert.IsFalse(Value.Check(Bill, { ...wire, createdAt: '' }))
  Assert.IsFalse(Value.Check(Bill, { ...wire, id: 42 }))

  const decoded = Value.Decode(Bill, { id: 'INV-2', amount: 5 })
  Assert.IsTrue(decoded.createdAt instanceof Date)
  Assert.IsEqual((decoded.createdAt as Date).toISOString(), '2026-01-01T00:00:00.000Z')
  Assert.IsEqual(decoded.currency, 'CNY')
  Assert.IsEqual(decoded.amount, 5)
  Assert.IsEqual(decoded.id, 'INV-2')

  const encoded = Value.Encode(Bill, decoded)
  Assert.IsEqual(encoded.createdAt, '2026-01-01T00:00:00.000Z')
  Assert.IsTrue(Value.Check(Bill, encoded))
})

// ------------------------------------------------------------------
// Segment forms: Intersect, Tuple, Ref
// ------------------------------------------------------------------
Test('Should Merge flatten Intersect segments', () => {
  const Left = Type.Intersect([Type.Object({ a: Type.String() }), Type.Object({ b: Type.Number() })])
  const Right = Type.Object({ c: Type.Boolean() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsObject(Result))
  Assert.IsTrue(Type.IsString(Result.properties.a))
  Assert.IsTrue(Type.IsNumber(Result.properties.b))
  Assert.IsTrue(Type.IsBoolean(Result.properties.c))
})

Test('Should Merge accept Intersect on the Right segment', () => {
  const Left = Type.Object({ a: Type.String() })
  const Right = Type.Intersect([Type.Object({ b: Type.Number() }), Type.Object({ c: Type.Boolean() })])
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsString(Result.properties.a))
  Assert.IsTrue(Type.IsNumber(Result.properties.b))
  Assert.IsTrue(Type.IsBoolean(Result.properties.c))
})

Test('Should Merge flatten Tuple segments', () => {
  const Left = Type.Tuple([Type.String(), Type.Number()])
  const Right = Type.Object({ extra: Type.Boolean() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsString(Result.properties[0]))
  Assert.IsTrue(Type.IsNumber(Result.properties[1]))
  Assert.IsTrue(Type.IsBoolean(Result.properties.extra))
})

Test('Should Merge defer Ref segments until Instantiate resolves the context', () => {
  const Common = Type.Object({ id: Type.Readonly(Type.String()) })
  const Tenant = Type.Object({ amount: Type.Number() })
  const Deferred = Type.Merge(Type.Ref('Common'), Tenant)
  Assert.IsTrue(Type.IsDeferred(Deferred))
  const Result = Type.Instantiate({ Common }, Deferred)
  Assert.IsTrue(Type.IsObject(Result))
  Assert.IsTrue(Type.IsReadonly(Result.properties.id))
  Assert.IsTrue(Type.IsNumber(Result.properties.amount))
})

Test('Should Merge resolve Ref segments through a context-first argument', () => {
  const Common = Type.Object({ id: Type.Readonly(Type.String()) })
  const Result = Type.Merge({ Common }, Type.Ref('Common'), Type.Object({ amount: Type.Number() }))
  Assert.IsTrue(Type.IsObject(Result))
  Assert.IsTrue(Type.IsReadonly(Result.properties.id))
  Assert.IsTrue(Type.IsNumber(Result.properties.amount))
})

// ------------------------------------------------------------------
// Immutability
// ------------------------------------------------------------------
Test('Should Merge not mutate input segments', () => {
  const Left = Type.Object({ x: Type.String({ default: 'left' }) })
  const Right = Type.Object({ x: Type.Number() })
  const Result = Type.Merge(Left, Right)
  Assert.IsTrue(Type.IsNumber(Result.properties.x))
  Assert.IsTrue(Type.IsString(Left.properties.x))
  Assert.IsTrue(Guard.HasPropertyKey(Left.properties.x, 'default'))
  Assert.IsFalse(Type.IsCodec(Right.properties.x))
})
