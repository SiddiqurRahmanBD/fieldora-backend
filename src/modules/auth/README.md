# Authentication and initial Admin provisioning

## Public authentication

- `POST /api/v1/auth/register` creates a `CUSTOMER` account only. The strict request schema does not accept a role, and the service assigns `CUSTOMER` explicitly.
- Google registration also creates a `CUSTOMER`. Linking a Google identity to an existing account preserves its database role.
- Password accounts use the shared Argon2id password hashing implementation and the registration password policy.
- There is no public Admin registration or role-assignment endpoint.

## Provision the initial Admin

Set a valid PostgreSQL `DATABASE_URL` in the operator's private runtime environment, then run:

```sh
pnpm admin:bootstrap
```

The interactive command asks for a name and email, then prompts twice for a password without echoing either entry. It uses the existing registration validation policy, stores only an Argon2id password hash, and prints safe account details after success. It does not accept passwords in command-line arguments and does not print or save the password.

Provisioning is one-time. The service checks for any existing `ADMIN` user, including inactive or soft-deleted accounts, and refuses to create another. The check and create run in a serializable transaction; serialization conflicts are retried and rechecked. A database unique constraint remains the final email duplicate guard. The command never promotes, reactivates, resets, or updates an existing account.

For project evaluation, create the demo Admin through this command and share its login details privately through the approved evaluator channel. Do not put a real password, a default credential, or the provisioned password in source control or public documentation.

If an existing Admin becomes unusable, this bootstrap command intentionally refuses to create a replacement. Use the project operator's approved identity-recovery process to restore access to the existing account, preserving its account history and avoiding an untracked second Admin. This recovery process is outside the application CLI.