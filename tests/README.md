# Tests

Tests use Node.js's built-in `node:test` and `node:assert/strict` modules. Run `pnpm test` to build TypeScript and execute `tests/*.test.mjs`. Tests should mock Prisma and external providers; attachment tests use an in-memory Cloudinary adapter and do not make network requests.
