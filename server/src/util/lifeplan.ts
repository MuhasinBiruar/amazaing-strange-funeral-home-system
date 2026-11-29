import type { Pool, PoolClient } from 'pg';
import pool from '@/db';
import { BadRequestError } from '@/errors';
import { SERVICE_STATUS_TIMEZONE } from '@/lib/service-status';

/** `yyyy-mm-dd` of a date-only value (read as UTC midnight, see `src/db.ts`). */
function toIsoDate(value: Date | string) {
  return typeof value === 'string'
    ? value.slice(0, 10)
    : value.toISOString().slice(0, 10);
}

/**
 * Throws unless a life plan expiring on `expirydate` was still valid on the
 * case's date of death (or today, when no date of death is recorded).
 */
export async function assertLifeplanUsable(
  caseid: number,
  expirydate: Date | string | null | undefined,
  db: Pool | PoolClient = pool,
) {
  if (!expirydate)
    throw new BadRequestError("Enter the life plan's expiry date.");

  const result = await db.query<{ reference: string; isdeath: boolean }>(
    `SELECT
       COALESCE(dateofdeath, timezone($2::text, now())::date)::text AS reference,
       dateofdeath IS NOT NULL AS isdeath
     FROM deceasedrecord WHERE caseid = $1`,
    [caseid, SERVICE_STATUS_TIMEZONE],
  );
  const row = result.rows[0];
  if (!row) return;

  const expiry = toIsoDate(expirydate);
  if (expiry < row.reference)
    throw new BadRequestError(
      `This life plan expired on ${expiry}, before ${row.isdeath ? `the date of death (${row.reference})` : `today (${row.reference})`}. An expired plan can't be used.`,
    );
}
