// On-camera driver: run the same scenario against either server.
//
//   bun demo before burst      # 10 concurrent orders, tally the statuses
//   bun demo after  burst
//   bun demo before hangup     # client gives up after 500ms, then inspect the DB
//   bun demo after  hangup
//   bun demo after  declined   # typed error, no retries
//   bun demo after  reset      # restore stock + clear orders
//
// For `hangup`, start the server with a slow provider so the request is still
// in flight when the client leaves:
//   PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0 bun after

import postgres from "postgres"

const [target = "after", scenario = "burst"] = process.argv.slice(2)
const port = target === "before" ? 3461 : 3460
const base = `http://localhost:${port}`
const sql = postgres(process.env.DATABASE_URL!)

const order = (body: object, signal?: AbortSignal) =>
  fetch(`${base}/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  })

const snapshot = async (label: string) => {
  const [{ stock }] = await sql<[{ stock: number }]>`SELECT stock FROM products WHERE id = 'keyboard'`
  const [{ count }] = await sql<[{ count: number }]>`SELECT count(*)::int AS count FROM orders`
  console.log(`${label}: keyboard stock=${stock}, orders=${count}`)
}

switch (scenario) {
  case "burst": {
    await snapshot("start")
    const results = await Promise.all(
      Array.from({ length: 10 }, () => order({ productId: "keyboard", quantity: 1, cardToken: "tok_visa" })),
    )
    const tally: Record<number, number> = {}
    for (const r of results) tally[r.status] = (tally[r.status] ?? 0) + 1
    console.log(`${target}: statuses`, tally)
    await snapshot("end  ")
    break
  }
  case "hangup": {
    await snapshot("start")
    try {
      await order({ productId: "keyboard", quantity: 3, cardToken: "tok_visa" }, AbortSignal.timeout(500))
    } catch {
      console.log("client gave up after 500ms (the customer sees an error page)")
    }
    // Give the server time to finish whatever it's still doing.
    await Bun.sleep(3000)
    await snapshot("end  ")
    break
  }
  case "declined": {
    const r = await order({ productId: "keyboard", quantity: 1, cardToken: "tok_declined" })
    console.log(r.status, await r.json())
    break
  }
  case "reset": {
    await sql`DELETE FROM orders`
    await sql`UPDATE products SET stock = CASE id WHEN 'keyboard' THEN 25 WHEN 'mouse' THEN 50 ELSE 2 END`
    await snapshot("reset")
    break
  }
  default:
    console.error(`unknown scenario: ${scenario}`)
}

await sql.end()
