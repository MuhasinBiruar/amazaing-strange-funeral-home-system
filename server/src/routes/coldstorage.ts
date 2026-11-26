import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import {
  COLD_STORAGE_OUTCOME_LABELS,
  createColdStorageQuerySchema,
  getColdStorageQuerySchema,
  releaseColdStorageQuerySchema,
  type ColdStorageRow,
  type ColdStorageSummary,
  type CreateColdStorageQuery,
  type ReleaseColdStorageQuery,
} from 'shared';
import { idParamSchema, type IdParam } from 'shared/utils';
import pool from '@/db';
import requireAuth from '@/middleware/require-auth';
import validate from '@/middleware/validate';
import validateParams from '@/middleware/validate-params';
import { BadRequestError, ConflictError, NotFoundError } from '@/errors';
import { withRepeatableRead } from '@/util/with-repeatable-read';
import { withTransaction } from '@/util/with-transaction';
import { toExclusiveEndBound } from '@/util/date';
import { getDeceasedName } from '@/util/audit-log';
import { getColdStorageSettings } from '@/lib/settings';
import { SERVICE_STATUS_TIMEZONE } from '@/lib/service-status';
import { triggerNotificationSweep } from '@/lib/notifications';

const router = Router();

/** Today in the business's time zone, as a SQL expression on `$tz`. */
const TODAY = (tz: string) => `timezone(${tz}::text, now())::date`;

const SORT_COLUMNS: Record<keyof ColdStorageRow, string> = {
  storageid: 'cs.storageid',
  caseid: 'cs.caseid',
  deceased_name: 'deceased_name',
  isunidentified: 'dr.isunidentified',
  plantype: 'dr.plantype',
  lguname: 'l.lguname',
  startdate: 'cs.startdate',
  turnoverdeadline: 'cs.turnoverdeadline',
  enddate: 'cs.enddate',
  outcome: 'cs.outcome',
  notes: 'cs.notes',
  days_left: 'days_left',
};

/** Counts how full cold storage is. */
export async function getColdStorageSummary(): Promise<ColdStorageSummary> {
  const settings = await getColdStorageSettings();
  const result = await pool.query<{
    occupied: number;
    overdue: number;
    duesoon: number;
  }>(
    `SELECT
       COUNT(*)::int AS occupied,
       COUNT(*) FILTER (WHERE turnoverdeadline < ${TODAY('$1')})::int AS overdue,
       COUNT(*) FILTER (
         WHERE turnoverdeadline >= ${TODAY('$1')}
           AND turnoverdeadline <= ${TODAY('$1')} + 3
       )::int AS duesoon
     FROM coldstorage
     WHERE enddate IS NULL`,
    [SERVICE_STATUS_TIMEZONE],
  );
  return { ...settings, ...result.rows[0] };
}

/**
 * Sample URLs
 * `http://localhost:4000/coldstorage` (bodies still in storage)
 * `http://localhost:4000/coldstorage?state=closed&search=Unknown`
 */
router.get(
  '/',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        page,
        limit,
        search,
        state,
        startDate,
        endDate,
        sortBy,
        sortOrder,
      } = getColdStorageQuerySchema.parse(req.query);

      const queryParams: unknown[] = [];
      let paramIndex = 1;

      const fromAndJoins = `
        FROM coldstorage cs
        JOIN deceasedrecord dr ON dr.caseid = cs.caseid
        LEFT JOIN lgucase lc ON lc.caseid = cs.caseid
        LEFT JOIN lgu l ON l.lguid = lc.lguid
      `;

      const whereConditions: string[] = [];
      if (state === 'open') whereConditions.push('cs.enddate IS NULL');
      if (state === 'closed') whereConditions.push('cs.enddate IS NOT NULL');

      if (search) {
        whereConditions.push(`(
          cs.caseid::text ILIKE $${paramIndex} OR
          CONCAT_WS(' ', dr.firstname, dr.middlename, dr.lastname) ILIKE $${paramIndex} OR
          COALESCE(cs.notes, '') ILIKE $${paramIndex}
        )`);
        queryParams.push(`%${search}%`);
        paramIndex++;
      }
      if (startDate) {
        whereConditions.push(`cs.startdate >= $${paramIndex}`);
        queryParams.push(startDate);
        paramIndex++;
      }
      if (endDate) {
        whereConditions.push(`cs.startdate < $${paramIndex}`);
        queryParams.push(toExclusiveEndBound(endDate));
        paramIndex++;
      }

      const whereClause =
        whereConditions.length > 0
          ? `WHERE ${whereConditions.join(' AND ')}`
          : '';
      const orderByClause = `ORDER BY ${SORT_COLUMNS[sortBy]} ${sortOrder === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, cs.storageid`;

      // The data query alone needs the time zone, after the filters.
      const tz = `$${paramIndex}`;
      const selectClause = `
        SELECT
          cs.storageid,
          cs.caseid,
          CONCAT_WS(' ', NULLIF(dr.firstname, ''), NULLIF(dr.middlename, ''), NULLIF(dr.lastname, '')) AS deceased_name,
          dr.isunidentified,
          dr.plantype,
          l.lguname,
          cs.startdate,
          cs.turnoverdeadline,
          cs.enddate,
          cs.outcome,
          cs.notes,
          CASE WHEN cs.enddate IS NULL
            THEN (cs.turnoverdeadline - ${TODAY(tz)})::int
          END AS days_left
      `;

      const [dataResult, countResult] = await withRepeatableRead((client) =>
        Promise.all([
          client.query<ColdStorageRow>(
            `${selectClause} ${fromAndJoins} ${whereClause} ${orderByClause}
             LIMIT $${paramIndex + 1} OFFSET $${paramIndex + 2}`,
            [
              ...queryParams,
              SERVICE_STATUS_TIMEZONE,
              limit,
              (page - 1) * limit,
            ],
          ),
          client.query<{ total: string }>(
            `SELECT COUNT(*) AS total ${fromAndJoins} ${whereClause}`,
            queryParams,
          ),
        ]),
      );

      const total = parseInt(countResult.rows[0].total, 10);
      res.json({
        data: dataResult.rows,
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      });
    } catch (error) {
      next(error);
    }
  },
);

/** How full cold storage is, with the settings in force. */
router.get(
  '/summary',
  requireAuth,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ data: await getColdStorageSummary() });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Places a case's body in cold storage. The turnover deadline is the start
 * date plus the turnover days in force now. Refused when every slot is used
 * or the body is already in storage.
 */
router.post(
  '/',
  requireAuth,
  validate(createColdStorageQuerySchema),
  async (
    req: Request<{}, {}, CreateColdStorageQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { caseid, startdate, notes } = req.body;

      const stay = await withTransaction(async (client) => {
        // Serializes placements so two can't take the last slot together.
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtextextended('coldstorage', 0))`,
        );
        const settings = await getColdStorageSettings(client);

        const exists = await client.query(
          'SELECT 1 FROM deceasedrecord WHERE caseid = $1',
          [caseid],
        );
        if (exists.rows.length === 0)
          throw new NotFoundError('This case no longer exists.');

        const occupied = await client.query<{ count: number }>(
          'SELECT COUNT(*)::int AS count FROM coldstorage WHERE enddate IS NULL',
        );
        if (occupied.rows[0].count >= settings.capacity)
          throw new ConflictError(
            `Cold storage is full (${occupied.rows[0].count} of ${settings.capacity} slots used). Release a body first or raise the capacity in the admin settings.`,
          );

        try {
          const inserted = await client.query<{ storageid: number }>(
            `INSERT INTO coldstorage (caseid, startdate, turnoverdeadline, notes)
             VALUES (
               $1,
               COALESCE($2::date, ${TODAY('$4')}),
               COALESCE($2::date, ${TODAY('$4')}) + $3::int,
               $5
             )
             RETURNING storageid`,
            [
              caseid,
              startdate ?? null,
              settings.turnoverdays,
              SERVICE_STATUS_TIMEZONE,
              notes ?? null,
            ],
          );
          return inserted.rows[0];
        } catch (error) {
          if ((error as { code?: string }).code === '23505')
            throw new ConflictError('This body is already in cold storage.');
          throw error;
        }
      });

      triggerNotificationSweep();
      const deceasedName = await getDeceasedName(caseid);
      res.locals.auditAction = `${res.locals.session.user.name} placed ${deceasedName} in cold storage`;
      res.status(201).json({ data: stay });
    } catch (error) {
      next(error);
    }
  },
);

/** Ends a stay: the body was claimed, turned over to the LGU, or buried. */
router.post(
  '/:id/release',
  requireAuth,
  validateParams(idParamSchema),
  validate(releaseColdStorageQuerySchema),
  async (
    req: Request<IdParam, {}, ReleaseColdStorageQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { outcome, enddate, notes } = req.body;

      const result = await pool.query<{ caseid: number; startdate: string }>(
        `UPDATE coldstorage SET
           outcome = $2,
           enddate = COALESCE($3::date, ${TODAY('$4')}),
           notes = COALESCE(NULLIF($5, ''), notes)
         WHERE storageid = $1 AND enddate IS NULL
           AND COALESCE($3::date, ${TODAY('$4')}) >= startdate
         RETURNING caseid, startdate::text`,
        [
          req.params.id,
          outcome,
          enddate ?? null,
          SERVICE_STATUS_TIMEZONE,
          notes ?? null,
        ],
      );
      if (result.rows.length === 0) {
        const existing = await pool.query(
          'SELECT enddate FROM coldstorage WHERE storageid = $1',
          [req.params.id],
        );
        if (existing.rows.length === 0)
          throw new NotFoundError('This cold storage record was not found.');
        if (existing.rows[0].enddate !== null)
          throw new ConflictError('This body was already released.');
        throw new BadRequestError(
          "The release date can't be before the body was placed in storage.",
        );
      }

      triggerNotificationSweep();
      const deceasedName = await getDeceasedName(result.rows[0].caseid);
      res.locals.auditAction = `${res.locals.session.user.name} released ${deceasedName} from cold storage (${COLD_STORAGE_OUTCOME_LABELS[outcome]})`;
      res.json({ data: { storageid: Number(req.params.id) } });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
