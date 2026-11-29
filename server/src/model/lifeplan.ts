import { withRepeatableRead } from '@/util/with-repeatable-read';
import type { GetLifeplansQuery, GetLifeplansQueryRow } from 'shared';
import { toExclusiveEndBound } from '@/util/date';
import { paymentStatusCondition } from '@/util/payment-status';

const SORT_COLUMNS: Record<keyof GetLifeplansQueryRow, string> = {
  planid: 'l.planid',
  plannumber: 'l.plannumber',
  planholdername: 'l.planholdername',
  totalamount: 'l.totalamount',
  use_benefits: 'l.use_benefits',
  expirydate: 'l.expirydate',
  caseid: 'l.caseid',
  deceased_name: 'deceased_name',
  representative_name: 'representative_name',
  companyid: 'l.companyid',
  companyname: 'lc.companyname',
  contractid: 'c.contractid',
  contractamount: 'c.totalamount',
  originalprice: 'CASE WHEN l.use_benefits = false THEN p.price END',
  totalamountpaid: 'COALESCE(t.totalpaid, 0)',
  totaldeductions: 'COALESCE(od.totaldeductions, 0)',
  remainingbalance:
    'c.totalamount - COALESCE(t.totalpaid, 0)',
  datecreated: 'dr.datecreated',
  servicestatus: 'dr.servicestatus',
};

export const getLifeplans = async ({
  page,
  limit,
  search,
  companyid,
  status,
  paymentstatus,
  use_benefits,
  startDate,
  endDate,
  sortBy,
  sortOrder,
}: GetLifeplansQuery) => {
  const selectClause = `
    SELECT 
      l.planid,
      l.plannumber,
      l.planholdername,
      l.totalamount,
      l.use_benefits,
      l.expirydate,
      CASE WHEN l.use_benefits = false THEN p.price END::float8 AS originalprice,
      l.caseid,
      CONCAT_WS(' ', NULLIF(dr.firstname, ''), NULLIF(dr.middlename, ''), NULLIF(dr.lastname, '')) AS deceased_name,
      CONCAT_WS(' ', NULLIF(r.firstname, ''), NULLIF(r.middlename, ''), NULLIF(r.lastname, '')) AS representative_name,
      l.companyid,
      lc.companyname,
      c.contractid,
      c.totalamount::float8 AS contractamount,
      COALESCE(t.totalpaid, 0)::float8 AS totalamountpaid,
      COALESCE(od.totaldeductions, 0)::float8 AS totaldeductions,
      CASE WHEN c.totalamount IS NULL THEN NULL
        ELSE GREATEST(c.totalamount - COALESCE(t.totalpaid, 0), 0)
      END::float8 AS remainingbalance,
      dr.datecreated,
      dr.servicestatus
  `;

  const fromAndJoins = `
    FROM public.lifeplan l
    LEFT JOIN public.deceasedrecord dr ON l.caseid = dr.caseid
    LEFT JOIN public.representative r ON dr.representedby = r.representativeid
    LEFT JOIN public.lifeplancompany lc ON l.companyid = lc.companyid
    LEFT JOIN public.contract c ON l.caseid = c.caseid
    LEFT JOIN public.package p ON c.packageid = p.packageid
    LEFT JOIN (
      SELECT caseid,
        COALESCE(SUM(amount) FILTER (
          WHERE transactionstatus = 'completed' AND paymentcategory <> 'Refund'
        ), 0)
        - COALESCE(SUM(amount) FILTER (
          WHERE transactionstatus = 'completed' AND paymentcategory = 'Refund'
        ), 0) AS totalpaid
      FROM public.transaction
      GROUP BY caseid
    ) t ON l.caseid = t.caseid
    LEFT JOIN (
      SELECT t2.caseid,
        COALESCE(SUM(
          COALESCE(o.pwd_discount, 0) + COALESCE(o.withholding_tax, 0)
        ), 0) AS totaldeductions
      FROM public.officialreceipt o
      JOIN public.transaction t2 ON t2.transactionid = o.transactionid
      GROUP BY t2.caseid
    ) od ON l.caseid = od.caseid
  `;

  // Start building `whereClause`
  const whereConditions: string[] = [];
  const queryParams: unknown[] = [];
  let paramIndex = 1;

  if (companyid !== undefined) {
    whereConditions.push(`l.companyid = $${paramIndex}`);
    queryParams.push(companyid);
    paramIndex++;
  }

  if (search) {
    // Searches through: lifeplan.plannumber, lifeplan.planholdername,
    // deceasedrecord.name, representative.name, lifeplancompany.companyname
    whereConditions.push(`(
      l.plannumber ILIKE $${paramIndex} OR
      l.planholdername ILIKE $${paramIndex} OR
      CONCAT_WS(' ', dr.firstname, dr.middlename, dr.lastname) ILIKE $${paramIndex} OR
      CONCAT_WS(' ', r.firstname, r.middlename, r.lastname) ILIKE $${paramIndex} OR
      lc.companyname ILIKE $${paramIndex}
    )`);
    queryParams.push(`%${search}%`);
    paramIndex++;
  }

  if (status) {
    whereConditions.push(`dr.servicestatus = $${paramIndex}`);
    queryParams.push(status);
    paramIndex++;
  }

  if (use_benefits !== undefined) {
    // A NULL `use_benefits` is treated as using the benefits, as elsewhere.
    whereConditions.push(`COALESCE(l.use_benefits, true) = $${paramIndex}`);
    queryParams.push(use_benefits);
    paramIndex++;
  }

  if (paymentstatus) {
    whereConditions.push(
      paymentStatusCondition(
        paymentstatus,
        'c.totalamount',
        'COALESCE(t.totalpaid, 0)',
      ),
    );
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
    whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';
  // Finish building `whereClause`

  const orderByClause = `ORDER BY
    ${SORT_COLUMNS[sortBy]} ${sortOrder === 'desc' ? 'DESC' : 'ASC'} NULLS LAST`;
  const paginationClause = `LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;

  const [dataResult, countResult] = await withRepeatableRead(async (client) => {
    const dataQuery = `
      ${selectClause}
      ${fromAndJoins}
      ${whereClause}
      ${orderByClause}
      ${paginationClause}
    `;

    const countQuery = `
      SELECT COUNT(l.planid) as total
      ${fromAndJoins}
      ${whereClause}
    `;

    return await Promise.all([
      client.query<GetLifeplansQueryRow>(dataQuery, [
        ...queryParams,
        ...[limit, (page - 1) * limit],
      ]),
      client.query<{ total: string }>(countQuery, queryParams),
    ]);
  });

  return {
    dataResult,
    countResult,
  };
};
