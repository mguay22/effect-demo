// The "before" version: an ordinary async/await API.
// Nothing here is wrong exactly, it's just what most of us write every day.
// Watch for: `any` errors, string-matched failures, hand-rolled retries,
// timeouts that never get cleared, and globals that make testing painful.

import postgres from "postgres"
import * as payments from "./payments.ts"
import { fastestQuote } from "./shipping.ts"

// Global singleton: every function reaches out to this directly.
const sql = postgres(process.env.DATABASE_URL!)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Hand-rolled retry. Which errors are retryable? Hope you remember the strings.
async function chargeWithRetry(amountCents: number, cardToken: string) {
  let attempt = 0
  while (true) {
    try {
      return await payments.charge(amountCents, cardToken)
    } catch (err: any) {
      attempt++
      if (err.message !== "provider_unavailable" || attempt >= 4) throw err
      const delay = 100 * 2 ** attempt
      console.log(`[checkout] payment failed (${err.message}), retry #${attempt} in ${delay}ms`)
      await sleep(delay)
    }
  }
}

// Hand-rolled timeout. The timer is never cleared and the work is never cancelled.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ])
}

async function createOrder(body: any) {
  // Manual validation, and still loosely typed afterwards.
  if (typeof body?.productId !== "string") throw new Error("invalid_body")
  if (!Number.isInteger(body?.quantity) || body.quantity < 1) throw new Error("invalid_body")
  if (typeof body?.cardToken !== "string") throw new Error("invalid_body")

  const [product] = await sql`SELECT * FROM products WHERE id = ${body.productId}`
  if (!product) throw new Error("product_not_found")

  // Reserve stock first, so two buyers can't grab the last unit.
  const reserved = await sql`
    UPDATE products SET stock = stock - ${body.quantity}
    WHERE id = ${body.productId} AND stock >= ${body.quantity}
    RETURNING id`
  if (reserved.length === 0) throw new Error("out_of_stock")

  let charge: { chargeId: string }
  let shipping: { carrier: string; priceCents: number }
  try {
    const total = product.price_cents * body.quantity
    ;[charge, shipping] = await Promise.all([
      withTimeout(chargeWithRetry(total, body.cardToken), 3000),
      fastestQuote(),
    ])
  } catch (err) {
    // Compensate. Did you remember every code path that needs this?
    await sql`UPDATE products SET stock = stock + ${body.quantity} WHERE id = ${body.productId}`
    throw err
  }

  const id = crypto.randomUUID()
  const [order] = await sql`
    INSERT INTO orders (id, product_id, quantity, total_cents, charge_id, carrier)
    VALUES (${id}, ${body.productId}, ${body.quantity}, ${product.price_cents * body.quantity},
            ${charge.chargeId}, ${shipping.carrier})
    RETURNING *`
  return order
}

// Error -> HTTP status mapping by string matching. Typos compile just fine.
function toResponse(err: any) {
  const status =
    {
      invalid_body: 400,
      card_declined: 402,
      product_not_found: 404,
      order_not_found: 404,
      out_of_stock: 409,
      provider_unavailable: 503,
      timeout: 504,
    }[err?.message as string] ?? 500
  if (status === 500) console.error(err)
  return Response.json({ error: err?.message ?? "unknown" }, { status })
}

const server = Bun.serve({
  port: Number(process.env.PORT_BEFORE ?? 3461),
  routes: {
    "/products": {
      GET: async () => Response.json(await sql`SELECT * FROM products ORDER BY id`),
    },
    "/orders": {
      POST: async (req) => {
        try {
          return Response.json(await createOrder(await req.json()), { status: 201 })
        } catch (err) {
          return toResponse(err)
        }
      },
    },
    "/orders/:id": {
      GET: async (req) => {
        try {
          const [order] = await sql`SELECT * FROM orders WHERE id = ${req.params.id}`
          if (!order) throw new Error("order_not_found")
          return Response.json(order)
        } catch (err) {
          return toResponse(err)
        }
      },
    },
  },
})

console.log(`[before] listening on http://localhost:${server.port}`)
