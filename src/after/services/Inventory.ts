// Product catalogue + stock reservation.
//
// Two implementations of the same interface:
//   - `layer`        talks to Postgres through SqlClient
//   - `layerMemory`  is a Map, used by the tests (no mocks, no DB)
import { Context, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { OutOfStock, Product, ProductId, ProductNotFound } from "../domain.ts"

export class Inventory extends Context.Service<Inventory, {
  readonly list: Effect.Effect<ReadonlyArray<Product>>
  find(id: ProductId): Effect.Effect<Product, ProductNotFound>
  reserve(id: ProductId, quantity: number): Effect.Effect<void, OutOfStock>
  release(id: ProductId, quantity: number): Effect.Effect<void>
}>()("effect-demo/Inventory") {
  static readonly layer = Layer.effect(
    Inventory,
    Effect.gen(function*() {
      const sql = yield* SqlClient.SqlClient

      // SqlSchema decodes every row through the Product schema, so bad data
      // from the database fails loudly instead of leaking into the app.
      const listAll = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Product,
        execute: () => sql`SELECT * FROM products ORDER BY id`,
      })
      const findById = SqlSchema.findOneOption({
        Request: ProductId,
        Result: Product,
        execute: (id) => sql`SELECT * FROM products WHERE id = ${id}`,
      })

      // Database failures are not something callers can recover from, so we
      // turn them into defects (Effect.orDie). That keeps the error channel
      // focused on *domain* errors.
      const list = listAll().pipe(Effect.orDie, Effect.withSpan("Inventory.list"))

      const find = Effect.fn("Inventory.find")(function*(id: ProductId) {
        const product = yield* findById(id).pipe(Effect.orDie)
        return yield* Option.match(product, {
          onNone: () => Effect.fail(new ProductNotFound({ productId: id })),
          onSome: Effect.succeed,
        })
      })

      const reserve = Effect.fn("Inventory.reserve")(function*(id: ProductId, quantity: number) {
        const rows = yield* sql`
          UPDATE products SET stock = stock - ${quantity}
          WHERE id = ${id} AND stock >= ${quantity}
          RETURNING id`.pipe(Effect.orDie)
        if (rows.length === 0) {
          return yield* new OutOfStock({ productId: id, requested: quantity })
        }
      })

      const release = Effect.fn("Inventory.release")(function*(id: ProductId, quantity: number) {
        yield* sql`UPDATE products SET stock = stock + ${quantity} WHERE id = ${id}`.pipe(Effect.orDie)
        yield* Effect.logInfo(`released ${quantity}x ${id}`)
      })

      return Inventory.of({ list, find, reserve, release })
    }),
  )

  // Same contract, backed by a Map.
  static readonly layerMemory = (seed: ReadonlyArray<Product>) =>
    Layer.sync(Inventory, () => {
      const products = new Map(seed.map((p) => [p.id, p]))

      const find = (id: ProductId) =>
        Effect.fromNullishOr(products.get(id)).pipe(
          Effect.mapError(() => new ProductNotFound({ productId: id })),
        )

      return Inventory.of({
        list: Effect.sync(() => [...products.values()]),
        find,
        reserve: Effect.fn(function*(id, quantity) {
          const product = yield* find(id).pipe(Effect.orDie)
          if (product.stock < quantity) {
            return yield* new OutOfStock({ productId: id, requested: quantity })
          }
          products.set(id, new Product({ ...product, stock: product.stock - quantity }))
        }),
        release: Effect.fn(function*(id, quantity) {
          const product = yield* find(id).pipe(Effect.orDie)
          products.set(id, new Product({ ...product, stock: product.stock + quantity }))
        }),
      })
    })
}
