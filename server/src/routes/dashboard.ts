import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type {
  DashboardOverview,
  DashboardPending,
  DashboardSummary,
  DashboardUpcoming,
} from 'shared';
import pool from '@/db';
import requireAuth from '@/middleware/require-auth';
import { SERVICE_STATUS_TIMEZONE } from '@/lib/service-status';
import { getColdStorageSettings } from '@/lib/settings';

const router = Router();

/** Days ahead the "Upcoming" list looks. */
const UPCOMING_DAYS = 30;
/** Most items listed per kind of pending request. */
const PENDING_PER_KIND = 5;
/** Recent actions shown. */
const RECENT_ACTIONS = 8;

const NAME_SQL = `CONCAT_WS(' ', NULLIF(dr.firstname, ''), NULLIF(dr.middlename, ''), NULLIF(dr.lastname, ''))`;
const TODAY_SQL = 'timezone($1::text, now())::date';

const caseLink = (caseid: number) =>
  `/dashboard/case-management?caseid=${caseid}`;

async function getSummary(): Promise<DashboardSummary> {
  const settings = await getColdStorageSettings();
  const result = await pool.query<Omit<DashboardSummary, 'coldStorageCapacity'>>(
    `SELECT
       (SELECT COUNT(*)::int FROM deceasedrecord
         WHERE servicestatus <> 'completed') AS "openCases",
       (SELECT COUNT(*)::int FROM deceasedrecord
         WHERE datecreated >= date_trunc('month', ${TODAY_SQL})) AS "newCasesThisMonth",
       (SELECT COUNT(*)::int FROM document
         WHERE filename IS NOT NULL AND verificationstatus = 'pending') AS "documentsToVerify",
       (SELECT COUNT(*)::int FROM contract
         WHERE physicalsigneddate IS NULL) AS "unsignedContracts",
       (SELECT COUNT(*)::int FROM casketinventory
         WHERE currentstock <= minimumthreshold) AS "lowStockCaskets",
       COALESCE((SELECT currentstock FROM formalininventory
         ORDER BY date DESC, formalinid DESC LIMIT 1), 0)::float8 AS "formalinStock",
       COALESCE((SELECT minimumthreshold FROM formalininventory
         ORDER BY date DESC, formalinid DESC LIMIT 1), 0)::float8 AS "formalinMinimum",
       (SELECT COUNT(*)::int FROM inventoryaudit
         WHERE hasdiscrepancy) AS "unresolvedDiscrepancies",
       (SELECT COALESCE(SUM(GREATEST(c.totalamount - COALESCE(p.paid, 0), 0)), 0)::float8
          FROM contract c
          JOIN deceasedrecord dr ON dr.caseid = c.caseid
          LEFT JOIN lifeplan lp ON lp.caseid = c.caseid
          LEFT JOIN (
            SELECT caseid, SUM(
              CASE WHEN paymentcategory = 'Refund' THEN -amount ELSE amount END
            ) AS paid
            FROM transaction WHERE transactionstatus = 'completed'
            GROUP BY caseid
          ) p ON p.caseid = c.caseid
          WHERE dr.plantype = 'Direct'
             OR (dr.plantype = 'Life' AND lp.use_benefits = false)
       ) AS "outstandingBalance",
       (SELECT COUNT(*)::int FROM lgucase
         WHERE reimbursementstatus IN ('pending', 'approved')) AS "pendingReimbursements",
       (SELECT COALESCE(SUM(reimbursementamount), 0)::float8 FROM lgucase
         WHERE reimbursementstatus IN ('pending', 'approved')) AS "pendingReimbursementAmount",
       (SELECT COUNT(*)::int FROM coldstorage
         WHERE enddate IS NULL) AS "coldStorageOccupied"`,
    [SERVICE_STATUS_TIMEZONE],
  );
  return { ...result.rows[0], coldStorageCapacity: settings.capacity };
}

async function getRecentActions(staffid: string, isAdmin: boolean) {
  const result = await pool.query(
    `SELECT auditlogid, action, actiondate
     FROM auditlog
     WHERE $1::boolean OR staffid = $2
     ORDER BY actiondate DESC, auditlogid DESC
     LIMIT $3`,
    [isAdmin, staffid, RECENT_ACTIONS],
  );
  return result.rows;
}

async function getPending(): Promise<DashboardPending[]> {
  const [documents, reimbursements, discrepancies, unsigned] =
    await Promise.all([
      pool.query<{ caseid: number; name: string; documenttype: string; uploaddate: Date }>(
        `SELECT d.caseid, ${NAME_SQL} AS name, d.documenttype, d.uploaddate
         FROM document d
         JOIN deceasedrecord dr ON dr.caseid = d.caseid
         WHERE d.filename IS NOT NULL AND d.verificationstatus = 'pending'
         ORDER BY d.uploaddate, d.documentid
         LIMIT $1`,
        [PENDING_PER_KIND],
      ),
      pool.query<{
        name: string;
        reimbursementstatus: string;
        reimbursementamount: number;
        lguname: string | null;
        expectedreleasedate: Date | null;
      }>(
        `SELECT ${NAME_SQL} AS name, lc.reimbursementstatus,
                lc.reimbursementamount, l.lguname, lc.expectedreleasedate
         FROM lgucase lc
         JOIN deceasedrecord dr ON dr.caseid = lc.caseid
         LEFT JOIN lgu l ON l.lguid = lc.lguid
         WHERE lc.reimbursementstatus IN ('pending', 'approved')
         ORDER BY lc.expectedreleasedate NULLS LAST, dr.datecreated
         LIMIT $1`,
        [PENDING_PER_KIND],
      ),
      pool.query<{ target: string; auditdate: Date }>(
        `SELECT
           CASE WHEN ia.formalinid IS NOT NULL THEN 'Formalin stock'
             ELSE CONCAT('Casket: ', ci.caskettype) END AS target,
           ia.auditdate
         FROM inventoryaudit ia
         LEFT JOIN casketinventory ci ON ci.casketid = ia.casketid
         WHERE ia.hasdiscrepancy
         ORDER BY ia.auditdate
         LIMIT $1`,
        [PENDING_PER_KIND],
      ),
      pool.query<{ caseid: number; name: string; signeddate: Date }>(
        `SELECT c.caseid, ${NAME_SQL} AS name, c.signeddate
         FROM contract c
         JOIN deceasedrecord dr ON dr.caseid = c.caseid
         WHERE c.physicalsigneddate IS NULL
         ORDER BY c.signeddate, c.contractid
         LIMIT $1`,
        [PENDING_PER_KIND],
      ),
    ]);

  const peso = (n: number) =>
    `₱${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return [
    ...documents.rows.map(
      (r): DashboardPending => ({
        kind: 'document',
        title: `Verify ${r.documenttype}`,
        detail: r.name,
        date: r.uploaddate,
        link: caseLink(r.caseid),
      }),
    ),
    ...reimbursements.rows.map(
      (r): DashboardPending => ({
        kind: 'reimbursement',
        title: `LGU reimbursement ${r.reimbursementstatus}`,
        detail: `${r.name}${r.lguname ? ` · ${r.lguname}` : ''} · ${peso(r.reimbursementamount)}`,
        date: r.expectedreleasedate,
        link: `/dashboard/financials?tab=lgu&search=${encodeURIComponent(r.name)}`,
      }),
    ),
    ...discrepancies.rows.map(
      (r): DashboardPending => ({
        kind: 'discrepancy',
        title: 'Resolve inventory discrepancy',
        detail: r.target,
        date: r.auditdate,
        link: '/dashboard/inventory?tab=audit',
      }),
    ),
    ...unsigned.rows.map(
      (r): DashboardPending => ({
        kind: 'unsigned_contract',
        title: 'Physical contract not yet signed',
        detail: r.name,
        date: r.signeddate,
        link: caseLink(r.caseid),
      }),
    ),
  ];
}

async function getUpcoming(): Promise<DashboardUpcoming[]> {
  const result = await pool.query<DashboardUpcoming>(
    `SELECT * FROM (
       SELECT 'burial' AS kind, c.burialdatedeadline AS date,
              'Burial deadline' AS title, ${NAME_SQL} AS detail,
              '/dashboard/case-management?caseid=' || dr.caseid AS link,
              c.burialdatedeadline < ${TODAY_SQL} AS overdue
       FROM contract c
       JOIN deceasedrecord dr ON dr.caseid = c.caseid
       LEFT JOIN burialrecord br ON br.caseid = c.caseid
       WHERE dr.servicestatus <> 'completed'
         AND br.burialid IS NULL
         AND c.burialdatedeadline <= ${TODAY_SQL} + $2::int

       UNION ALL

       SELECT 'lgu_release', lc.expectedreleasedate,
              'Expected LGU reimbursement',
              ${NAME_SQL} || COALESCE(' · ' || l.lguname, ''),
              '/dashboard/financials?tab=lgu&search=' || ${NAME_SQL},
              lc.expectedreleasedate < ${TODAY_SQL}
       FROM lgucase lc
       JOIN deceasedrecord dr ON dr.caseid = lc.caseid
       LEFT JOIN lgu l ON l.lguid = lc.lguid
       WHERE lc.reimbursementstatus IN ('pending', 'approved')
         AND lc.expectedreleasedate IS NOT NULL
         AND lc.expectedreleasedate <= ${TODAY_SQL} + $2::int

       UNION ALL

       SELECT 'cold_storage', cs.turnoverdeadline,
              'Cold storage: turn over to the LGU',
              ${NAME_SQL},
              '/dashboard/special-cases?tab=coldstorage',
              cs.turnoverdeadline < ${TODAY_SQL}
       FROM coldstorage cs
       JOIN deceasedrecord dr ON dr.caseid = cs.caseid
       WHERE cs.enddate IS NULL
         AND cs.turnoverdeadline <= ${TODAY_SQL} + $2::int
     ) upcoming
     ORDER BY date, kind
     LIMIT 25`,
    [SERVICE_STATUS_TIMEZONE, UPCOMING_DAYS],
  );
  return result.rows;
}

/**
 * Everything the home page shows: module counts, recent actions, requests
 * waiting on staff, and dated events for the next 30 days (plus overdue).
 */
router.get(
  '/',
  requireAuth,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const { id, role } = res.locals.session.user;
      const isAdmin = role === 'admin' || role === 'superadmin';

      const [summary, recentActions, pending, upcoming] = await Promise.all([
        getSummary(),
        getRecentActions(id, isAdmin),
        getPending(),
        getUpcoming(),
      ]);

      res.json({
        data: { summary, recentActions, pending, upcoming },
      } satisfies { data: DashboardOverview });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
