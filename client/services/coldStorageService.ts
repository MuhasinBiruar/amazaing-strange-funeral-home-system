import {
  coldStorageSettingsSchema,
  getColdStorageResponseSchema,
  getColdStorageSummaryResponseSchema,
  type ColdStorageSettings,
  type CreateColdStorageQuery,
  type GetColdStorageQuery,
  type ReleaseColdStorageQuery,
} from 'shared';
import z from 'zod';
import { API } from './api';
import { toReadableError } from './utils/toReadableError';

/** Bodies in cold storage (or released ones), paginated. */
export async function getColdStorage({
  page,
  limit,
  sortBy,
  sortOrder,
  search,
  state,
  startDate,
  endDate,
  signal,
}: Omit<GetColdStorageQuery, 'startDate'> & {
  startDate?: string | undefined;
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  params.append('page', String(page));
  params.append('limit', String(limit));
  params.append('sortBy', sortBy);
  params.append('sortOrder', sortOrder);
  params.append('state', state);
  if (search) params.append('search', search);
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);

  const result = await API.get(`/coldstorage?${params}`, { signal });
  return getColdStorageResponseSchema.parse(result.data);
}

/** How full cold storage is, with the settings in force. */
export async function getColdStorageSummary(signal?: AbortSignal) {
  const result = await API.get('/coldstorage/summary', { signal });
  return getColdStorageSummaryResponseSchema.parse(result.data).data;
}

/** Places a case's body in cold storage. */
export async function placeInColdStorage(payload: CreateColdStorageQuery) {
  try {
    await API.post('/coldstorage', payload);
  } catch (error) {
    throw toReadableError(error, 'Could not place the body in cold storage.');
  }
}

/** Ends a stay: claimed, turned over to the LGU, or buried. */
export async function releaseFromColdStorage(
  storageid: number,
  payload: ReleaseColdStorageQuery,
) {
  try {
    await API.post(`/coldstorage/${storageid}/release`, payload);
  } catch (error) {
    throw toReadableError(error, 'Could not release the body.');
  }
}

export async function getColdStorageSettings(signal?: AbortSignal) {
  const result = await API.get('/settings/coldstorage', { signal });
  return z
    .object({ data: coldStorageSettingsSchema })
    .parse(result.data).data;
}

/** Saves the cold storage settings (admins only). */
export async function saveColdStorageSettings(settings: ColdStorageSettings) {
  try {
    await API.put('/settings/coldstorage', settings);
  } catch (error) {
    throw toReadableError(error, 'Could not save the settings.');
  }
}
