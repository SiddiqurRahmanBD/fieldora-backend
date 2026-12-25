import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createChangePasswordController,
  createGetCustomerProfileController,
  createGetMeController,
  createGetTechnicianProfileController,
  createUpdateCustomerProfileController,
  createUpdateMeController,
  createUpdateTechnicianProfileController,
} from "./user.controller.js";
import {
  changePasswordSchema,
  customerProfileUpdateSchema,
  technicianProfileUpdateSchema,
  userProfileUpdateSchema,
} from "./user.schemas.js";

export const userRoutes: ReturnType<typeof Router> = Router();

const meValidation = validate({ body: userProfileUpdateSchema });
const customerValidation = validate({ body: customerProfileUpdateSchema });
const technicianValidation = validate({ body: technicianProfileUpdateSchema });
const passwordValidation = validate({ body: changePasswordSchema });

userRoutes.get("/me", authenticate, createGetMeController());
userRoutes.patch("/me", authenticate, meValidation, createUpdateMeController(meValidation));
userRoutes.get(
  "/me/customer-profile",
  authenticate,
  authorizeRoles("CUSTOMER"),
  createGetCustomerProfileController(),
);
userRoutes.patch(
  "/me/customer-profile",
  authenticate,
  authorizeRoles("CUSTOMER"),
  customerValidation,
  createUpdateCustomerProfileController(customerValidation),
);
userRoutes.get(
  "/me/technician-profile",
  authenticate,
  authorizeRoles("TECHNICIAN"),
  createGetTechnicianProfileController(),
);
userRoutes.patch(
  "/me/technician-profile",
  authenticate,
  authorizeRoles("TECHNICIAN"),
  technicianValidation,
  createUpdateTechnicianProfileController(technicianValidation),
);
userRoutes.post(
  "/change-password",
  authenticate,
  passwordValidation,
  createChangePasswordController(passwordValidation),
);
