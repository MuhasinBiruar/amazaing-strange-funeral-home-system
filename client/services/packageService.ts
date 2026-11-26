import axios from 'axios';
import {
  getPackagesResponseSchema,
  packageWithCasketSchema,
  type CreatePackageQuery,
  type UpdatePackageQuery,
} from 'shared';
import { API } from './api';
import { extractErrorMessage } from './utils/extractErrorMessage';

/**
 * Fetches every service package.
 *
 * @remarks
 * Used by the new-contract panel's guided package picker, which narrows this
 * list down to a chosen package type before showing it.
 */
export async function getPackages(signal?: AbortSignal) {
  const result = await API.get('/packages', {
    withCredentials: true,
    signal,
  });

  return getPackagesResponseSchema.parse(result.data).data;
}

/** One package with its casket's details. */
export async function getPackage(packageid: number, signal?: AbortSignal) {
  const result = await API.get(`/packages/${packageid}`, { signal });
  return packageWithCasketSchema.parse(result.data.data);
}

/**
 * Creates a new service package.
 */
export async function createPackage(
  payload: CreatePackageQuery,
): Promise<{ packageid: number }> {
  try {
    const res = await API.post('/packages', payload);
    return res.data.data as { packageid: number };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));

    console.error('Error creating package:', error);
    throw error;
  }
}

/** Discontinues a package so it can't be picked for new contracts. */
export async function discontinuePackage(packageid: number, reason: string) {
  try {
    const res = await API.post(`/packages/${packageid}/discontinue`, {
      reason,
    });
    return packageWithCasketSchema.parse(res.data.data);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));
    throw error;
  }
}

/** Makes a discontinued package available for new contracts again. */
export async function reactivatePackage(packageid: number) {
  try {
    const res = await API.post(`/packages/${packageid}/reactivate`);
    return packageWithCasketSchema.parse(res.data.data);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));
    throw error;
  }
}

export async function updatePackage(
  packageid: number,
  payload: UpdatePackageQuery,
) {
  try {
    const res = await API.patch(`/packages/${packageid}`, payload);
    return packageWithCasketSchema.parse(res.data.data);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data?.error?.message)
      throw new Error(extractErrorMessage(error.response.data));
    throw error;
  }
}
