import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import { adminConfigured, COOKIE, validSession } from '@/lib/server/recognitionAuth';
import { listCollected, recognitionStorageStatus } from '@/lib/server/recognitionStore';
import { buildRecognitionInventory } from '@/lib/station/recognitionInventory';

import RecognitionDashboard from './RecognitionDashboard';

export const instant = false;

export default async function RecognitionAdminPage() {
  await connection();
  const jar = await cookies();
  const authenticated = validSession(jar.get(COOKIE)?.value);
  const inventory = authenticated ? buildRecognitionInventory() : null;
  const storageStatus = authenticated ? await recognitionStorageStatus() : null;
  const collected = storageStatus?.writable ? await listCollected() : [];
  const archive = path.resolve(/* turbopackIgnore: true */ process.env.RECOGNITION_LEGACY_ZIP ?? path.join(process.cwd(), '../../../daejeon_selected_frames.zip'));
  const archiveAvailable = authenticated ? Boolean(await stat(/* turbopackIgnore: true */ archive).catch(() => null)) : false;
  const indexUpdated = authenticated ? (await stat(path.join(process.cwd(), 'public/landmarks/orb-index.json')).catch(() => null))?.mtime.toISOString() ?? null : null;
  return <RecognitionDashboard configured={adminConfigured()} authenticated={authenticated}
    inventory={inventory} collected={collected} archiveAvailable={archiveAvailable} indexUpdated={indexUpdated}
    storageStatus={storageStatus} />;
}
