import { getCasesResponseSchema, type GetCasesQuery } from 'shared';
import { API } from './api';

export async function getCases({
  page,
  limit,
  sortBy,
  sortOrder,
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
  signal,
}: Omit<GetCasesQuery, 'startDate'> & {
  startDate?: string | undefined;
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  params.append('page', String(page));
  params.append('limit', String(limit));
  params.append('sortBy', sortBy);
  params.append('sortOrder', sortOrder);
  if (search) params.append('search', search);
  if (caseid !== undefined) params.append('caseid', String(caseid));
  if (representativeid !== undefined)
    params.append('representativeid', String(representativeid));
  if (noBurialRecord) params.append('noBurialRecord', 'true');
  if (includeUncontracted) params.append('includeUncontracted', 'true');
  if (unidentifiedOnly) params.append('unidentifiedOnly', 'true');
  if (notInColdStorage) params.append('notInColdStorage', 'true');
  if (formalinUsed !== undefined)
    params.append('formalinUsed', String(formalinUsed));
  if (status) params.append('status', status);
  if (plantype) params.append('plantype', plantype);
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);

  const result = await API.get(`/cases?${params}`, {
    withCredentials: true,
    signal,
  });
  return getCasesResponseSchema.parse(result.data);
}
