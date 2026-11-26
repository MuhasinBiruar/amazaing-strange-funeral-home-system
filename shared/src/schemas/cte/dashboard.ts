import z from 'zod';

/** High-level counts for each module, shown as the dashboard's tiles. */
export const dashboardSummarySchema = z.object({
  /** Cases not yet completed. */
  openCases: z.int(),
  newCasesThisMonth: z.int(),
  /** Uploaded documents waiting to be approved or rejected. */
  documentsToVerify: z.int(),
  /** Contracts whose physical copy isn't marked signed yet. */
  unsignedContracts: z.int(),
  lowStockCaskets: z.int(),
  formalinStock: z.number(),
  formalinMinimum: z.number(),
  unresolvedDiscrepancies: z.int(),
  /** What's still owed on Direct and Life top-up contracts. */
  outstandingBalance: z.number(),
  /** LGU reimbursements not yet released (pending or approved). */
  pendingReimbursements: z.int(),
  pendingReimbursementAmount: z.number(),
  coldStorageOccupied: z.int(),
  coldStorageCapacity: z.int(),
});

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

/** A recent audit log entry. */
export const dashboardActionSchema = z.object({
  auditlogid: z.int(),
  action: z.string(),
  actiondate: z.coerce.date(),
});

/** Something waiting on staff. */
export const dashboardPendingSchema = z.object({
  kind: z.enum([
    'document',
    'reimbursement',
    'discrepancy',
    'unsigned_contract',
  ]),
  title: z.string(),
  detail: z.string(),
  date: z.coerce.date().nullable(),
  link: z.string(),
});

export type DashboardPending = z.infer<typeof dashboardPendingSchema>;

/** A dated event coming up (or already overdue). */
export const dashboardUpcomingSchema = z.object({
  kind: z.enum(['burial', 'lgu_release', 'cold_storage']),
  date: z.coerce.date(),
  title: z.string(),
  detail: z.string(),
  link: z.string(),
  overdue: z.boolean(),
});

export type DashboardUpcoming = z.infer<typeof dashboardUpcomingSchema>;

export const dashboardOverviewSchema = z.object({
  summary: dashboardSummarySchema,
  /** Admins see everyone's; other staff see their own. */
  recentActions: z.array(dashboardActionSchema),
  pending: z.array(dashboardPendingSchema),
  /** The next 30 days, plus anything overdue. */
  upcoming: z.array(dashboardUpcomingSchema),
});

export type DashboardOverview = z.infer<typeof dashboardOverviewSchema>;

export const getDashboardOverviewResponseSchema = z.object({
  data: dashboardOverviewSchema,
});
