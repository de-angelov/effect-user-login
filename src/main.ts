import { createServer } from "node:http";
import { Layer, pipe } from "effect";
import { HttpRouter } from "effect/http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";

import { AuthDefault } from "./auth.js";
import { ServerConfig } from "./config.js";
import { routes } from "./http.js";

const serverLayer = pipe(HttpRouter.serve(routes), Layer.provide(AuthDefault));

const appLayer = Layer.provide(
  serverLayer,
  NodeHttpServer.layerConfig(createServer, ServerConfig)
);

pipe(Layer.launch(appLayer), NodeRuntime.runMain);
