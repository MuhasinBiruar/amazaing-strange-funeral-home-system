import z from 'zod';
import { withNullDefault } from '@/utils/with-null-default';

export const lguCaseSchema = z.object({
  lgucaseid: z.int32(),
  reimbursementstatus: z.enum(['pending', 'approved', 'released', 'rejected']),
  reimbursementamount: z.float64().nonnegative(),
  caseid: z.int32(),
  // Nullable: LGU cases created before LGUs were tracked have none.
  lguid: withNullDefault(z.int32()),
  /** When the reimbursement documents were submitted to the LGU. */
  documentssubmitteddate: z.coerce.date().nullable().default(null),
  /** When the LGU said the funds would be released. */
  expectedreleasedate: z.coerce.date().nullable().default(null),
  /** When the funds were actually released. */
  actualreleasedate: z.coerce.date().nullable().default(null),
  /** Why the LGU rejected it, e.g. it doesn't cover the deceased. */
  rejectionreason: z.string().nullable().default(null),
});

export type LguCase = z.infer<typeof lguCaseSchema>;

export const createLguCaseQuery = lguCaseSchema.omit({
  lgucaseid: true,
});

/** What's sent: the lifecycle dates and reason can be left out. */
export type CreateLguCaseQuery = z.input<typeof createLguCaseQuery>;

/** `yyyy-mm-dd`, or null to clear it. */
const optionalIsoDate = z.iso
  .date({ error: 'Enter a valid date.' })
  .nullable()
  .optional();

export const updateLguCaseQuerySchema = z.object({
  reimbursementstatus: lguCaseSchema.shape.reimbursementstatus.optional(),
  reimbursementamount: lguCaseSchema.shape.reimbursementamount.optional(),
  lguid: z.int32().optional(),
  documentssubmitteddate: optionalIsoDate,
  expectedreleasedate: optionalIsoDate,
  actualreleasedate: optionalIsoDate,
  rejectionreason: z.string().trim().max(500).nullable().optional(),
});

export type UpdateLguCaseQuery = z.infer<typeof updateLguCaseQuerySchema>;
