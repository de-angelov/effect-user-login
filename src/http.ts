import { Effect, Layer, Option, Schema, String as EffectString } from "effect";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse
} from "effect/http";

import { Auth } from "./auth.js";
import {
  LoginCredentials,
  RegisterCredentials,
  SessionToken
} from "./domain.js";
import { type AppError, ValidationError } from "./errors.js";
import { errorPage, homePage, loginPage, secretPage } from "./pages.js";

const htmlResponse = (body: string): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.text(body, { contentType: "text/html; charset=utf-8" });

const statusResponse = (
  body: string,
  status: number
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.setStatus(htmlResponse(body), status);

const FormFields = Schema.Struct({
  username: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  password: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed("")))
});

const formFields = HttpServerRequest.schemaBodyUrlParams(FormFields);

const toValidationError = (cause: unknown): ValidationError => {
  if (Schema.isSchemaError(cause)) {
    return new ValidationError({ message: cause.message });
  }

  return new ValidationError({ message: "Invalid form submission." });
};

const readRegisterForm = Effect.gen(function* () {
  const fields = yield* formFields.pipe(Effect.mapError(toValidationError));

  return yield* Schema.decodeUnknownEffect(RegisterCredentials)({
    username: EffectString.trim(fields.username),
    password: fields.password
  }).pipe(Effect.mapError(toValidationError));
});

const readLoginForm = Effect.gen(function* () {
  const fields = yield* formFields.pipe(Effect.mapError(toValidationError));

  return yield* Schema.decodeUnknownEffect(LoginCredentials)({
    username: EffectString.trim(fields.username),
    password: fields.password
  }).pipe(Effect.mapError(toValidationError));
});

const sessionToken = (
  request: HttpServerRequest.HttpServerRequest
): Option.Option<SessionToken> =>
  Schema.decodeUnknownOption(SessionToken)(request.cookies.session);

const withSession = (
  location: string,
  token: SessionToken
): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
  HttpServerResponse.setCookie(
    HttpServerResponse.redirect(location, { status: 303 as const }),
    "session",
    token,
    {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      maxAge: "7 days" as const
    }
  ).pipe(Effect.orDie);

const expireSession = (): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
  HttpServerResponse.expireCookie(
    HttpServerResponse.redirect("/login", { status: 303 as const }),
    "session",
    { path: "/" }
  ).pipe(Effect.orDie);

const handleAppError = <R>(
  effect: Effect.Effect<HttpServerResponse.HttpServerResponse, AppError, R>
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, R> =>
  Effect.catchTags(effect, {
    ValidationError: (error) =>
      Effect.sync(() => statusResponse(loginPage(error.message), 400)),
    UsernameTaken: () =>
      Effect.sync(() =>
        statusResponse(loginPage("That username is already taken."), 409)
      ),
    InvalidCredentials: () =>
      Effect.sync(() =>
        statusResponse(loginPage("Invalid username or password."), 401)
      ),
    DatabaseError: () =>
      Effect.sync(() =>
        statusResponse(errorPage("Unexpected server error."), 500)
      ),
    CryptoError: () =>
      Effect.sync(() =>
        statusResponse(errorPage("Unexpected server error."), 500)
      )
  });

const register = Effect.fn("http.register")(function* () {
  const credentials = yield* readRegisterForm;
  const auth = yield* Auth;
  const session = yield* auth.register(credentials);

  return yield* withSession("/secret", session.token);
});

const login = Effect.fn("http.login")(function* () {
  const credentials = yield* readLoginForm;
  const auth = yield* Auth;
  const session = yield* auth.login(credentials);

  return yield* withSession("/secret", session.token);
});

const logout = Effect.fn("http.logout")(function* () {
  const auth = yield* Auth;
  const request = yield* HttpServerRequest.HttpServerRequest;
  const token = sessionToken(request);

  if (Option.isSome(token)) {
    yield* auth.logout(token.value).pipe(
      Effect.catchTag("DatabaseError", () =>
        Effect.logWarning("Could not delete the session")
      )
    );
  }

  return yield* expireSession();
});

const secret = Effect.fn("http.secret")(function* () {
  const auth = yield* Auth;
  const request = yield* HttpServerRequest.HttpServerRequest;
  const token = sessionToken(request);

  if (Option.isNone(token)) {
    return HttpServerResponse.redirect("/login", { status: 303 as const });
  }

  const user = yield* auth.currentUser(token.value);

  if (Option.isNone(user)) {
    return HttpServerResponse.redirect("/login", { status: 303 as const });
  }

  return htmlResponse(secretPage(user.value.username));
});

export const routes = Layer.mergeAll(
  HttpRouter.add("GET", "/", htmlResponse(homePage())),
  HttpRouter.add("GET", "/login", htmlResponse(loginPage())),
  HttpRouter.add("POST", "/register", handleAppError(register())),
  HttpRouter.add("POST", "/login", handleAppError(login())),
  HttpRouter.add("POST", "/logout", logout()),
  HttpRouter.add("GET", "/secret", handleAppError(secret()))
);
