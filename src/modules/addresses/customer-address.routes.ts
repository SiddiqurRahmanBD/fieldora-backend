import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createCustomerAddressCreateController,
  createCustomerAddressDeleteController,
  createCustomerAddressGetController,
  createCustomerAddressListController,
  createCustomerAddressUpdateController,
} from "./address.controller.js";
import {
  createCustomerAddressSchema,
  customerAddressIdParamsSchema,
  updateCustomerAddressSchema,
} from "./address.schemas.js";
import { customerAddressService } from "./address.service.js";

type CustomerAddressRoutesService = typeof customerAddressService;

export function createCustomerAddressRoutes(
  dependencies: {
    authenticateMiddleware?: RequestHandler;
    service?: CustomerAddressRoutesService;
  } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? customerAddressService;
  const createValidation = validate({ body: createCustomerAddressSchema });
  const addressIdValidation = validate({ params: customerAddressIdParamsSchema });
  const updateValidation = validate({
    params: customerAddressIdParamsSchema,
    body: updateCustomerAddressSchema,
  });

  routes.use("/me/addresses", authenticated, authorizeRoles("CUSTOMER"));
  routes.post(
    "/me/addresses",
    createValidation,
    createCustomerAddressCreateController(createValidation, service),
  );
  routes.get("/me/addresses", createCustomerAddressListController(service));
  routes.get(
    "/me/addresses/:addressId",
    addressIdValidation,
    createCustomerAddressGetController(addressIdValidation, service),
  );
  routes.patch(
    "/me/addresses/:addressId",
    updateValidation,
    createCustomerAddressUpdateController(updateValidation, service),
  );
  routes.delete(
    "/me/addresses/:addressId",
    addressIdValidation,
    createCustomerAddressDeleteController(addressIdValidation, service),
  );
  return routes;
}

export const customerAddressRoutes: ReturnType<typeof Router> = createCustomerAddressRoutes();
