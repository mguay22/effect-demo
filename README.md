# effect-demo

The same checkout API, written twice:

| | `src/before/` | `src/after/` |
|---|---|---|
| Style | async/await, try/catch | [Effect 4](https://effect.website) |
| Errors | `throw new Error("out_of_stock")` + string matching | `Schema.TaggedError`, visible in the type |
| Validation | hand-written `if`s | `Schema` |
| Retries | `while (true)` + `sleep` | `Schedule.exponential` + `Schedule.while` |
| Timeout | `Promise.race` + `setTimeout` (never cancelled) | `Effect.timeoutOrElse` (interrupts) |
| Race | `Promise.race` (losers keep running) | `Effect.raceAll` (losers interrupted) |
| Rollback | `catch` block (typed errors only) | `Effect.onError` (errors, defects, **and** interruption) |
| Dependencies | module globals | `Context.Service` + `Layer` |
| HTTP | `Bun.serve` | `HttpApi`: typed client + OpenAPI at `/docs` |
| Tests | ¯\\\_(ツ)\_/¯ | swap Layers, no mocks, no DB |

## Run it

```sh
bun install
cp .env.example .env    # local demo settings (DB url, ports, chaos knobs)
bun db:up                # Postgres 18 on :5460 (seeded by db/init.sql)

bun before               # plain TS   → http://localhost:3461
bun after                # Effect     → http://localhost:3460  (docs at /docs)

bun test                 # 6 tests, in-memory layers
bun typecheck
```

## Demo scenarios

```sh
bun demo before burst    # 10 concurrent orders against a flaky provider
bun demo after  burst
bun demo after  declined # typed 402, no retries
bun reset                # restore stock, clear orders
```

**The client-hangup demo** (the money shot). Start both servers with a slow provider:

```sh
PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0 bun before
PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0 bun after

bun demo before hangup   # client gives up → order STILL created, card STILL charged
bun reset
bun demo after  hangup   # client gives up → request interrupted, stock released, 499
```

## Layout

```
src/after/
  domain.ts                 schemas + tagged errors (with HTTP status)
  api.ts                    HttpApi contract (shared by server, client, OpenAPI)
  http.ts                   handlers: contract → services
  main.ts                   the only place that picks implementations
  services/
    Checkout.ts             the workflow: retry, timeout, concurrency, compensation
    PaymentGateway.ts       fake flaky provider (PAYMENT_FAILURE_RATE / PAYMENT_LATENCY_MS)
    Shipping.ts             raceAll across carriers
    Inventory.ts, Orders.ts Postgres layer + in-memory layer, same interface
src/before/                 the same thing, the way most of us write it
test/checkout.test.ts       Checkout + HTTP tests via Layers
```
