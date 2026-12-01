import { afterEach, describe, expect, test } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createAppServer } from '../server/index.mjs';
import { DEFAULT_CATALOG, setActiveCatalog, type Catalog } from '../src/domain/catalog';
import { buildDashboard } from '../src/domain/dashboard';
import { visibleSteps } from '../src/domain/flow';
import { buildReport } from '../src/domain/report';
import { toCsv } from '../src/domain/transfer';
import type { Patient } from '../src/domain/types';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setActiveCatalog(DEFAULT_CATALOG);
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

async function startServer() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ppm-catalog-test-'));
  const dataFile = path.join(dir, 'ppm-data.json');
  const configFile = path.join(dir, 'ppm-config.json');
  const catalogFile = path.join(dir, 'ppm-catalog.json');
  const distFile = path.join(dir, 'index.html');
  await writeFile(distFile, '<!doctype html><title>PPM</title>', 'utf8');

  const { server } = createAppServer({
    dataFile,
    configFile,
    catalogFile,
    distFile,
    defaultAdminPassword: 'admin-password',
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  cleanups.push(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  });

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-password' }),
  });
  const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];
  return { baseUrl, cookie };
}

describe('frågekatalog och admin-API för mätområden och frågor', () => {
  test('admin kan skapa nytt mätområde, lägga till frågor med villkor, redigera och köra rapport/CSV/dashboard', async () => {
    const { baseUrl, cookie } = await startServer();

    // 1. Skapa nytt mätområde "Trycksår"
    const modRes = await fetch(`${baseUrl}/api/admin/catalog/modules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ label: 'Trycksår' }),
    });
    expect(modRes.status).toBe(201);
    const { module: newMod } = await modRes.json();

    // 2. Lägg till enkelvalsfråga + följdfråga (flerval) med villkor
    const q1Res = await fetch(`${baseUrl}/api/admin/catalog/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        module: newMod.id,
        tag: 'Journal',
        type: 'single',
        label: 'Är hudbedömning gjord?',
        options: [{ id: 'ja', label: 'Ja' }, { id: 'nej', label: 'Nej' }],
      }),
    });
    expect(q1Res.status).toBe(201);
    const { question: q1 } = await q1Res.json();

    const q2Res = await fetch(`${baseUrl}/api/admin/catalog/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        module: newMod.id,
        tag: 'Hos patienten',
        type: 'multi',
        label: 'Vilka avlastningsåtgärder finns?',
        options: [{ id: 'madrass', label: 'Tryckavlastande madrass' }, { id: 'vandschema', label: 'Vändschema' }],
        allowNone: true,
        showIf: { id: q1.id, equals: 'ja' },
      }),
    });
    expect(q2Res.status).toBe(201);
    const { question: q2, catalog } = await q2Res.json() as { question: { id: string }; catalog: Catalog };

    // 3. Aktivera den dynamiska katalogen i domänlagret och verifiera flöde, rapport, dashboard & CSV
    setActiveCatalog(catalog);
    expect(visibleSteps([newMod.id], { [q1.id]: { kind: 'choice', value: 'nej' } }).map(s => s.key)).toEqual([q1.id]);
    expect(visibleSteps([newMod.id], { [q1.id]: { kind: 'choice', value: 'ja' } }).map(s => s.key)).toEqual([q1.id, q2.id]);

    const pat: Patient = {
      id: 'p-tryck',
      nummer: 1,
      status: 'sparad',
      sjukhus: 'Sjukhus A',
      enhet: 'Medicinsk vårdenhet',
      datum: '2026-11',
      moduler: [newMod.id],
      svar: {
        [q1.id]: { kind: 'choice', value: 'ja' },
        [q2.id]: { kind: 'multi', values: ['madrass'] },
      },
      skapad: '2026-11-27T09:00:00.000Z',
      andrad: '2026-11-27T09:00:00.000Z',
    };

    const tables = buildReport([pat], 'enhet', newMod.id);
    expect(tables).toHaveLength(2);
    expect(tables[0].besvaradeTotal).toBe(1);

    const dash = buildDashboard([pat], 'enhet', newMod.id);
    expect(dash.kpis[0]).toMatchObject({ antal: 1, bas: 1, procent: 100 });
    expect(dash.topItems[0]).toMatchObject({ label: 'Tryckavlastande madrass', antal: 1 });

    const csv = toCsv([pat]);
    expect(csv).toContain('Är hudbedömning gjord?');
    expect(csv).toContain('Tryckavlastande madrass');

    // 4. Spara patienten på servern och kontrollera att borttagning av q2 arkiverar i stället för att radera
    const syncRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ upsert: [pat], remove: [] }),
    });
    expect(syncRes.status).toBe(200);

    const delRes = await fetch(`${baseUrl}/api/admin/catalog/questions/${q2.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json();
    expect(delJson.archived).toBe(true);
    expect(delJson.catalog.questions[q2.id].archived).toBe(true);
  });
});
