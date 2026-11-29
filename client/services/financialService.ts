import {
  createTransactionResponseSchema,
  getDirectPlansResponseSchema,
  getDirectTransactionsResponseSchema,
  getFinancialDetailsResponseSchema,
  getFinancialSummaryResponseSchema,
  getOfficialReceiptsResponseSchema,
  type CreateOfficialReceiptFromHistoryQuery,
  type CreateLguCaseQuery,
  type CreateTransactionQuery,
  type GetDirectPlansQuery,
  type GetFinancialSummaryQuery,
} from 'shared';
import { API } from './api';
import axios from 'axios';
import { extractErrorMessage } from './utils/extractErrorMessage';

export async function getDirectPlans({
  page,
  limit,
  sortBy,
  sortOrder,
  search,
  status,
  paymentstatus,
  startDate,
  endDate,
  signal,
}: Omit<GetDirectPlansQuery, 'startDate'> & {
  startDate?: string | undefined;
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  params.append('page', String(page));
  params.append('limit', String(limit));
  params.append('sortBy', sortBy);
  params.append('sortOrder', sortOrder);
  if (search) params.append('search', search);
  if (status) params.append('status', status);
  if (paymentstatus) params.append('paymentstatus', paymentstatus);
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);

  const result = await API.get(`/financial/direct?${params}`, {
    withCredentials: true,
    signal,
  });
  return getDirectPlansResponseSchema.parse(result.data);
}

export async function getFinancialSummary({
  unit = 'month',
  interval,
  startDate,
  endDate,
  caseid,
  signal,
}: Omit<GetFinancialSummaryQuery, 'interval' | 'startDate'> & {
  interval?: number;
  startDate?: string;
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  params.append('unit', unit);
  if (interval) params.append('interval', String(interval));
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);
  if (caseid !== undefined) params.append('caseid', String(caseid));

  const result = await API.get(`/financial/summary?${params}`, {
    withCredentials: true,
    signal,
  });
  return getFinancialSummaryResponseSchema.parse(result.data);
}

export async function getDirectTransactions(
  caseid: number,
  signal?: AbortSignal,
) {
  const result = await API.get(`/financial/direct/${caseid}/transactions`, {
    withCredentials: true,
    signal,
  });
  return getDirectTransactionsResponseSchema.parse(result.data);
}

export async function createDirectTransaction(
  caseid: number,
  payload: CreateTransactionQuery,
) {
  try {
    const result = await API.post(
      `/financial/direct/${caseid}/transactions`,
      payload,
      { withCredentials: true },
    );
    return createTransactionResponseSchema.parse(result.data).data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));

    console.error('Error recording transaction:', error);
    throw error;
  }
}

export async function createLguCase(payload: CreateLguCaseQuery) {
  try {
    await API.post('/lgucases', payload);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));

    console.error('Error creating lgu case:', error);
    throw error;
  }
}

export async function getFinancialDetails(
  startDate: string,
  endDate: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ startDate, endDate });
  const result = await API.get(`/financial/details?${params}`, {
    withCredentials: true,
    signal,
  });
  return getFinancialDetailsResponseSchema.parse(result.data);
}

export async function getOfficialReceipts(
  caseid: number,
  signal?: AbortSignal,
) {
  const result = await API.get(
    `/financial/direct/${caseid}/official-receipts`,
    { withCredentials: true, signal },
  );
  return getOfficialReceiptsResponseSchema.parse(result.data);
}

export async function createOfficialReceiptFromHistory(
  caseid: number,
  payload: CreateOfficialReceiptFromHistoryQuery,
) {
  try {
    const result = await API.post(
      `/financial/direct/${caseid}/official-receipts`,
      payload,
      { withCredentials: true },
    );
    return getOfficialReceiptsResponseSchema.parse({
      data: [result.data.data],
    }).data[0];
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));
    throw error;
  }
}

/** Voids a receipt (admins only). Payments and the balance don't change. */
export async function voidOfficialReceipt(
  caseid: number,
  orid: number,
  reason: string,
) {
  try {
    const result = await API.post(
      `/financial/direct/${caseid}/official-receipts/${orid}/void`,
      { reason },
      { withCredentials: true },
    );
    return getOfficialReceiptsResponseSchema.parse({
      data: [result.data.data],
    }).data[0];
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));
    throw error;
  }
}
