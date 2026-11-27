// Order persistence: a Postgres layer and an in-memory layer, same contract.
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { Order, OrderId, OrderNotFound } from "../domain.ts"

export type NewOrder = Omit<Order, "createdAt">

// The driver hands back timestamps as JS Dates while the JSON API uses ISO
// strings. Same fields, different encoding at each boundary, so we derive a
// row schema from the API one instead of retyping it.
const OrderRow = Order.mapFields((fields) => ({ ...fields, createdAt: Schema.DateTimeUtcFromDate }))
const toOrder = (row: typeof OrderRow.Type) => new Order(row)

export class Orders extends Context.Service<Orders, {
  create(order: NewOrder): Effect.Effect<Order>
  find(id: OrderId): Effect.Effect<Order, OrderNotFound>
}>()("effect-demo/Orders") {
  static readonly layer = Layer.effect(
    Orders,
    Effect.gen(function*() {
      const sql = yield* SqlClient.SqlClient

      const insert = SqlSchema.findOne({
        Request: Order.mapFields(({ createdAt: _, ...fields }) => fields),
        Result: OrderRow,
        execute: (order) => sql`INSERT INTO orders ${sql.insert(order)} RETURNING *`,
      })
      const findById = SqlSchema.findOneOption({
        Request: OrderId,
        Result: OrderRow,
        execute: (id) => sql`SELECT * FROM orders WHERE id = ${id}`,
      })

      const create = Effect.fn("Orders.create")(function*(order: NewOrder) {
        return toOrder(yield* insert(order).pipe(Effect.orDie))
      })

      const find = Effect.fn("Orders.find")(function*(id: OrderId) {
        const row = yield* findById(id).pipe(Effect.orDie)
        return yield* Option.match(Option.map(row, toOrder), {
          onNone: () => Effect.fail(new OrderNotFound({ orderId: id })),
          onSome: Effect.succeed,
        })
      })

      return Orders.of({ create, find })
    }),
  )

  static readonly layerMemory = Layer.sync(Orders, () => {
    const orders = new Map<OrderId, Order>()
    return Orders.of({
      create: Effect.fn(function*(input) {
        const order = new Order({ ...input, createdAt: yield* DateTime.now })
        orders.set(order.id, order)
        return order
      }),
      find: (id) =>
        Effect.fromNullishOr(orders.get(id)).pipe(
          Effect.mapError(() => new OrderNotFound({ orderId: id })),
        ),
    })
  })
}
