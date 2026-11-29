import z from 'zod';
import { withNullDefault } from '@/utils/with-null-default';

export const createContractQuerySchema = z.object({
  signeddate: z.coerce.date(),
  burialdatedeadline: z.coerce.date(),
  totalamount: z.float64(),
  embalmingperiod: z.int32(),
  inclusions: withNullDefault(z.string().min(1)),
  caseid: z.int32(),
  packageid: z.int32(),
  useLifeplanAmount: z.boolean().default(true),
});

export type CreateContractQuery = z.infer<typeof createContractQuerySchema>;

export const contractSchema = z.object({
  contractid: z.int32(),
  signeddate: z.coerce.date(),
  burialdatedeadline: z.coerce.date(),
  totalamount: z.coerce.number(),
  embalmingperiod: z.int32(),
  inclusions: z.string().nullable(),
  caseid: z.int32(),
  packageid: z.int32(),
  /** When the physical copy was signed; null while it's still unsigned. */
  physicalsigneddate: z.coerce.date().nullable().default(null),
  /** Where the signed physical copy is filed, e.g. "Cabinet B, 2026 folder". */
  physicalcopylocation: z.string().nullable().default(null),
});

export type Contract = z.infer<typeof contractSchema>;

export const getContractResponseSchema = z.object({
  data: contractSchema,
});

/**
 * What can be changed on a contract after it's made. Each change is kept in
 * the contract's change history; the total only changes through an
 * amendment ({@link createContractAmendmentQuerySchema}).
 */
export const updateContractQuerySchema = z
  .object({
    /** `yyyy-mm-dd`; on or after the contract's signed date. */
    burialdatedeadline: z.iso
      .date({ error: 'Pick a burial deadline.' })
      .optional(),
    /** `yyyy-mm-dd`, or null to mark the physical copy unsigned. */
    physicalsigneddate: z.iso
      .date({ error: 'Pick the date the physical copy was signed.' })
      .nullable()
      .optional(),
    physicalcopylocation: z.string().trim().max(255).nullable().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'Nothing to change.',
  });

export type UpdateContractQuery = z.infer<typeof updateContractQuerySchema>;

/** One change made to a contract after it was agreed. */
export const contractAmendmentSchema = z.object({
  amendmentid: z.int32(),
  contractid: z.int32(),
  description: z.string(),
  amountchange: z.coerce.number(),
  previoustotal: z.coerce.number(),
  newtotal: z.coerce.number(),
  createdby_name: z.string().nullable(),
  createdat: z.coerce.date(),
});

export type ContractAmendment = z.infer<typeof contractAmendmentSchema>;

export const getContractAmendmentsResponseSchema = z.object({
  data: z.array(contractAmendmentSchema),
});

/**
 * Records a change or addition to the agreement, e.g. an extra day of
 * viewing. A non-zero `amountchange` raises (or lowers) the contract total.
 */
export const createContractAmendmentQuerySchema = z.object({
  description: z
    .string({ error: 'Describe the change.' })
    .trim()
    .min(1, 'Describe the change.')
    .max(500),
  amountchange: z
    .number({ error: 'Enter the amount, or 0 if the total stays the same.' })
    .finite()
    .default(0),
});

export type CreateContractAmendmentQuery = z.infer<
  typeof createContractAmendmentQuerySchema
>;
