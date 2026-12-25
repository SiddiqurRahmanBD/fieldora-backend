import { Router, raw } from "express";
import { stripeWebhookController } from "./payment.controller.js";

export const stripeWebhookRoutes: ReturnType<typeof Router> = Router();

stripeWebhookRoutes.post(
  "/",
  raw({ type: "application/json", limit: "1mb" }),
  stripeWebhookController,
);
