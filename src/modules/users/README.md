# User and account management

Routes are mounted under `/api/v1` and use the existing database-backed `authenticate` middleware.

## User profile

- `GET /users/me` returns the authenticated user's safe account profile.
- `PATCH /users/me` accepts `firstName`, `lastName`, and `phone`.
- `POST /users/change-password` accepts `currentPassword` and `newPassword`. A successful update revokes all unrevoked refresh tokens in the same transaction as the password hash update.

## Role profiles

- `GET/PATCH /users/me/customer-profile` requires `CUSTOMER`. Updates accept only the existing `CustomerProfile.phone` and `profileImage` fields.
- `GET/PATCH /users/me/technician-profile` requires `TECHNICIAN`. Self-updates accept only `bio`, `experienceYears`, `serviceArea`, and `isAvailable`.

No profile route accepts a user ID. The account ID always comes from the verified authentication context. All profile update schemas reject unknown keys.

## Administration

- `POST /admin/users/technicians` requires `ADMIN` and creates a Technician user and profile in one transaction. Required fields are `firstName`, `lastName`, `email`, and a strong initial `password`; optional fields are `phone`, `bio`, `experienceYears`, `hourlyRate`, and `serviceArea`. The role is always `TECHNICIAN` and cannot be supplied by the client. The password is hashed and never returned.
- `GET /admin/users?page=1&pageSize=20&role=CUSTOMER&status=ACTIVE` requires `ADMIN` and returns safe paginated user records.
- `GET /admin/users/:userId` requires `ADMIN`.
- `PATCH /admin/users/:userId/status` requires `ADMIN` and accepts only a `UserStatus` value.
- `PATCH /admin/users/:userId/technician-profile` requires `ADMIN` and manages the existing `hourlyRate` field for a technician profile.

User and admin responses select safe account fields explicitly; they do not include password hashes or refresh-token data. No route here assigns roles or permits administrators to change their own account status.
