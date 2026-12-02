import { Schema } from "effect";

export const Username = Schema.String.pipe(
  Schema.check(
    Schema.isMinLength(3, {
      message: "Username must be at least 3 characters."
    }),
    Schema.isMaxLength(32, {
      message: "Username must be at most 32 characters."
    })
  ),
  Schema.brand("Username")
);
export type Username = typeof Username.Type;

export const LoginUsername = Schema.String.pipe(
  Schema.check(
    Schema.isMinLength(1, { message: "Username is required." }),
    Schema.isMaxLength(32, {
      message: "Username must be at most 32 characters."
    })
  ),
  Schema.brand("LoginUsername")
);
export type LoginUsername = typeof LoginUsername.Type;

export const Password = Schema.String.pipe(
  Schema.check(
    Schema.isMinLength(8, {
      message: "Password must be at least 8 characters."
    }),
    Schema.isMaxLength(128, {
      message: "Password must be at most 128 characters."
    })
  ),
  Schema.brand("Password")
);
export type Password = typeof Password.Type;

export const LoginPassword = Schema.String.pipe(
  Schema.check(
    Schema.isMinLength(1, { message: "Password is required." }),
    Schema.isMaxLength(128, {
      message: "Password must be at most 128 characters."
    })
  ),
  Schema.brand("LoginPassword")
);
export type LoginPassword = typeof LoginPassword.Type;

export const HashedPassword = Schema.String.pipe(
  Schema.brand("HashedPassword")
);
export type HashedPassword = typeof HashedPassword.Type;

export const UserId = Schema.Int.pipe(Schema.brand("UserId"));
export type UserId = typeof UserId.Type;

export const SessionToken = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.brand("SessionToken")
);
export type SessionToken = typeof SessionToken.Type;

export const RegisterCredentials = Schema.Struct({
  username: Username,
  password: Password
});
export type RegisterCredentials = typeof RegisterCredentials.Type;

export const LoginCredentials = Schema.Struct({
  username: LoginUsername,
  password: LoginPassword
});
export type LoginCredentials = typeof LoginCredentials.Type;

export const CurrentUser = Schema.Struct({
  id: UserId,
  username: Username
});
export type CurrentUser = typeof CurrentUser.Type;

export const Session = Schema.Struct({
  user: CurrentUser,
  token: SessionToken
});
export type Session = typeof Session.Type;
