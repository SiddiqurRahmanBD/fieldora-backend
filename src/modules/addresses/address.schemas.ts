import { z } from "zod";

const addressIdSchema = z.string().uuid();
const optionalNullableText = (max: number) =>
  z.string().trim().min(1).max(max).nullable().optional();
const coordinateSchema = z.number().finite();

const addressFields = {
  label: optionalNullableText(80),
  line1: z.string().trim().min(1).max(200),
  line2: optionalNullableText(200),
  city: z.string().trim().min(1).max(100),
  region: optionalNullableText(100),
  postalCode: optionalNullableText(20),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .transform((value) => value.toUpperCase()),
  latitude: coordinateSchema.min(-90).max(90).nullable().optional(),
  longitude: coordinateSchema.min(-180).max(180).nullable().optional(),
};

export const customerAddressIdParamsSchema = z.object({ addressId: addressIdSchema }).strict();

export const createCustomerAddressSchema = z
  .object({ ...addressFields, isDefault: z.boolean().default(false) })
  .strict();

export const updateCustomerAddressSchema = z
  .object({
    label: addressFields.label,
    line1: addressFields.line1.optional(),
    line2: addressFields.line2,
    city: addressFields.city.optional(),
    region: addressFields.region,
    postalCode: addressFields.postalCode,
    countryCode: addressFields.countryCode.optional(),
    latitude: addressFields.latitude,
    longitude: addressFields.longitude,
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "At least one address field must be provided.",
  });

export type CreateCustomerAddress = z.output<typeof createCustomerAddressSchema>;
export type UpdateCustomerAddress = z.output<typeof updateCustomerAddressSchema>;
