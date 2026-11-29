import z from 'zod';
import {
  dateFilteredPaginationQuerySchema,
  paginationResponseSchema,
} from '@/utils/pagination-schema';

/** How a cold storage stay ended. */
export const coldStorageOutcomeEnum = z.enum([
  'claimed',
  'turned_over',
  'buried',
]);

export type ColdStorageOutcome = z.infer<typeof coldStorageOutcomeEnum>;

export const COLD_STORAGE_OUTCOME_LABELS: Record<ColdStorageOutcome, string> =
  {
    claimed: 'Claimed by family',
    turned_over: 'Turned over to the LGU',
    buried: 'Buried',
  };

/** A body's stay in cold storage, with the case it belongs to. */
export const coldStorageRowSchema = z.object({
  storageid: z.int32(),
  caseid: z.int32(),
  deceased_name: z.string(),
  isunidentified: z.boolean(),
  plantype: z.enum(['Direct', 'Life', 'LGU']),
  lguname: z.string().nullable(),
  startdate: z.coerce.date(),
  /** Fixed when the stay started: start date + the turnover days then. */
  turnoverdeadline: z.coerce.date(),
  enddate: z.coerce.date().nullable(),
  outcome: coldStorageOutcomeEnum.nullable(),
  notes: z.string().nullable(),
  /** Days until the turnover deadline (negative when overdue); null once ended. */
  days_left: z.int32().nullable(),
});

export type ColdStorageRow = z.infer<typeof coldStorageRowSchema>;

export const getColdStorageQuerySchema = z.intersection(
  dateFilteredPaginationQuerySchema,
  z.object({
    search: z.string().optional(),
    /** `open`: still in storage (default); `closed`: released. */
    state: z.enum(['open', 'closed', 'all']).default('open'),
    sortBy: z.keyof(coldStorageRowSchema).default('turnoverdeadline'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
);

export type GetColdStorageQuery = z.infer<typeof getColdStorageQuerySchema>;

export const getColdStorageResponseSchema = paginationResponseSchema.extend({
  data: z.array(coldStorageRowSchema),
});

/** Cold storage settings, editable by admins. */
export const coldStorageSettingsSchema = z.object({
  /** Days a body may stay before it's turned over to the LGU. */
  turnoverdays: z
    .int({ error: 'Enter a whole number of days.' })
    .min(1, 'Enter at least 1 day.')
    .max(365, 'Enter at most 365 days.'),
  /** Number of refrigeration slots. */
  capacity: z
    .int({ error: 'Enter a whole number of slots.' })
    .min(1, 'Enter at least 1 slot.')
    .max(500, 'Enter at most 500 slots.'),
});

export type ColdStorageSettings = z.infer<typeof coldStorageSettingsSchema>;

/** How full cold storage is, with the settings in force. */
export const coldStorageSummarySchema = coldStorageSettingsSchema.extend({
  occupied: z.int32(),
  overdue: z.int32(),
  /** Open stays whose deadline is within the next 3 days. */
  duesoon: z.int32(),
});

export type ColdStorageSummary = z.infer<typeof coldStorageSummarySchema>;

export const getColdStorageSummaryResponseSchema = z.object({
  data: coldStorageSummarySchema,
});

export const createColdStorageQuerySchema = z.object({
  caseid: z.int32({ error: 'Select a case.' }),
  /** `yyyy-mm-dd`; defaults to today. */
  startdate: z.iso.date({ error: 'Enter a valid date.' }).optional(),
  notes: z.string().trim().max(500).nullable().default(null),
});

export type CreateColdStorageQuery = z.input<
  typeof createColdStorageQuerySchema
>;

export const releaseColdStorageQuerySchema = z.object({
  outcome: coldStorageOutcomeEnum,
  /** `yyyy-mm-dd`; defaults to today. */
  enddate: z.iso.date({ error: 'Enter a valid date.' }).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export type ReleaseColdStorageQuery = z.infer<
  typeof releaseColdStorageQuerySchema
>;
