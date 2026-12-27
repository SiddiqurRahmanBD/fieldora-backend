import { isDatabaseConfigured } from "./database.js";
import {
  env,
  isOpenApiDocsEnabled,
  isProductionLikeDeployment,
  normalizeHttpOrigin,
  requiresSharedRateLimitStore,
  validateEnvironmentConfiguration,
} from "./env.js";

const config = env;

export {
  env,
  config,
  isDatabaseConfigured,
  isProductionLikeDeployment,
  isOpenApiDocsEnabled,
  requiresSharedRateLimitStore,
  normalizeHttpOrigin,
  validateEnvironmentConfiguration,
};

export default config;
