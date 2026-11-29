import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import pool from '@/db';
import validate from '@/middleware/validate';
import validateParams from '@/middleware/validate-params';
import requireAuth from '@/middleware/require-auth';
import { NotFoundError } from '@/errors';
import { withRepeatableRead } from '@/util/with-repeatable-read';
import { toExclusiveEndBound } from '@/util/date';
import {
  createCasketDeliveryBatchQuerySchema,
  createCasketDeliveryQuerySchema,
  getCasketDeliveriesQuerySchema,
  type CasketDelivery,
  type CreateCasketDeliveryBatchQuery,
  type CreateCasketDeliveryQuery,
} from 'shared';
import { idParamSchema, type IdParam } from 'shared/utils';
import { withTransaction } from '@/util/with-transaction';
import {
  notifyExpenseRecorded,
  triggerNotificationSweep,
} from '@/lib/notifications';

const router = Router();

const SORT_COLUMNS: Record<keyof CasketDelivery, string> = {
  deliveryid: 'cd.deliveryid',
  quantityreceived: 'cd.quantityreceived',
  deliverydate: 'cd.deliverydate',
  casketid: 'cd.casketid',
  totalamountpaid: 'cd.totalamountpaid',
  caskettype: 'ci.caskettype',
  caskettier: 'ci.caskettier',
  unitcost: 'unitcost',
  referenceno: 'cd.referenceno',
};

/**
 * `casketdelivery` only stores `casketid`, so the casket's type and tier come
 * from `casketinventory` (`casketid` is nullable, hence the `LEFT JOIN`).
 */
const SELECT_CASKET_DELIVERY = `
  SELECT
    cd.deliveryid,
    cd.quantityreceived,
    cd.deliverydate,
    cd.casketid,
    cd.totalamountpaid,
    ci.caskettype,
    ci.caskettier,
    cd.totalamountpaid / NULLIF(cd.quantityreceived, 0) AS unitcost,
    cd.referenceno
  FROM public.casketdelivery cd
  LEFT JOIN public.casketinventory ci ON ci.casketid = cd.casketid
` as const;

/**
 * Sample URLs
 * `http://localhost:4000/deliveries/casket`
 * `http://localhost:4000/deliveries/casket?search=Mahogany`
 * `http://localhost:4000/deliveries/casket?tier=High%20End`
 * `http://localhost:4000/deliveries/casket?startDate=2026-01-01&endDate=2026-12-31`
 * `http://localhost:4000/deliveries/casket?sortBy=totalamountpaid&sortOrder=asc&page=1&limit=20`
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
        tier,
        startDate,
        endDate,
        sortBy,
        sortOrder,
      } = getCasketDeliveriesQuerySchema.parse(req.query);

      // Start building `whereClause`
      const whereConditions: string[] = [];
      const queryParams: unknown[] = [];
      let paramIndex = 1;

      if (search) {
        // Searches through: casketinventory.caskettype, casketinventory.caskettier
        whereConditions.push(
          `(ci.caskettype ILIKE $${paramIndex} OR ci.caskettier ILIKE $${paramIndex})`,
        );
        queryParams.push(`%${search}%`);
        paramIndex++;
      }

      if (tier) {
        whereConditions.push(`ci.caskettier = $${paramIndex}`);
        queryParams.push(tier);
        paramIndex++;
      }

      if (startDate) {
        whereConditions.push(`cd.deliverydate >= $${paramIndex}`);
        queryParams.push(startDate);
        paramIndex++;
      }

      if (endDate) {
        whereConditions.push(`cd.deliverydate < $${paramIndex}`);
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
            ${SELECT_CASKET_DELIVERY}
            ${whereClause}
            ${orderByClause}, cd.deliveryid DESC
            ${paginationClause}
          `;

          const countQuery = `
            SELECT COUNT(*) as total
            FROM public.casketdelivery cd
            LEFT JOIN public.casketinventory ci ON ci.casketid = cd.casketid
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

router.get(
  '/:id',
  requireAuth,
  validateParams(idParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as IdParam;
      const result = await pool.query(
        `${SELECT_CASKET_DELIVERY} WHERE cd.deliveryid = $1`,
        [id],
      );
      if (result.rows.length === 0) throw new NotFoundError();

      res.json({ data: result.rows[0] });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Records a casket delivery and increments that casket's stock by the
 * quantity received, in one transaction.
 *
 * @remarks
 * Responds with a `warning` when the casket is still at or below its minimum
 * threshold even after the delivery.
 */
router.post(
  '/',
  requireAuth,
  validate(createCasketDeliveryQuerySchema),
  async (
    req: Request<{}, {}, CreateCasketDeliveryQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const parsed = req.body;

      const { delivery, warning } = await withTransaction(async (client) => {
        const casketResult = await client.query(
          `UPDATE casketinventory SET currentstock = currentstock + $1
           WHERE casketid = $2
           RETURNING caskettype, currentstock, minimumthreshold`,
          [parsed.quantityreceived, parsed.casketid],
        );
        if (casketResult.rows.length === 0) {
          throw new NotFoundError('Referenced casket does not exist.');
        }

        const casket = casketResult.rows[0];
        const warning =
          casket.currentstock <= casket.minimumthreshold
            ? `${casket.caskettype} is still at or below its minimum threshold (${casket.currentstock} in stock, minimum ${casket.minimumthreshold}).`
            : null;

        const insertResult = await client.query(
          `
          INSERT INTO casketdelivery (
            quantityreceived,
            deliverydate,
            casketid,
            totalamountpaid,
            recordedby
          ) VALUES ($1, $2, $3, $4, $5) RETURNING deliveryid;`,
          [
            parsed.quantityreceived,
            parsed.deliverydate,
            parsed.casketid,
            parsed.totalamountpaid,
            res.locals.session.user.id,
          ],
        );

        const deliveryResult = await client.query(
          `${SELECT_CASKET_DELIVERY} WHERE cd.deliveryid = $1`,
          [insertResult.rows[0].deliveryid],
        );

        return { delivery: deliveryResult.rows[0], warning };
      });

      triggerNotificationSweep();
      void notifyExpenseRecorded({
        source: 'casket',
        id: delivery.deliveryid,
        description: `Casket delivery: ${parsed.quantityreceived}x ${delivery.caskettype}`,
        amount: parsed.totalamountpaid,
        recordedby_name: res.locals.session.user.name,
      });

      res.locals.auditAction = `${res.locals.session.user.name} recorded a casket delivery: ${parsed.quantityreceived}x ${delivery.caskettype}`;

      res.status(201).json({
        data: delivery,
        warning,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Records one supplier delivery of several caskets: each line restocks its
 * casket and is saved as its own delivery row (sharing the date and reference
 * number), all in one transaction, so either every line is saved or none.
 *
 * @remarks
 * Responds with one `warnings` entry per casket still at or below its
 * minimum threshold after the delivery.
 */
router.post(
  '/batch',
  requireAuth,
  validate(createCasketDeliveryBatchQuerySchema),
  async (
    req: Request<{}, {}, CreateCasketDeliveryBatchQuery>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { deliverydate, referenceno, items } = req.body;
      const staffid = res.locals.session.user.id;

      const { deliveries, warnings } = await withTransaction(
        async (client) => {
          const deliveries: CasketDelivery[] = [];
          const warnings: string[] = [];

          for (const item of items) {
            const casketResult = await client.query(
              `UPDATE casketinventory SET currentstock = currentstock + $1
               WHERE casketid = $2
               RETURNING caskettype, currentstock, minimumthreshold`,
              [item.quantityreceived, item.casketid],
            );
            if (casketResult.rows.length === 0)
              throw new NotFoundError(
                'One of the selected caskets no longer exists.',
              );

            const casket = casketResult.rows[0];
            if (casket.currentstock <= casket.minimumthreshold)
              warnings.push(
                `${casket.caskettype} is still at or below its minimum threshold (${casket.currentstock} in stock, minimum ${casket.minimumthreshold}).`,
              );

            const insertResult = await client.query(
              `INSERT INTO casketdelivery (
                 quantityreceived, deliverydate, casketid, totalamountpaid,
                 recordedby, referenceno
               ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING deliveryid`,
              [
                item.quantityreceived,
                deliverydate,
                item.casketid,
                item.totalamountpaid,
                staffid,
                referenceno || null,
              ],
            );

            const deliveryResult = await client.query<CasketDelivery>(
              `${SELECT_CASKET_DELIVERY} WHERE cd.deliveryid = $1`,
              [insertResult.rows[0].deliveryid],
            );
            deliveries.push(deliveryResult.rows[0]);
          }

          return { deliveries, warnings };
        },
      );

      triggerNotificationSweep();
      for (const delivery of deliveries) {
        void notifyExpenseRecorded({
          source: 'casket',
          id: delivery.deliveryid,
          description: `Casket delivery: ${delivery.quantityreceived}x ${delivery.caskettype}`,
          amount: delivery.totalamountpaid,
          recordedby_name: res.locals.session.user.name,
        });
      }

      const lines = deliveries
        .map((d) => `${d.quantityreceived}x ${d.caskettype}`)
        .join(', ');
      res.locals.auditAction = `${res.locals.session.user.name} recorded a casket delivery${referenceno ? ` (ref. ${referenceno})` : ''}: ${lines}`;

      res.status(201).json({ data: deliveries, warnings });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
