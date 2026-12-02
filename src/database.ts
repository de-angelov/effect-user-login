import {
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Schema,
  pipe
} from "effect";
import { SqlClient, SqlError, SqlSchema } from "effect/sql";
import { PgClient } from "@effect/sql-pg";

import { DatabaseConfig } from "./config.js";
import {
  CurrentUser,
  HashedPassword,
  SessionToken,
  UserId,
  Username
} from "./domain.js";
import { DatabaseError, UsernameTaken } from "./errors.js";

export const UserRow = Schema.Struct({
  id: UserId,
  username: Username,
  passwordHash: HashedPassword
});
export type UserRow = typeof UserRow.Type;

const DbUserRow = Schema.Struct({
  id: UserId,
  username: Username,
  password_hash: HashedPassword
});
type DbUserRow = typeof DbUserRow.Type;

const pgConfig = pipe(
  DatabaseConfig.url,
  Config.map((url) => ({ url }))
);

const pgLayer = PgClient.layerConfig(pgConfig);

const dbError = (cause: unknown): DatabaseError =>
  new DatabaseError({ message: "Database query failed.", cause });

const isUniqueViolation = (cause: unknown): boolean =>
  SqlError.isSqlError(cause) && cause.reason._tag === "UniqueViolation";

export class Database extends Context.Service<
  Database,
  {
    readonly createUser: (
      username: Username,
      passwordHash: HashedPassword
    ) => Effect.Effect<CurrentUser, UsernameTaken | DatabaseError>;
    readonly findUserByUsername: (
      username: string
    ) => Effect.Effect<Option.Option<UserRow>, DatabaseError>;
    readonly createSession: (
      token: SessionToken,
      userId: UserId
    ) => Effect.Effect<void, DatabaseError>;
    readonly findUserBySession: (
      token: SessionToken
    ) => Effect.Effect<Option.Option<CurrentUser>, DatabaseError>;
    readonly deleteSession: (
      token: SessionToken
    ) => Effect.Effect<void, DatabaseError>;
  }
>()("Database") {}

const DatabaseCore = Layer.effect(
  Database,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `.pipe(Effect.mapError(dbError));

    yield* sql`
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days'
      )
    `.pipe(Effect.mapError(dbError));

    const createUserQuery = SqlSchema.findOne({
      Request: Schema.Struct({
        username: Username,
        passwordHash: HashedPassword
      }),
      Result: CurrentUser,
      execute: ({ username, passwordHash }) => sql`
        INSERT INTO users (username, password_hash)
        VALUES (${username}, ${passwordHash})
        RETURNING id, username
      `
    });

    const findUserByUsernameQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: DbUserRow,
      execute: (username) => sql`
        SELECT id, username, password_hash
        FROM users
        WHERE username = ${username}
        LIMIT 1
      `
    });

    const createSessionQuery = SqlSchema.void({
      Request: Schema.Struct({
        token: SessionToken,
        userId: UserId
      }),
      execute: ({ token, userId }) => sql`
        INSERT INTO sessions (token, user_id)
        VALUES (${token}, ${userId})
      `
    });

    const findUserBySessionQuery = SqlSchema.findOneOption({
      Request: SessionToken,
      Result: CurrentUser,
      execute: (token) => sql`
        SELECT u.id, u.username
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token = ${token}
          AND s.expires_at > NOW()
        LIMIT 1
      `
    });

    const deleteSessionQuery = SqlSchema.void({
      Request: SessionToken,
      execute: (token) => sql`
        DELETE FROM sessions
        WHERE token = ${token}
      `
    });

    return {
      createUser: (
        username: Username,
        passwordHash: HashedPassword
      ): Effect.Effect<CurrentUser, UsernameTaken | DatabaseError> =>
        createUserQuery({ username, passwordHash }).pipe(
          Effect.mapError((cause) =>
            isUniqueViolation(cause)
              ? new UsernameTaken({
                  message: "That username is already taken."
                })
              : dbError(cause)
          )
        ),

      findUserByUsername: (
        username: string
      ): Effect.Effect<Option.Option<UserRow>, DatabaseError> =>
        findUserByUsernameQuery(username).pipe(
          Effect.map(
            Option.map((row) => ({
              id: row.id,
              username: row.username,
              passwordHash: row.password_hash
            }))
          ),
          Effect.mapError(dbError)
        ),

      createSession: (
        token: SessionToken,
        userId: UserId
      ): Effect.Effect<void, DatabaseError> =>
        createSessionQuery({ token, userId }).pipe(Effect.mapError(dbError)),

      findUserBySession: (
        token: SessionToken
      ): Effect.Effect<Option.Option<CurrentUser>, DatabaseError> =>
        findUserBySessionQuery(token).pipe(Effect.mapError(dbError)),

      deleteSession: (token: SessionToken): Effect.Effect<void, DatabaseError> =>
        deleteSessionQuery(token).pipe(Effect.mapError(dbError))
    };
  })
);

export const DatabaseLive = Layer.provide(DatabaseCore, pgLayer);
