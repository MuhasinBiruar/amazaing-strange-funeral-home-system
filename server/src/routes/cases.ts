import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import { getCasesQuerySchema, type Case } from 'shared';
import requireAuth from '@/middleware/require-auth';
import { withRepeatableRead } from '@/util/with-repeatable-read';
import { toExclusiveEndBound } from '@/util/date';

const router = Router();

const SORT_COLUMNS: Record<keyof Case, string> = {
  caseid: 'dr.caseid',
  deceased_name: 'deceased_name',
  representative_name: 'representative_name',
  burialdatedeadline: 'c.burialdatedeadline',
  dateofdeath: 'dr.dateofdeath',
  total_pending_docs: 'total_pending_docs',
  totalamount: 'c.totalamount',
  servicestatus: 'dr.servicestatus',
  plantype: 'dr.plantype',
  datecreated: 'dr.datecreated',
  managed_by_name: 'managed_by_name',
  contractid: 'c.contractid',
  representativeid: 'r.representativeid',
  staffid: 's.id',
  total_formalin_used: 'COALESCE(fu.total_formalin_used, 0)',
  last_formalin_use_date: 'fu.last_formalin_use_date',
  isunidentified: 'dr.isunidentified',
};

/**
 * Sample URLs
 * `http://localhost:4000/cases`
 * `http://localhost:4000/cases?search=Juan`
 * `http://localhost:4000/cases?caseid=123`
 * `http://localhost:4000/cases?representativeid=7`
 * `http://localhost:4000/cases?status=active`
 * `http://localhost:4000/cases?plantype=LGU`
 * `http://localhost:4000/cases?search=Dela%20Cruz&status=pending&sortBy=burialdatedeadline&sortOrder=asc&page=1&limit=20`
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
        caseid,
        representativeid,
        noBurialRecord,
        includeUncontracted,
        unidentifiedOnly,
        notInColdStorage,
        formalinUsed,
        status,
        plantype,
        startDate,
        endDate,
        sortBy,
        sortOrder,
      } = getCasesQuerySchema.parse(req.query);

      const selectClause = `
        SELECT 
        CONCAT_WS(' ', NULLIF(dr.firstname, ''), NULLIF(dr.middlename, ''), NULLIF(dr.lastname, '')) AS deceased_name,
        CONCAT_WS(' ', NULLIF(r.firstname, ''), NULLIF(r.middlename, ''), NULLIF(r.lastname, '')) AS representative_name,
        c.burialdatedeadline,
        dr.dateofdeath,
        COALESCE(d.pending_docs, 0)::int AS total_pending_docs,
        c.totalamount::float8 AS totalamount,
        dr.servicestatus,
        dr.plantype,
        dr.datecreated,
        CONCAT_WS(' ', NULLIF(s."firstName", ''), NULLIF(s."middleName", ''), NULLIF(s."lastName", '')) AS managed_by_name,
        dr.caseid,
        c.contractid,
        r.representativeid,
        s.id AS staffid,
        COALESCE(fu.total_formalin_used, 0)::float8 AS total_formalin_used,
        fu.last_formalin_use_date,
        dr.isunidentified
      `;

      const fromAndJoins = `
        FROM public.deceasedrecord dr
        LEFT JOIN public.contract c ON dr.caseid = c.caseid
        LEFT JOIN public.representative r ON dr.representedby = r.representativeid
        LEFT JOIN public.staff s ON dr.managedby = s.id
        LEFT JOIN (
          SELECT caseid, COUNT(documentid) as pending_docs
          FROM public.document
          WHERE verificationstatus = 'pending'
             OR filename IS NULL
          GROUP BY caseid
        ) d ON dr.caseid = d.caseid
        LEFT JOIN (
          SELECT
            caseid,
            SUM(quantityused)::float8 AS total_formalin_used,
            MAX(usagedate) AS last_formalin_use_date
          FROM public.formalinusage
          GROUP BY caseid
        ) fu ON dr.caseid = fu.caseid
      `;

      // Start building `whereClause`
      const whereConditions: string[] = [];
      const queryParams: unknown[] = [];
      let paramIndex = 1;

      if (caseid !== undefined) {
        whereConditions.push(`dr.caseid = $${paramIndex}`);
        queryParams.push(caseid);
        paramIndex++;
      }

      if (representativeid !== undefined) {
        whereConditions.push(`dr.representedby = $${paramIndex}`);
        queryParams.push(representativeid);
        paramIndex++;
      }

      // The case log only lists contracted cases; looking up one case or one
      // representative's cases includes those still at intake.
      if (
        caseid === undefined &&
        representativeid === undefined &&
        !includeUncontracted
      )
        whereConditions.push('c.contractid IS NOT NULL');

      if (unidentifiedOnly) whereConditions.push('dr.isunidentified');

      if (notInColdStorage)
        whereConditions.push(
          'NOT EXISTS (SELECT 1 FROM public.coldstorage cs WHERE cs.caseid = dr.caseid AND cs.enddate IS NULL)',
        );

      if (noBurialRecord)
        whereConditions.push(
          'NOT EXISTS (SELECT 1 FROM public.burialrecord br WHERE br.caseid = dr.caseid)',
        );

      // `fu` only has rows for cases with formalin usage.
      if (formalinUsed !== undefined)
        whereConditions.push(
          formalinUsed ? 'fu.caseid IS NOT NULL' : 'fu.caseid IS NULL',
        );

      if (status) {
        whereConditions.push(`dr.servicestatus = $${paramIndex}`);
        queryParams.push(status);
        paramIndex++;
      }

      if (plantype) {
        whereConditions.push(`dr.plantype = $${paramIndex}`);
        queryParams.push(plantype);
        paramIndex++;
      }

      if (search) {
        // Searches through: deceasedrec.caseid, deceasedrec.name,
        // rep.name, staff.name
        whereConditions.push(`(
          dr.caseid::text ILIKE $${paramIndex} OR
          CONCAT_WS(' ', dr.firstname, dr.middlename, dr.lastname) ILIKE $${paramIndex} OR
          CONCAT_WS(' ', r.firstname, r.middlename, r.lastname) ILIKE $${paramIndex} OR
          CONCAT_WS(' ', s."firstName", s."middleName", s."lastName") ILIKE $${paramIndex}
        )`);
        queryParams.push(`%${search}%`);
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
            SELECT COUNT(dr.caseid) as total
            ${fromAndJoins}
            ${whereClause}
          `;

          return await Promise.all([
            client.query(dataQuery, [
              ...queryParams,
              ...[limit, (page - 1) * limit],
            ]),
            client.query(countQuery, queryParams),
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
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
