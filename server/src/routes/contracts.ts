import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import pool from '@/db';
import requireAuth from '@/middleware/require-auth';
import { NotFoundError, BadRequestError, ConflictError } from '@/errors';
import validate from '@/middleware/validate';
import { getDeceasedName } from '@/util/audit-log';
import type { PoolClient } from 'pg';
import {
  createContractAmendmentQuerySchema,
  createContractQuerySchema,
  updateContractQuerySchema,
  type CreateContractAmendmentQuery,
  type CreateContractQuery,
  type UpdateContractQuery,
} from 'shared';
import { idParamSchema, type IdParam } from 'shared/utils';
import validateParams from '@/middleware/validate-params';
import { withTransaction } from '@/util/with-transaction';
import { triggerNotificationSweep } from '@/lib/notifications';
import { refreshServiceStatuses } from '@/lib/service-status';

const router = Router();

router.get('/', requireAuth, async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT * from contract');

    res.json({
      data: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      'SELECT * FROM contract WHERE contractid = $1',
      [id],
    );

    if (result.rows.length === 0) throw new NotFoundError();

    res.json({
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Creates a contract and, if its package has a casket linked, decrements
 * that casket's stock by one - assigning a package to a case consumes one
 * physical casket.
 */
router.post(
  '/',
  requireAuth,
  validate(createContractQuerySchema),
  async (
    req: Request<{}, {}, CreateContractQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const parsed = req.body;

      const { contract, casketWarning } = await withTransaction(
        async (client) => {
          const packageResult = await client.query(
            'SELECT casketid, price, discontinuedat FROM package WHERE packageid = $1',
            [parsed.packageid],
          );
          if (packageResult.rows.length === 0) {
            throw new NotFoundError('Referenced package does not exist.');
          }
          if (packageResult.rows[0].discontinuedat !== null) {
            throw new ConflictError(
              'This package has been discontinued. Choose another package.',
            );
          }
          const casketid: number | null = packageResult.rows[0].casketid;
          const packagePrice = Number(packageResult.rows[0].price);

          const lifeplanResult = await client.query<{
            totalamount: string;
            use_benefits: boolean;
          }>(
            'SELECT totalamount::text, use_benefits FROM lifeplan WHERE caseid = $1',
            [parsed.caseid],
          );
          if (lifeplanResult.rows.length > 0 && parsed.useLifeplanAmount) {
            const lifeplan = lifeplanResult.rows[0];
            const expectedAmount = Math.max(
              0,
              packagePrice - Number(lifeplan.totalamount),
            );
            if (
              (lifeplan.use_benefits &&
                packagePrice !== Number(lifeplan.totalamount)) ||
              (!lifeplan.use_benefits &&
                packagePrice <= Number(lifeplan.totalamount))
            ) {
              throw new BadRequestError(
                lifeplan.use_benefits
                  ? 'This life-plan package must match the plan amount.'
                  : 'This upgraded package must cost more than the life-plan amount.',
              );
            }
            if (Number(parsed.totalamount) !== expectedAmount) {
              throw new BadRequestError(
                'The contract additional amount does not match the package and life-plan amounts.',
              );
            }
          }

          let casketWarning: string | null = null;

          if (casketid !== null) {
            const casketResult = await client.query(
              `SELECT caskettype, currentstock, minimumthreshold
             FROM casketinventory WHERE casketid = $1 FOR UPDATE`,
              [casketid],
            );
            if (casketResult.rows.length === 0) {
              throw new NotFoundError('Referenced casket does not exist.');
            }

            const casket = casketResult.rows[0];
            if (casket.currentstock <= 0) {
              throw new BadRequestError(
                `No stock remaining for ${casket.caskettype}.`,
              );
            }

            const decremented = await client.query(
              `UPDATE casketinventory SET currentstock = currentstock - 1
             WHERE casketid = $1 RETURNING currentstock`,
              [casketid],
            );
            const newStock: number = decremented.rows[0].currentstock;

            if (newStock <= casket.minimumthreshold) {
              casketWarning = `Stock for ${casket.caskettype} has reached the minimum threshold (${newStock} remaining).`;
            }
          }

          const contractResult = await client.query(
            `
          INSERT INTO contract (
            signeddate,
            burialdatedeadline,
            totalamount,
            embalmingperiod,
            inclusions,
            caseid,
            packageid
          ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING contractid;`,
            [
              parsed.signeddate,
              parsed.burialdatedeadline,
              parsed.totalamount,
              parsed.embalmingperiod,
              parsed.inclusions,
              parsed.caseid,
              parsed.packageid,
            ],
          );

          await client.query(
            `UPDATE public.deceasedrecord
             SET servicestatus = 'active'
             WHERE caseid = $1`,
            [parsed.caseid],
          );

          return { contract: contractResult.rows[0], casketWarning };
        },
      );

      triggerNotificationSweep();

      const deceasedName = await getDeceasedName(parsed.caseid);
      res.locals.auditAction = `${res.locals.session.user.name} created a new contract for ${deceasedName}`;

      res.status(201).json({
        data: contract,
        casketWarning,
      });
    } catch (error) {
      next(error);
    }
  },
);

/** `yyyy-mm-dd` of a date column read as UTC (see `src/db.ts`). */
const toIsoDate = (value: Date | null) =>
  value ? value.toISOString().slice(0, 10) : null;

/** Adds one line to a contract's change history. */
async function recordAmendment(
  client: PoolClient,
  amendment: {
    contractid: number;
    description: string;
    amountchange: number;
    previoustotal: number;
    newtotal: number;
    createdby: string;
  },
) {
  await client.query(
    `INSERT INTO contractamendment
       (contractid, description, amountchange, previoustotal, newtotal, createdby)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      amendment.contractid,
      amendment.description,
      amendment.amountchange,
      amendment.previoustotal,
      amendment.newtotal,
      amendment.createdby,
    ],
  );
}

/**
 * Changes a contract's burial deadline and its physical copy's signing date
 * and filing location. Each change is added to the contract's change history.
 * The service status depends on the deadline (e.g. a paid Direct case
 * completes once its deadline passes), so it's recalculated straight away.
 */
router.patch(
  '/:id',
  requireAuth,
  validateParams(idParamSchema),
  validate(updateContractQuerySchema),
  async (
    req: Request<IdParam, {}, UpdateContractQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { burialdatedeadline, physicalsigneddate, physicalcopylocation } =
        req.body;
      const staffid = res.locals.session.user.id;

      const { contract, changes } = await withTransaction(async (client) => {
        const current = await client.query<{
          caseid: number;
          signeddate: Date;
          burialdatedeadline: Date;
          physicalsigneddate: Date | null;
          physicalcopylocation: string | null;
          totalamount: number;
        }>(
          `SELECT caseid, signeddate, burialdatedeadline, physicalsigneddate,
                  physicalcopylocation, totalamount
           FROM contract WHERE contractid = $1
           FOR UPDATE`,
          [req.params.id],
        );
        if (current.rows.length === 0)
          throw new NotFoundError('Contract not found.');

        const before = current.rows[0];
        const signeddate = toIsoDate(before.signeddate)!;
        const total = Number(before.totalamount);
        const changes: string[] = [];

        // Dates are `yyyy-mm-dd`, so they compare as strings.
        if (
          burialdatedeadline !== undefined &&
          burialdatedeadline !== toIsoDate(before.burialdatedeadline)
        ) {
          if (burialdatedeadline < signeddate)
            throw new BadRequestError(
              `The burial deadline can't be before the contract was signed (${signeddate}).`,
            );
          changes.push(
            `Burial deadline changed from ${toIsoDate(before.burialdatedeadline)} to ${burialdatedeadline}`,
          );
        }

        if (
          physicalsigneddate !== undefined &&
          physicalsigneddate !== toIsoDate(before.physicalsigneddate)
        ) {
          if (physicalsigneddate !== null && physicalsigneddate < signeddate)
            throw new BadRequestError(
              `The physical copy can't be signed before the contract was made (${signeddate}).`,
            );
          changes.push(
            physicalsigneddate === null
              ? 'Physical copy marked as not yet signed'
              : `Physical copy signed on ${physicalsigneddate}`,
          );
        }

        const location =
          physicalcopylocation === undefined
            ? undefined
            : physicalcopylocation || null;
        if (
          location !== undefined &&
          location !== before.physicalcopylocation
        ) {
          changes.push(
            location === null
              ? 'Physical copy filing location cleared'
              : `Physical copy filed at: ${location}`,
          );
        }

        const updated = await client.query(
          `UPDATE contract SET
             burialdatedeadline = COALESCE($1::date, burialdatedeadline),
             physicalsigneddate = CASE WHEN $2 THEN $3::date ELSE physicalsigneddate END,
             physicalcopylocation = CASE WHEN $4 THEN $5 ELSE physicalcopylocation END
           WHERE contractid = $6
           RETURNING *`,
          [
            burialdatedeadline ?? null,
            physicalsigneddate !== undefined,
            physicalsigneddate ?? null,
            location !== undefined,
            location ?? null,
            req.params.id,
          ],
        );

        for (const description of changes) {
          await recordAmendment(client, {
            contractid: Number(req.params.id),
            description,
            amountchange: 0,
            previoustotal: total,
            newtotal: total,
            createdby: staffid,
          });
        }

        await refreshServiceStatuses(client, before.caseid);

        return { contract: updated.rows[0], changes };
      });

      triggerNotificationSweep();

      if (changes.length > 0) {
        const deceasedName = await getDeceasedName(contract.caseid);
        res.locals.auditAction = `${res.locals.session.user.name} updated the contract for ${deceasedName}: ${changes.join('; ')}`;
      }

      res.json({ data: contract });
    } catch (error) {
      next(error);
    }
  },
);

/** A contract's change history, newest first. */
router.get(
  '/:id/amendments',
  requireAuth,
  validateParams(idParamSchema),
  async (req: Request<IdParam>, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query(
        `SELECT
           a.amendmentid, a.contractid, a.description,
           a.amountchange::float8 AS amountchange,
           a.previoustotal::float8 AS previoustotal,
           a.newtotal::float8 AS newtotal,
           NULLIF(CONCAT_WS(' ', NULLIF(s."firstName", ''), NULLIF(s."lastName", '')), '') AS createdby_name,
           a.createdat
         FROM contractamendment a
         LEFT JOIN staff s ON s.id = a.createdby
         WHERE a.contractid = $1
         ORDER BY a.createdat DESC, a.amendmentid DESC`,
        [req.params.id],
      );
      res.json({ data: result.rows });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Records a change or addition to the agreement. A non-zero `amountchange`
 * adjusts the contract total, which can't go below what's already been paid.
 */
router.post(
  '/:id/amendments',
  requireAuth,
  validateParams(idParamSchema),
  validate(createContractAmendmentQuerySchema),
  async (
    req: Request<IdParam, {}, CreateContractAmendmentQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { description, amountchange } = req.body;
      const contractid = Number(req.params.id);

      const { caseid, newtotal } = await withTransaction(async (client) => {
        const current = await client.query<{
          caseid: number;
          totalamount: number;
        }>(
          `SELECT caseid, totalamount FROM contract
           WHERE contractid = $1 FOR UPDATE`,
          [contractid],
        );
        if (current.rows.length === 0)
          throw new NotFoundError('Contract not found.');

        const { caseid } = current.rows[0];
        const previoustotal = Number(current.rows[0].totalamount);
        const newtotal = Math.round((previoustotal + amountchange) * 100) / 100;

        if (newtotal < 0)
          throw new BadRequestError("The contract total can't go below zero.");

        const paidResult = await client.query<{ paid: string }>(
          `SELECT COALESCE(SUM(
             CASE WHEN paymentcategory = 'Refund' THEN -amount ELSE amount END
           ), 0)::text AS paid
           FROM transaction
           WHERE caseid = $1 AND transactionstatus = 'completed'`,
          [caseid],
        );
        const paid = Number(paidResult.rows[0].paid);
        if (newtotal < paid)
          throw new BadRequestError(
            `The new total (${newtotal.toFixed(2)}) would be less than what's already been paid (${paid.toFixed(2)}).`,
          );

        if (amountchange !== 0)
          await client.query(
            'UPDATE contract SET totalamount = $1 WHERE contractid = $2',
            [newtotal, contractid],
          );

        await recordAmendment(client, {
          contractid,
          description,
          amountchange,
          previoustotal,
          newtotal,
          createdby: res.locals.session.user.id,
        });

        await refreshServiceStatuses(client, caseid);
        return { caseid, newtotal };
      });

      triggerNotificationSweep();

      const deceasedName = await getDeceasedName(caseid);
      const amountNote =
        amountchange === 0
          ? ''
          : ` (${amountchange > 0 ? '+' : ''}${amountchange.toFixed(2)}, new total ${newtotal.toFixed(2)})`;
      res.locals.auditAction = `${res.locals.session.user.name} amended the contract for ${deceasedName}: ${description}${amountNote}`;

      const updated = await pool.query(
        'SELECT * FROM contract WHERE contractid = $1',
        [contractid],
      );
      res.status(201).json({ data: updated.rows[0] });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
