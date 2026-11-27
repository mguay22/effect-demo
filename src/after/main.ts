// Entrypoint: this is the only place that decides *which* implementations run.
// Everything else just declares what it needs.
import { BunHttpServer, BunRuntime } from "@effect/platform-bun"
import { PgClient } from "@effect/sql-pg"
import { Config, Layer, String } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiScalar } from "effect/http-api"
import { Api } from "./api.ts"
import { ApiRoutes } from "./http.ts"
import { Checkout } from "./services/Checkout.ts"
import { Inventory } from "./services/Inventory.ts"
import { Orders } from "./services/Orders.ts"

// Postgres, with snake_case columns mapped to camelCase fields.
const SqlLive = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL"),
  transformResultNames: Config.succeed(String.snakeToCamel),
  transformQueryNames: Config.succeed(String.camelToSnake),
})

// Repositories on Postgres, then Checkout on top of them.
const Repos = Layer.mergeAll(Inventory.layer, Orders.layer).pipe(Layer.provide(SqlLive))
const Services = Checkout.layer.pipe(Layer.provideMerge(Repos))

const Routes = Layer.mergeAll(ApiRoutes, HttpApiScalar.layer(Api, { path: "/docs" })).pipe(
  Layer.provide(Services),
)

const ServerLive = HttpRouter.serve(Routes).pipe(
  Layer.provide(BunHttpServer.layerConfig({ port: Config.Port("PORT_AFTER").pipe(Config.withDefault(3460)) })),
)

// Layer.launch keeps the server running; runMain handles SIGINT and shuts
// every layer down in reverse order (server first, then the DB pool).
BunRuntime.runMain(Layer.launch(ServerLive))
