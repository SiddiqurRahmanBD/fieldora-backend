# Authentication and role authorization

Use `authenticate` before `authorizeRoles`. Authentication verifies the access token and loads
the active user and role from PostgreSQL. Authorization uses only that server-loaded context;
request body, query, and header values do not affect the decision.

```ts
router.get("/customer/profile", authenticate, authorizeRoles("CUSTOMER"), getProfile);
router.get(
  "/technician/jobs",
  authenticate,
  authorizeRoles("TECHNICIAN", "ADMIN"),
  getJobs,
);
router.delete("/admin/users/:id", authenticate, authorizeRoles("ADMIN"), deleteUser);
```

Missing or invalid authentication returns HTTP 401. An authenticated user without an allowed
role returns HTTP 403. `authorizeRoles` rejects empty or unsupported role configuration when
the route is registered.
