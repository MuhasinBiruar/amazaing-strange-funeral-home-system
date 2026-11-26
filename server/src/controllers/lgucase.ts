import { withRepeatableRead } from '@/util/with-repeatable-read';
import { toExclusiveEndBound } from '@/util/date';
import { getDeceasedName } from '@/util/audit-log';
import type { NextFunction, Request, Response } from 'express';
import {
  getLguCasesQuerySchema,
  type CreateLguCaseQuery,
  type GetLguCasesResponse,
  type GetLguCasesRow,
  type UpdateLguCaseQuery,
} from 'shared';
import type { IdParam } from 'shared/utils';
import { BadRequestError, NotFoundError } from '@/errors';
import { withTransaction } from '@/util/with-transaction';
import {
  refreshServiceStatuses,
  SERVICE_STATUS_TIMEZONE,
} from '@/lib/service-status';
import type { PoolClient } from 'pg';

const SORT_COLUMNS: Record<keyof GetLguCasesRow, string> = {
  lgucaseid: 'lc.lgucaseid',
  reimbursementstatus: 'lc.reimbursementstatus',
  reimbursementamount: 'lc.reimbursementamount',
  caseid: 'lc.caseid',
  lguid: 'lc.lguid',
  deceased_name: 'deceased_name',
  servicestatus: 'dr.servicestatus',
  datecreated: 'dr.datecreated',
  lguname: 'l.lguname',
  documentssubmitteddate: 'lc.documentssubmitteddate',
  expectedreleasedate: 'lc.expectedreleasedate',
  actualreleasedate: 'lc.actualreleasedate',
  rejectionreason: 'lc.rejectionreason',
};

/**
 * Keeps an LGU case's lifecycle consistent after it changes: a rejection
 * must have its reason (only kept while rejected), and a release gets
 * today's date when none was entered.
 *
 * @throws BadRequestError when rejected without a reason, rolling back.
 */
export async function normalizeLguLifecycle(
  client: PoolClient,
  lgucaseid: number,
) {
  const result = await client.query<{
    reimbursementstatus: string;
    rejectionreason: string | null;
  }>(
    `UPDATE lgucase SET
       rejectionreason = CASE WHEN reimbursementstatus = 'rejected'
         THEN rejectionreason ELSE NULL END,
       actualreleasedate = CASE
         WHEN reimbursementstatus = 'released'
           THEN COALESCE(actualreleasedate, timezone($2::text, now())::date)
         ELSE actualreleasedate END
     WHERE lgucaseid = $1
     RETURNING reimbursementstatus, rejectionreason`,
    [lgucaseid, SERVICE_STATUS_TIMEZONE],
  );
  const row = result.rows[0];
  if (row?.reimbursementstatus === 'rejected' && !row.rejectionreason?.trim())
    throw new BadRequestError(
      'Enter why the LGU rejected the reimbursement (e.g. the LGU is unrelated or does not cover this case).',
    );
}

export async function createLguCase(
  req: Request<{}, {}, CreateLguCaseQuery>,
  res: Response,
  next: NextFunction,
) {
  try {
    const parsed = req.body;
    const result = await withTransaction(async (client) => {
      const insertResult = await client.query(
        `
          INSERT INTO lgucase (
            reimbursementstatus,
            reimbursementamount,
            caseid,
            lguid
          ) VALUES ($1, $2, $3, $4) RETURNING lgucaseid;`,
        [
          parsed.reimbursementstatus,
          parsed.reimbursementamount,
          parsed.caseid,
          parsed.lguid,
        ],
      );
      await normalizeLguLifecycle(client, insertResult.rows[0].lgucaseid);
      await refreshServiceStatuses(client, parsed.caseid);
      return insertResult;
    });

    const deceasedName = await getDeceasedName(parsed.caseid);
    res.locals.auditAction = `${res.locals.session.user.name} created an LGU case for ${deceasedName}`;

    res.status(201).json({
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
}

export async function getLguCases(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const {
      page,
      limit,
      search,
      lguid,
      status,
      startDate,
      endDate,
      sortBy,
      sortOrder,
    } = getLguCasesQuerySchema.parse(req.query);

    const selectClause = `
        SELECT 
          lc.lgucaseid,
          lc.reimbursementstatus,
          lc.reimbursementamount,
          lc.caseid AS caseid,
          lc.lguid,
          l.lguname,
          lc.documentssubmitteddate,
          lc.expectedreleasedate,
          lc.actualreleasedate,
          lc.rejectionreason,
          dr.servicestatus,
          dr.datecreated,
          CONCAT_WS(' ', NULLIF(dr.firstname, ''), NULLIF(dr.middlename, ''), NULLIF(dr.lastname, '')) AS deceased_name
      `;

    const fromAndJoins = `
        FROM public.lgucase lc
        LEFT JOIN public.deceasedrecord dr ON lc.caseid = dr.caseid
        LEFT JOIN public.lgu l ON l.lguid = lc.lguid
      `;

    // Start building `whereClause`
    const whereConditions: string[] = [];
    const queryParams: unknown[] = [];
    let paramIndex = 1;

    if (lguid !== undefined) {
      whereConditions.push(`lc.lguid = $${paramIndex}`);
      queryParams.push(lguid);
      paramIndex++;
    }

    if (status) {
      whereConditions.push(`lc.reimbursementstatus = $${paramIndex}`);
      queryParams.push(status);
      paramIndex++;
    }

    if (startDate) {
      whereConditions.push(`dr.datecreated >= $${paramIndex}`);
      queryParams.push(startDate);
      paramIndex++;
    }

    if (endDate) {
      whereConditions.push(`dr.datecreated < $${paramIndex}`);
      queryParams.push(toExclusiveEndBound(endDate));
      paramIndex++;
    }

    if (search) {
      // Searches through: lgucase.caseid, lgucase.reimbursementstatus,
      // deceasedrecord.name
      whereConditions.push(`(
          lc.caseid::text ILIKE $${paramIndex} OR
          lc.reimbursementstatus::text ILIKE $${paramIndex} OR
          CONCAT_WS(' ', dr.firstname, dr.middlename, dr.lastname) ILIKE $${paramIndex}
        )`);
      queryParams.push(`%${search}%`);
      paramIndex++;
    }

    const whereClause =
      whereConditions.length > 0
        ? `WHERE ${whereConditions.join(' AND ')}`
        : '';
    // Finish building `whereClause`

    const orderByClause = `ORDER BY ${SORT_COLUMNS[sortBy]} ${sortOrder === 'desc' ? 'DESC' : 'ASC'} NULLS LAST`;
    const paginationClause = `LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;

    const [dataResult, countResult] = await withRepeatableRead(
      async (client) => {
        const dataQuery = `
            ${selectClause}
            ${fromAndJoins}
            ${whereClause}
            ${orderByClause}
            ${paginationClause}
          `;

        const countQuery = `
            SELECT COUNT(lc.lgucaseid) as total
            ${fromAndJoins}
            ${whereClause}
          `;

        return await Promise.all([
          client.query<GetLguCasesRow>(dataQuery, [
            ...queryParams,
            ...[limit, (page - 1) * limit],
          ]),
          client.query<{ total: string }>(countQuery, queryParams),
        ]);
      },
    );

    const totalRecords = parseInt(countResult.rows[0].total, 10);
    res.json({
      data: dataResult.rows,
      meta: {
        total: totalRecords,
        page,
        limit,
        totalPages: Math.ceil(totalRecords / limit),
      },
    } satisfies GetLguCasesResponse);
  } catch (error) {
    next(error);
  }
}

export async function updateLguCase(
  req: Request<IdParam, {}, UpdateLguCaseQuery>,
  res: Response,
  next: NextFunction,
) {
  try {
    const { id } = req.params;
    const parsed = req.body;

    if (Object.keys(parsed).length === 0)
      throw new BadRequestError('No fields provided for update.');

    const has = (key: keyof UpdateLguCaseQuery) => parsed[key] !== undefined;

    const result = await withTransaction(async (client) => {
      const updateResult = await client.query(
        `UPDATE lgucase SET
          reimbursementstatus = COALESCE($1, reimbursementstatus),
          reimbursementamount = COALESCE($2, reimbursementamount),
          lguid = COALESCE($4, lguid),
          documentssubmitteddate = CASE WHEN $5 THEN $6::date ELSE documentssubmitteddate END,
          expectedreleasedate = CASE WHEN $7 THEN $8::date ELSE expectedreleasedate END,
          actualreleasedate = CASE WHEN $9 THEN $10::date ELSE actualreleasedate END,
          rejectionreason = CASE WHEN $11 THEN NULLIF($12, '') ELSE rejectionreason END
        WHERE lgucaseid = $3
        RETURNING *`,
        [
          parsed.reimbursementstatus ?? null,
          parsed.reimbursementamount ?? null,
          id,
          parsed.lguid ?? null,
          has('documentssubmitteddate'),
          parsed.documentssubmitteddate ?? null,
          has('expectedreleasedate'),
          parsed.expectedreleasedate ?? null,
          has('actualreleasedate'),
          parsed.actualreleasedate ?? null,
          has('rejectionreason'),
          parsed.rejectionreason ?? null,
        ],
      );
      if (updateResult.rows.length > 0) {
        await normalizeLguLifecycle(client, Number(id));
        await refreshServiceStatuses(
          client,
          Number(updateResult.rows[0].caseid),
        );
        return client.query('SELECT * FROM lgucase WHERE lgucaseid = $1', [
          id,
        ]);
      }
      return updateResult;
    });

    if (result.rows.length === 0)
      throw new NotFoundError('LGU case not found.');

    const updated = result.rows[0];
    const deceasedName = await getDeceasedName(updated.caseid);
    res.locals.auditAction = `${res.locals.session.user.name} updated the LGU case for ${deceasedName} (status: ${updated.reimbursementstatus}, amount: ${updated.reimbursementamount}${updated.rejectionreason ? `, rejected because: ${updated.rejectionreason}` : ''})`;

    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
}
