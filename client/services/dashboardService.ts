import { getDashboardOverviewResponseSchema } from 'shared';
import { API } from './api';

/** Module counts, recent actions, pending requests and upcoming dates. */
export async function getDashboardOverview(signal?: AbortSignal) {
  const result = await API.get('/dashboard', { signal });
  return getDashboardOverviewResponseSchema.parse(result.data).data;
}
