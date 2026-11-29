import type { Pool, PoolClient } from 'pg';
import pool from '@/db';
import { coldStorageSettingsSchema, type ColdStorageSettings } from 'shared';

/** Used when the `appsetting` row is missing or invalid. */
export const DEFAULT_COLD_STORAGE_SETTINGS: ColdStorageSettings = {
  turnoverdays: 15,
  capacity: 10,
};

/** The cold storage settings in force. */
export async function getColdStorageSettings(
  db: Pool | PoolClient = pool,
): Promise<ColdStorageSettings> {
  const result = await db.query<{ value: unknown }>(
    `SELECT value FROM appsetting WHERE key = 'coldstorage'`,
  );
  const parsed = coldStorageSettingsSchema.safeParse(result.rows[0]?.value);
  return parsed.success ? parsed.data : DEFAULT_COLD_STORAGE_SETTINGS;
}

/** Saves the cold storage settings. */
export async function saveColdStorageSettings(
  settings: ColdStorageSettings,
  staffid: string,
) {
  await pool.query(
    `INSERT INTO appsetting (key, value, updatedby, updatedat)
     VALUES ('coldstorage', $1::jsonb, $2, now())
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       updatedby = EXCLUDED.updatedby,
       updatedat = EXCLUDED.updatedat`,
    [JSON.stringify(settings), staffid],
  );
}
