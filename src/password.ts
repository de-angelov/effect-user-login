import { Context, Effect, Equal, Layer, Option, Result, Schema } from "effect";
import { Digest, Kdf, SecureRandom } from "effect/crypto";
import { NodeCrypto } from "@effect/platform-node";
import { Hex } from "effect/encoding";

import { HashedPassword, Password } from "./domain.js";
import { CryptoError } from "./errors.js";

const pbkdf2 = Kdf.pbkdf2({ hash: Digest.sha256, iterations: 120000 });

const encodeUtf8 = (value: string): Uint8Array =>
  new TextEncoder().encode(value);

const decodeHex = (value: string): Uint8Array =>
  Option.getOrElse(Result.getSuccess(Hex.decode(value)), () => Uint8Array.of());

const decodeHashedPassword = Schema.decodeUnknownSync(HashedPassword);

export class PasswordHasher extends Context.Service<
  PasswordHasher,
  {
    readonly hash: (
      password: Password
    ) => Effect.Effect<HashedPassword, CryptoError>;
    readonly verify: (
      password: string,
      stored: HashedPassword
    ) => Effect.Effect<boolean, CryptoError>;
  }
>()("PasswordHasher") {}

const PasswordHasherCore = Layer.effect(
  PasswordHasher,
  Effect.gen(function* () {
    const kdf = yield* Kdf.Kdf;
    const random = yield* SecureRandom.SecureRandom;

    const hash = (password: Password) =>
      Effect.gen(function* () {
        const salt = yield* random.randomBytes(16);
        const secret = encodeUtf8(password);
        const derived = yield* kdf.derive(pbkdf2, secret, {
          salt,
          length: 32
        });
        return decodeHashedPassword(
          `${Hex.encode(salt)}:${Hex.encode(derived)}`
        );
      }).pipe(
        Effect.mapError(
          (cause) =>
            new CryptoError({
              message: "Could not hash the password.",
              cause
            })
        )
      );

    const verify = (password: string, stored: HashedPassword) =>
      Effect.gen(function* () {
        const [saltHex, expected] = stored.split(":");
        const salt = decodeHex(saltHex ?? "");
        const secret = encodeUtf8(password);
        const derived = yield* kdf.derive(pbkdf2, secret, {
          salt,
          length: 32
        });
        return Equal.equals(Hex.encode(derived), expected ?? "");
      }).pipe(
        Effect.mapError(
          (cause) =>
            new CryptoError({
              message: "Could not verify the password.",
              cause
            })
        )
      );

    return { hash, verify };
  })
);

export const PasswordHasherLive = Layer.provide(
  PasswordHasherCore,
  NodeCrypto.layer
);
