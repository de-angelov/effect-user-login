import { Context, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { NodeCrypto } from "@effect/platform-node";

import { Database, DatabaseLive } from "./database.js";
import {
  CurrentUser,
  LoginCredentials,
  RegisterCredentials,
  Session,
  SessionToken
} from "./domain.js";
import {
  type AppError,
  type DatabaseError,
  InvalidCredentials
} from "./errors.js";
import { PasswordHasher, PasswordHasherLive } from "./password.js";

const decodeSessionToken = Schema.decodeUnknownSync(SessionToken);

const invalidCredentials = (): Effect.Effect<never, InvalidCredentials> =>
  Effect.fail(
    new InvalidCredentials({ message: "Invalid username or password." })
  );

export class Auth extends Context.Service<
  Auth,
  {
    readonly register: (
      credentials: RegisterCredentials
    ) => Effect.Effect<Session, AppError>;
    readonly login: (
      credentials: LoginCredentials
    ) => Effect.Effect<Session, AppError>;
    readonly currentUser: (
      token: SessionToken
    ) => Effect.Effect<Option.Option<CurrentUser>, DatabaseError>;
    readonly logout: (
      token: SessionToken
    ) => Effect.Effect<void, DatabaseError>;
  }
>()("Auth") {}

const AuthCore = Layer.effect(
  Auth,
  Effect.gen(function* () {
    const database = yield* Database;
    const passwords = yield* PasswordHasher;
    const random = yield* SecureRandom.SecureRandom;

    const createSession = Effect.fn("Auth.createSession")(
      function* (user: CurrentUser): Effect.fn.Return<Session, DatabaseError> {
        const tokenBytes = yield* random.randomBytes(32);
        const token = decodeSessionToken(Base64Url.encode(tokenBytes));
        yield* database.createSession(token, user.id);
        return { user, token };
      }
    );

    const register = Effect.fn("Auth.register")(
      function* (
        credentials: RegisterCredentials
      ): Effect.fn.Return<Session, AppError> {
        const passwordHash = yield* passwords.hash(credentials.password);
        const user = yield* database.createUser(
          credentials.username,
          passwordHash
        );

        return yield* createSession(user);
      }
    );

    const login = Effect.fn("Auth.login")(
      function* (
        credentials: LoginCredentials
      ): Effect.fn.Return<Session, AppError> {
        const maybeUser = yield* database.findUserByUsername(
          credentials.username
        );

        if (Option.isNone(maybeUser)) {
          return yield* invalidCredentials();
        }

        const user = maybeUser.value;
        const valid = yield* passwords.verify(
          credentials.password,
          user.passwordHash
        );

        if (!valid) {
          return yield* invalidCredentials();
        }

        return yield* createSession({
          id: user.id,
          username: user.username
        });
      }
    );

    const currentUser = Effect.fn("Auth.currentUser")(
      function* (
        token: SessionToken
      ): Effect.fn.Return<Option.Option<CurrentUser>, DatabaseError> {
        return yield* database.findUserBySession(token);
      }
    );

    const logout = Effect.fn("Auth.logout")(
      function* (token: SessionToken): Effect.fn.Return<void, DatabaseError> {
        yield* database.deleteSession(token);
      }
    );

    return { register, login, currentUser, logout };
  })
);

export const AuthDefault = Layer.provide(
  AuthCore,
  Layer.mergeAll(DatabaseLive, PasswordHasherLive, NodeCrypto.layer)
);
