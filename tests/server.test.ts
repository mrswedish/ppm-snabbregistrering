import { afterEach, describe, expect, test } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createAppServer } from '../server/index.mjs';
import type { Patient } from '../src/domain/types';

function makePatient(overrides: Partial<Patient> = {}): Patient {
  const now = '2026-11-26T10:00:00.000Z';
  return {
    id: 'p1',
    nummer: 1,
    status: 'utkast',
    sjukhus: 'Sjukhus C',
    enhet: 'Kirurgisk vårdavdelning',
    datum: '2026-11-26',
    moduler: ['fall'],
    svar: {},
    skapad: now,
    andrad: now,
    ...overrides,
  };
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

async function startTestServer() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ppm-server-test-'));
  const dataFile = path.join(dir, 'ppm-data.json');
  const configFile = path.join(dir, 'ppm-config.json');
  const catalogFile = path.join(dir, 'ppm-catalog.json');
  const distFile = path.join(dir, 'index.html');
  await writeFile(distFile, '<!doctype html><title>PPM test</title>', 'utf8');

  const { server } = createAppServer({
    dataFile,
    configFile,
    catalogFile,
    distFile,
    defaultAdminPassword: 'secret-admin',
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  cleanups.push(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  });

  return { baseUrl, dataFile, configFile };
}

async function login(baseUrl: string, username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get('set-cookie');
  expect(cookie).toBeTruthy();
  return cookie!.split(';')[0];
}

describe('lokal webbserver med flatfile, inloggning och admin', () => {
  test('kräver inloggning för skyddade endpoints men tillåter health och HTML', async () => {
    const { baseUrl } = await startTestServer();

    const health = await fetch(`${baseUrl}/api/health`).then(r => r.json());
    expect(health).toMatchObject({ ok: true, mode: 'flatfile', auth: true });

    const html = await fetch(`${baseUrl}/`).then(r => r.text());
    expect(html).toContain('PPM test');

    // Fungerar även monterad i en underkatalog (t.ex. /ppm på webbhotell)
    const subRedirect = await fetch(`${baseUrl}/ppm`, { redirect: 'manual' });
    expect(subRedirect.status).toBe(302);
    expect(subRedirect.headers.get('location')).toBe('/ppm/');
    expect(await fetch(`${baseUrl}/ppm/`).then(r => r.text())).toContain('PPM test');
    expect(await fetch(`${baseUrl}/ppm/api/health`).then(r => r.json())).toMatchObject({ ok: true });

    const me = await fetch(`${baseUrl}/api/auth/me`).then(r => r.json());
    expect(me.authenticated).toBe(false);

    expect((await fetch(`${baseUrl}/api/data`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/admin/overview`)).status).toBe(401);
  });

  test('flera samtidiga användare tappar inga patienter och får unika nummer', async () => {
    const { baseUrl, dataFile } = await startTestServer();
    const adminCookie = await login(baseUrl, 'admin', 'secret-admin');

    const requests = Array.from({ length: 10 }, (_, i) =>
      fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({
          upsert: [makePatient({ id: `user-${i}`, nummer: 1 })],
          remove: [],
        }),
      }),
    );

    const responses = await Promise.all(requests);
    expect(responses.every(r => r.ok)).toBe(true);

    const finalState = await fetch(`${baseUrl}/api/data`, {
      headers: { Cookie: adminCookie },
    }).then(r => r.json());
    expect(finalState.data.patienter).toHaveLength(10);
    const numbers = finalState.data.patienter.map((p: Patient) => p.nummer).sort((a: number, b: number) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(finalState.data.nastaNummer).toBe(11);

    const onDisk = JSON.parse(await readFile(dataFile, 'utf8'));
    expect(onDisk.patienter).toHaveLength(10);
  });

  test('admin kan skapa sjukhus, avdelning med valda mätningar och avdelningskonto', async () => {
    const { baseUrl } = await startTestServer();
    const adminCookie = await login(baseUrl, 'admin', 'secret-admin');

    // 1. Skapa sjukhus
    const hRes = await fetch(`${baseUrl}/api/admin/hospitals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Nytt lasarett' }),
    });
    expect(hRes.status).toBe(201);
    const { hospital } = await hRes.json();

    // 2. Skapa avdelning med bara Fall och Infarter (inte Mun)
    const wRes = await fetch(`${baseUrl}/api/admin/wards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ hospitalId: hospital.id, name: 'Ortoped 1', modules: ['fall', 'infart'] }),
    });
    expect(wRes.status).toBe(201);
    const { ward } = await wRes.json();
    expect(ward.modules).toEqual(['fall', 'infart']);

    // 3. Skapa användarkonto för avdelningen
    const uRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        username: 'ortoped1',
        password: 'ward-password',
        role: 'ward',
        wardId: ward.id,
      }),
    });
    expect(uRes.status).toBe(201);

    // 4. Logga in som avdelningskontot
    const wardCookie = await login(baseUrl, 'ortoped1', 'ward-password');

    // Avdelningskonto får inte öppna admin-API
    expect((await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: wardCookie } })).status).toBe(403);

    // Får inte spara patient för en annan avdelning
    const wrongWard = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: wardCookie },
      body: JSON.stringify({
        upsert: [makePatient({ id: 'p-wrong', sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning' })],
        remove: [],
      }),
    });
    expect(wrongWard.status).toBe(403);

    // Får inte spara mätning ('mun') som inte är kopplad till avdelningen
    const wrongModule = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: wardCookie },
      body: JSON.stringify({
        upsert: [makePatient({ id: 'p-mun', sjukhus: 'Nytt lasarett', enhet: 'Ortoped 1', moduler: ['mun'] })],
        remove: [],
      }),
    });
    expect(wrongModule.status).toBe(403);

    // Får spara patient på sin egen avdelning med tillåtna mätningar
    const okWard = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: wardCookie },
      body: JSON.stringify({
        upsert: [makePatient({ id: 'p-ok', sjukhus: 'Nytt lasarett', enhet: 'Ortoped 1', moduler: ['fall', 'infart'] })],
        remove: [],
      }),
    });
    expect(okWard.status).toBe(200);

    // Admin lägger till en patient på en annan avdelning
    await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        upsert: [makePatient({ id: 'p-other', nummer: 2, sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning' })],
        remove: [],
      }),
    });

    // Avdelningskontot ser bara sin egen avdelnings patienter; admin ser båda
    const wardData = await fetch(`${baseUrl}/api/data`, { headers: { Cookie: wardCookie } }).then(r => r.json());
    expect(wardData.data.patienter.map((p: Patient) => p.id)).toEqual(['p-ok']);

    const adminData = await fetch(`${baseUrl}/api/data`, { headers: { Cookie: adminCookie } }).then(r => r.json());
    expect(adminData.data.patienter.map((p: Patient) => p.id).sort()).toEqual(['p-ok', 'p-other']);
  });

  test('signerade 60-minuterssessioner överlever serveromstart och /api/version ökar vid ändringar', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ppm-session-restart-'));
    const dataFile = path.join(dir, 'ppm-data.json');
    const configFile = path.join(dir, 'ppm-config.json');
    const catalogFile = path.join(dir, 'ppm-catalog.json');
    const distFile = path.join(dir, 'index.html');
    await writeFile(distFile, '<!doctype html><title>PPM test</title>', 'utf8');

    const startInstance = async () => {
      const { server } = createAppServer({
        dataFile,
        configFile,
        catalogFile,
        distFile,
        defaultAdminPassword: 'secret-admin',
      });
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      return {
        server,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>(resolve => server.close(() => resolve())),
      };
    };

    const first = await startInstance();
    let second: Awaited<ReturnType<typeof startInstance>> | null = null;
    cleanups.push(async () => {
      await second?.close();
      await rm(dir, { recursive: true, force: true });
    });

    const loginRes = await fetch(`${first.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'secret-admin' }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('Max-Age=3600');
    const cookie = setCookie.split(';')[0];

    const v1 = await fetch(`${first.baseUrl}/api/version`, { headers: { Cookie: cookie } }).then(r => r.json());
    expect(v1).toEqual({ dataVersion: 1, configVersion: 1, catalogVersion: 1 });

    await fetch(`${first.baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ upsert: [makePatient()], remove: [] }),
    });
    const v2 = await fetch(`${first.baseUrl}/api/version`, { headers: { Cookie: cookie } }).then(r => r.json());
    expect(v2.dataVersion).toBe(2);

    // Simulera omstart/viloläge på webbhotell: stäng process 1 och starta process 2 mot samma filer.
    await first.close();
    second = await startInstance();

    const meAfterRestart = await fetch(`${second.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    }).then(r => r.json());
    expect(meAfterRestart.authenticated).toBe(true);
    expect(meAfterRestart.user.username).toBe('admin');
  });
});
