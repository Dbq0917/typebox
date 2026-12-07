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

import { type TSchema } from '../types/schema.ts'
import { type TProperties } from '../types/properties.ts'
import { type TInstantiate } from '../engine/instantiate.ts'
import { type TMergeAction, MergeAction } from '../engine/merge/instantiate.ts'

// ------------------------------------------------------------------
// Type
// ------------------------------------------------------------------
/** Merges two object-like segments into one flat Object type. The Right segment overrides same-named properties; Left annotations, modifiers and codecs are retained. */
export type TMerge<Left extends TSchema, Right extends TSchema> = TMergeAction<Left, Right>

// ------------------------------------------------------------------
// Factory
// ------------------------------------------------------------------
/**
 * Merges two object-like schemas into a single flat Object schema.
 *
 * Properties unique to either segment are kept. For a shared key the
 * Right property overrides the Left property's structural schema while
 * the Left's Default, Readonly, Optional and Codec layers are preserved
 * when the Right does not replace them. Object, Tuple, Intersect and
 * (when resolved through a context) Ref segments are supported.
 */
export function Merge<Left extends TSchema, Right extends TSchema>(left: Left, right: Right): TMerge<Left, Right>
/** Merges two segments, resolving Ref segments against the given context before merging. */
export function Merge<Context extends TProperties, Left extends TSchema, Right extends TSchema>(context: Context, left: Left, right: Right): TMerge<TInstantiate<Context, Left>, TInstantiate<Context, Right>>
export function Merge(...args: unknown[]): unknown {
  if (args.length === 3) {
    const [context, left, right] = args as [TProperties, TSchema, TSchema]
    return MergeAction(left, right, context)
  }
  const [left, right] = args as [TSchema, TSchema]
  return MergeAction(left, right)
}
