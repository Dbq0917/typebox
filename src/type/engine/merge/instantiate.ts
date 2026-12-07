/*--------------------------------------------------------------------------

TypeBox

The MIT License (MIT)

Copyright (c) 2017-2026 Haydn Paterson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

---------------------------------------------------------------------------*/

// deno-fmt-ignore-file
// deno-lint-ignore-file

import { Guard } from '../../../guard/index.ts'
import { Memory } from '../../../system/memory/index.ts'

import { type TSchema } from '../../types/schema.ts'
import { type TProperties } from '../../types/properties.ts'
import { type TObject, Object, IsObject } from '../../types/object.ts'
import { type TIntersect, IsIntersect } from '../../types/intersect.ts'
import { type TRef, IsRef } from '../../types/ref.ts'
import { type TTuple, IsTuple } from '../../types/tuple.ts'
import { type TReadonly, IsReadonly } from '../../types/_readonly.ts'
import { type TOptional, IsOptional } from '../../types/_optional.ts'
import { type TCodec, IsCodec } from '../../types/_codec.ts'
import { type TDeferred, Deferred } from '../../types/deferred.ts'

import { type TTupleElementsToProperties, TupleElementsToProperties } from '../tuple/to_object.ts'
import { type TState, type TInstantiateType, InstantiateType, type TCanInstantiate, CanInstantiate } from '../instantiate.ts'

// ------------------------------------------------------------------
// Merge Deferred
//
// A Merge against an unresolved Ref is deferred until an Instantiate
// context can resolve the referenced segment.
// ------------------------------------------------------------------
export type TMergeDeferred<Left extends TSchema, Right extends TSchema> = TDeferred<'Merge', [Left, Right]>
export function MergeDeferred<Left extends TSchema, Right extends TSchema>(left: Left, right: Right): TMergeDeferred<Left, Right> {
  return Deferred('Merge', [left, right], {}) as never
}

// ------------------------------------------------------------------
// Segment Properties
//
// Extracts the property map carried by an object-like segment. In
// addition to Object and Tuple (supported by Composite) Merge also
// flattens Intersect segments and resolves Refs through a context.
// ------------------------------------------------------------------
export type TMergeSegmentProperties<Type extends TSchema,
  Result extends TProperties = (
    Type extends TObject<infer Properties extends TProperties> ? Properties :
    Type extends TTuple<infer Types extends TSchema[]> ? TTupleElementsToProperties<Types> :
    Type extends TIntersect<infer Types extends TSchema[]> ? TMergeIntersectProperties<Types> :
    {}
  )
> = Result

export type TMergeIntersectProperties<Types extends TSchema[], Accumulator extends TProperties = {}> = (
  Types extends [infer Head extends TSchema, ...infer Tail extends TSchema[]]
    ? TMergeSegmentProperties<Head> extends infer HeadProperties extends TProperties
      ? TMergeIntersectProperties<Tail, TMergeProperties<Accumulator, HeadProperties>>
      : Accumulator
    : Accumulator
)

// ------------------------------------------------------------------
// Property Merge
//
// For a key present on both segments the Right property overrides the
// Left property's structural schema. The Left annotation layer is
// retained: modifier brands (Readonly / Optional), the Codec and
// annotation keywords such as Default are carried onto the overriding
// schema when the Right side does not provide its own. Modifier flags
// are combined with OR semantics so a Left marker is never dropped.
// ------------------------------------------------------------------
type TMergeReadonlyFlag<Type extends TSchema> = Type extends TReadonly<TSchema> ? true : false
type TMergeOptionalFlag<Type extends TSchema> = Type extends TOptional<TSchema> ? true : false

type TMergeIsReadonly<Left extends TSchema, Right extends TSchema> = TMergeReadonlyFlag<Left> extends true ? true : TMergeReadonlyFlag<Right> extends true ? true : false
type TMergeIsOptional<Left extends TSchema, Right extends TSchema> = TMergeOptionalFlag<Left> extends true ? true : TMergeOptionalFlag<Right> extends true ? true : false

type TMergeCodecProperty<Left extends TSchema, Right extends TSchema> = Right extends TCodec<infer _RightBase extends TSchema, infer RightDecoded> ? TCodec<Right, RightDecoded> : Left extends TCodec<infer _LeftBase extends TSchema, infer LeftDecoded> ? TCodec<Right, LeftDecoded> : Right

type TMergeWithModifiers<Property extends TSchema, Left extends TSchema, Right extends TSchema> = [TMergeIsReadonly<Left, Right>, TMergeIsOptional<Left, Right>] extends [true, true] ? TReadonly<TOptional<Property>> : [TMergeIsReadonly<Left, Right>, TMergeIsOptional<Left, Right>] extends [true, false] ? TReadonly<Property> : [TMergeIsReadonly<Left, Right>, TMergeIsOptional<Left, Right>] extends [false, true] ? TOptional<Property> : Property

export type TMergeConflictProperty<Left extends TSchema, Right extends TSchema> = (
  TMergeWithModifiers<TMergeCodecProperty<Left, Right>, Left, Right>
)

export type TMergeProperties<Left extends TProperties, Right extends TProperties,
  Keys extends PropertyKey = keyof (Left & Right),
  Result extends TProperties = {
    [Key in Keys]: Key extends keyof Left ? Key extends keyof Right ? TMergeConflictProperty<Left[Key] extends TSchema ? Left[Key] : never, Right[Key] extends TSchema ? Right[Key] : never> : Left[Key] : Key extends keyof Right ? Right[Key] : never
  }
> = Result

// ------------------------------------------------------------------
// Merge Action
// ------------------------------------------------------------------
export type TMergeAction<Left extends TSchema, Right extends TSchema,
  LeftProperties extends TProperties = TMergeSegmentProperties<Left>,
  RightProperties extends TProperties = TMergeSegmentProperties<Right>,
  Properties extends TProperties = TMergeProperties<LeftProperties, RightProperties>,
  Result extends TSchema = TCanInstantiate<[Left, Right]> extends true ? TObject<Properties> : TMergeDeferred<Left, Right>
> = Result

// ------------------------------------------------------------------
// Runtime: Segment Properties
// ------------------------------------------------------------------
const MergeAnnotationKeys = ['default', 'description', 'title', 'examples', 'deprecated', 'readOnly', 'writeOnly', '$comment'] as const

function ResolveSegmentProperties(type: TSchema, context: TProperties, visited: string[]): TProperties {
  if (IsObject(type)) return type.properties
  if (IsTuple(type)) return TupleElementsToProperties(type.items) as TProperties
  if (IsIntersect(type)) {
    return type.allOf.reduce<TProperties>((accumulator, member) => {
      return MergePropertyMaps(accumulator, ResolveSegmentProperties(member, context, visited))
    }, {})
  }
  if (IsRef(type)) {
    if (visited.includes(type.$ref) || !Guard.HasPropertyKey(context, type.$ref)) return {}
    return ResolveSegmentProperties(context[type.$ref] as TSchema, context, [...visited, type.$ref])
  }
  return {}
}

// ------------------------------------------------------------------
// Runtime: Property Merge
// ------------------------------------------------------------------
function MergePropertySchema(left: TSchema, right: TSchema): TSchema {
  const isReadonly = IsReadonly(left) || IsReadonly(right)
  const isOptional = IsOptional(left) || IsOptional(right)
  const codec = IsCodec(right) ? right['~codec'] : IsCodec(left) ? left['~codec'] : undefined

  const hidden: Record<PropertyKey, unknown> = {}
  if (isReadonly) hidden['~readonly'] = true
  if (isOptional) hidden['~optional'] = true
  if (codec !== undefined) hidden['~codec'] = codec

  const enumerable: Record<PropertyKey, unknown> = {}
  for (const key of MergeAnnotationKeys) {
    if (Guard.HasPropertyKey(right, key)) continue
    if (Guard.HasPropertyKey(left, key)) enumerable[key] = (left as Record<PropertyKey, unknown>)[key]
  }

  return Memory.Update(right, hidden, enumerable) as TSchema
}

function MergePropertyMaps(left: TProperties, right: TProperties): TProperties {
  const keys = new Set([...Guard.Keys(left), ...Guard.Keys(right)])
  return [...keys].reduce<TProperties>((properties, key) => {
    const hasLeft = Object.prototype.hasOwnProperty.call(left, key)
    const hasRight = Object.prototype.hasOwnProperty.call(right, key)
    const property = (
      hasLeft && hasRight
        ? MergePropertySchema(left[key] as TSchema, right[key] as TSchema)
        : hasLeft
          ? left[key]
          : right[key]
    )
    return { ...properties, [key]: property }
  }, {})
}

/** Merges two object-like segments into a single flat Object schema. */
export function MergeProperties(left: TSchema, right: TSchema, context: TProperties = {}): TObject<TProperties> {
  const leftProperties = ResolveSegmentProperties(left, context, [])
  const rightProperties = ResolveSegmentProperties(right, context, [])
  return Object(MergePropertyMaps(leftProperties, rightProperties))
}

// ------------------------------------------------------------------
// Action
// ------------------------------------------------------------------
export function MergeAction<Left extends TSchema, Right extends TSchema>(left: Left, right: Right, context: TProperties = {}): TMergeAction<Left, Right> {
  const result = (
    Guard.Keys(context).length > 0
      ? MergeProperties(left, right, context)
      : CanInstantiate([left, right])
        ? MergeProperties(left, right)
        : MergeDeferred(left, right)
  )
  return result as never
}

// ------------------------------------------------------------------
// Instantiate
// ------------------------------------------------------------------
export type TMergeInstantiate<Context extends TProperties, State extends TState, Left extends TSchema, Right extends TSchema,
  InstantiatedLeft extends TSchema = TInstantiateType<Context, State, Left>,
  InstantiatedRight extends TSchema = TInstantiateType<Context, State, Right>,
> = TMergeAction<InstantiatedLeft, InstantiatedRight>

export function MergeInstantiate<Context extends TProperties, State extends TState>(context: Context, state: State, left: TSchema, right: TSchema): TMergeInstantiate<Context, State, TSchema, TSchema> {
  const instantiatedLeft = InstantiateType(context, state, left)
  const instantiatedRight = InstantiateType(context, state, right)
  return MergeAction(instantiatedLeft, instantiatedRight) as never
}
