import z from 'zod';
import {
  dateFilteredPaginationQuerySchema,
  paginationResponseSchema,
} from '@/utils/pagination-schema';

/**
 * A `casketdelivery` row joined with the `casketinventory` item it restocked.
 *
 * @remarks
 * `casketdelivery` only stores `casketid`; `caskettype` and `caskettier` come
 * from `casketinventory` and are `null` when the delivery isn't linked to an
 * inventory item. `unitcost` is `totalamountpaid / quantityreceived` (`null`
 * when nothing was received).
 */
export const casketDeliverySchema = z.object({
  deliveryid: z.int32(),
  quantityreceived: z.int32().nonnegative(),
  deliverydate: z.coerce.date(),
  casketid: z.int32().nullable(),
  totalamountpaid: z.float64().nonnegative(),
  caskettype: z.string().nullable(),
  caskettier: z.string().nullable(),
  unitcost: z.float64().nullable(),
  /** Supplier receipt / invoice number shared by one delivery's lines. */
  referenceno: z.string().nullable().default(null),
});

export type CasketDelivery = z.infer<typeof casketDeliverySchema>;

export const createCasketDeliveryQuerySchema = casketDeliverySchema
  .pick({ deliverydate: true, totalamountpaid: true })
  .extend({
    casketid: z.int32({ error: 'Select a casket.' }),
    quantityreceived: z
      .int32({ error: 'Quantity must be a whole number.' })
      .positive('Quantity must be greater than zero.'),
  });

export type CreateCasketDeliveryQuery = z.infer<
  typeof createCasketDeliveryQuerySchema
>;

/**
 * One supplier delivery with several caskets: each line becomes its own
 * `casketdelivery` row sharing the date and reference number.
 */
export const createCasketDeliveryBatchQuerySchema = z.object({
  deliverydate: casketDeliverySchema.shape.deliverydate,
  referenceno: z.string().trim().max(100).nullable().default(null),
  items: z
    .array(
      createCasketDeliveryQuerySchema.pick({
        casketid: true,
        quantityreceived: true,
        totalamountpaid: true,
      }),
    )
    .min(1, 'Add at least one casket.')
    .max(50, 'Record at most 50 caskets per delivery.')
    .refine(
      (items) => new Set(items.map((i) => i.casketid)).size === items.length,
      'Each casket can only be listed once per delivery.',
    ),
});

export type CreateCasketDeliveryBatchQuery = z.infer<
  typeof createCasketDeliveryBatchQuerySchema
>;

export const createCasketDeliveryBatchResponseSchema = z.object({
  data: z.array(casketDeliverySchema),
  /** One line per casket still at or below its minimum after the delivery. */
  warnings: z.array(z.string()),
});

export const getCasketDeliveriesQuerySchema = z.intersection(
  dateFilteredPaginationQuerySchema,
  z.object({
    search: z.string().optional(),
    tier: z.string().optional(),
    sortBy: z.keyof(casketDeliverySchema).default('deliverydate'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
);

export type GetCasketDeliveriesQuery = z.infer<
  typeof getCasketDeliveriesQuerySchema
>;

export const getCasketDeliveriesResponseSchema =
  paginationResponseSchema.extend({
    data: z.array(casketDeliverySchema),
  });

export type GetCasketDeliveriesResponse = z.infer<
  typeof getCasketDeliveriesResponseSchema
>;

export const getCasketDeliveryResponseSchema = z.object({
  data: casketDeliverySchema,
});

export const createCasketDeliveryResponseSchema = z.object({
  data: casketDeliverySchema,
  /** Set when the casket is still at or below its minimum after the delivery. */
  warning: z.string().nullable(),
});

export type CreateCasketDeliveryResponse = z.infer<
  typeof createCasketDeliveryResponseSchema
>;

export type GetCasketDeliveryResponse = z.infer<
  typeof getCasketDeliveryResponseSchema
>;
