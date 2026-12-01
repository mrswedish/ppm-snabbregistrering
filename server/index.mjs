// Enkel lokal webbserver för PPM snabbregistrering.
// Serverar byggda dist/index.html, hanterar inloggning (admin + avdelningskonton),
// och exponerar JSON-API med lättviktig versionssynk mot flatfile-lagring.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthStore } from './auth.mjs';
import { createCatalogStore } from './catalogStore.mjs';
import { createFlatfileStore } from './flatfile.mjs';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB
const SESSION_COOKIE = 'ppm_session';

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function parseCookies(header) {
  const result = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function sessionCookieHeader(token, maxAgeSeconds = 60 * 60, secure = false) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

/** Normaliserar sökvägen så appen fungerar både i roten (/) och i en underkatalog (/ppm/). */
function normalizeApiRoute(pathname) {
  const idx = pathname.indexOf('/api/');
  return idx !== -1 ? pathname.slice(idx) : pathname;
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const err = new Error('Begäran är för stor.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Ogiltig JSON i begäran.');
    err.status = 400;
    throw err;
  }
}

function filterDataForUser(data, user) {
  if (user.role === 'admin' || !user.ward) return data;
  const { hospitalName, name } = user.ward;
  return {
    ...data,
    patienter: data.patienter.filter(p => p.sjukhus === hospitalName && p.enhet === name),
  };
}

function assertWardScope(body, user, currentPatients) {
  if (user.role === 'admin') return;
  if (!user.ward) {
    const err = new Error('Kontot saknar kopplad avdelning.');
    err.status = 403;
    throw err;
  }
  const { hospitalName, name, modules } = user.ward;
  const allowed = new Set(modules);

  const upsert = Array.isArray(body?.upsert) ? body.upsert : [];
  for (const p of upsert) {
    if (p?.sjukhus !== hospitalName || p?.enhet !== name) {
      const err = new Error('Du kan bara registrera patienter för din egen avdelning.');
      err.status = 403;
      throw err;
    }
    if (!Array.isArray(p.moduler) || !p.moduler.every(m => allowed.has(m))) {
      const err = new Error('Vald mätning är inte aktiverad för din avdelning.');
      err.status = 403;
      throw err;
    }
  }

  const remove = Array.isArray(body?.remove) ? body.remove : [];
  if (remove.length > 0) {
    const byId = new Map(currentPatients.map(p => [p.id, p]));
    for (const id of remove) {
      const target = byId.get(id);
      if (target && (target.sjukhus !== hospitalName || target.enhet !== name)) {
        const err = new Error('Du kan bara ta bort patienter som hör till din avdelning.');
        err.status = 403;
        throw err;
      }
    }
  }
}

export function createAppServer({ dataFile, configFile, catalogFile, distFile, defaultAdminPassword, sessionTtlMs = undefined }) {
  const store = createFlatfileStore(dataFile);
  const resolvedConfigFile = configFile ?? path.join(path.dirname(dataFile), 'ppm-config.json');
  const resolvedCatalogFile = catalogFile ?? path.join(path.dirname(dataFile), 'ppm-catalog.json');
  const auth = createAuthStore(resolvedConfigFile, { defaultAdminPassword, sessionTtlMs });
  const catalogStore = createCatalogStore(resolvedCatalogFile);
  let configVersion = 1;

  const server = createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = normalizeApiRoute(url.pathname);
    const isHttps = req.headers['x-forwarded-proto'] === 'https';
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE] ?? null;

    const sessionHeaders = session =>
      session?.refreshedToken
        ? { 'Set-Cookie': sessionCookieHeader(session.refreshedToken, auth.sessionTtlSeconds, isHttps) }
        : {};

    try {
      // --- Publika endpoints ---
      if (route === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, mode: 'flatfile', auth: true });
      }

      if (route === '/api/auth/me' && method === 'GET') {
        const session = await auth.getSession(token, { refresh: true });
        if (!session) return sendJson(res, 200, { authenticated: false, user: null, organization: null });
        return sendJson(
          res,
          200,
          { authenticated: true, user: session.user, organization: session.organization },
          sessionHeaders(session),
        );
      }

      if (route === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = await auth.login(body?.username, body?.password);
        return sendJson(
          res,
          200,
          { authenticated: true, user: result.user, organization: result.organization },
          { 'Set-Cookie': sessionCookieHeader(result.token, auth.sessionTtlSeconds, isHttps) },
        );
      }

      if (route === '/api/auth/logout' && method === 'POST') {
        auth.logout(token);
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': sessionCookieHeader('', 0, isHttps) },
        );
      }

      // --- HTML-appen (stöder både / och underkatalog t.ex. /ppm/) ---
      if (!route.startsWith('/api/') && method === 'GET') {
        // Omdirigera /ppm -> /ppm/ så relativa ./api/...-anrop alltid hamnar under /ppm/api/...
        if (url.pathname !== '/' && !url.pathname.endsWith('/') && !url.pathname.endsWith('/index.html') && !path.extname(url.pathname)) {
          res.writeHead(302, { Location: `${url.pathname}/${url.search}` });
          res.end();
          return;
        }
        if (url.pathname === '/' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
          try {
            const html = await readFile(distFile, 'utf8');
            res.writeHead(200, {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-cache',
            });
            res.end(html);
            return;
          } catch (err) {
            if (err && typeof err === 'object' && err.code === 'ENOENT') {
              res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
              res.end('Appen är inte byggd än. Kör "npm run build" först.');
              return;
            }
            throw err;
          }
        }
      }

      // --- Skyddade endpoints (kräver inloggning) ---
      if (route.startsWith('/api/')) {
        // Förläng sessionen vid faktisk aktivitet, men inte vid bakgrundspolling (/api/version).
        const isPolling = route === '/api/version' && method === 'GET';
        const session = await auth.getSession(token, { refresh: !isPolling });
        if (!session) {
          return sendJson(res, 401, { error: 'Inloggning krävs.' });
        }
        const extraHeaders = sessionHeaders(session);

        if (isPolling) {
          const [state, catalog] = await Promise.all([store.getState(), catalogStore.getCatalog()]);
          return sendJson(res, 200, {
            dataVersion: state.version,
            configVersion,
            catalogVersion: catalog.version,
          });
        }

        if (route === '/api/catalog' && method === 'GET') {
          const catalog = await catalogStore.getCatalog();
          return sendJson(res, 200, { catalog }, extraHeaders);
        }

        if (route === '/api/data' && method === 'GET') {
          const state = await store.getState();
          return sendJson(res, 200, {
            data: filterDataForUser(state.data, session.user),
            version: state.version,
          }, extraHeaders);
        }

        if (route === '/api/sync' && method === 'POST') {
          const body = await readJsonBody(req);
          const current = await store.getState();
          assertWardScope(body, session.user, current.data.patienter);
          const result = await store.sync(body ?? {});
          return sendJson(res, 200, {
            ...result,
            data: filterDataForUser(result.data, session.user),
          }, extraHeaders);
        }

        // --- Admin-endpoints ---
        if (route.startsWith('/api/admin/')) {
          if (session.user.role !== 'admin') {
            return sendJson(res, 403, { error: 'Behörighet saknas (kräver admin).' }, extraHeaders);
          }

          if (route === '/api/admin/overview' && method === 'GET') {
            return sendJson(res, 200, await auth.getAdminOverview(), extraHeaders);
          }

          if (route === '/api/admin/hospitals' && method === 'POST') {
            const body = await readJsonBody(req);
            const hospital = await auth.createHospital(body?.name);
            configVersion += 1;
            return sendJson(res, 201, { hospital }, extraHeaders);
          }

          const hospitalMatch = route.match(/^\/api\/admin\/hospitals\/([^/]+)$/);
          if (hospitalMatch && method === 'DELETE') {
            await auth.deleteHospital(decodeURIComponent(hospitalMatch[1]));
            configVersion += 1;
            return sendJson(res, 200, { ok: true }, extraHeaders);
          }

          if (route === '/api/admin/wards' && method === 'POST') {
            const body = await readJsonBody(req);
            const ward = await auth.createWard({
              hospitalId: body?.hospitalId,
              name: body?.name,
              modules: body?.modules,
            });
            configVersion += 1;
            return sendJson(res, 201, { ward }, extraHeaders);
          }

          const wardMatch = route.match(/^\/api\/admin\/wards\/([^/]+)$/);
          if (wardMatch && method === 'PATCH') {
            const body = await readJsonBody(req);
            const ward = await auth.updateWard(decodeURIComponent(wardMatch[1]), {
              hospitalId: body?.hospitalId,
              name: body?.name,
              modules: body?.modules,
            });
            configVersion += 1;
            return sendJson(res, 200, { ward }, extraHeaders);
          }
          if (wardMatch && method === 'DELETE') {
            await auth.deleteWard(decodeURIComponent(wardMatch[1]));
            configVersion += 1;
            return sendJson(res, 200, { ok: true }, extraHeaders);
          }

          if (route === '/api/admin/users' && method === 'POST') {
            const body = await readJsonBody(req);
            const user = await auth.createUser({
              username: body?.username,
              password: body?.password,
              role: body?.role,
              wardId: body?.wardId ?? null,
            });
            return sendJson(res, 201, { user }, extraHeaders);
          }

          const userPwdMatch = route.match(/^\/api\/admin\/users\/([^/]+)\/password$/);
          if (userPwdMatch && method === 'PATCH') {
            const body = await readJsonBody(req);
            await auth.updateUserPassword(decodeURIComponent(userPwdMatch[1]), body?.password);
            return sendJson(res, 200, { ok: true }, extraHeaders);
          }

          const userMatch = route.match(/^\/api\/admin\/users\/([^/]+)$/);
          if (userMatch && method === 'DELETE') {
            await auth.deleteUser(decodeURIComponent(userMatch[1]), session.user.id);
            return sendJson(res, 200, { ok: true }, extraHeaders);
          }

          // --- Admin: frågekatalog (mätområden & frågor) ---
          if (route === '/api/admin/catalog/modules' && method === 'POST') {
            const body = await readJsonBody(req);
            const result = await catalogStore.createModule({ label: body?.label });
            return sendJson(res, 201, result, extraHeaders);
          }

          const modReorderMatch = route.match(/^\/api\/admin\/catalog\/modules\/([^/]+)\/reorder$/);
          if (modReorderMatch && method === 'POST') {
            const body = await readJsonBody(req);
            const result = await catalogStore.reorderModuleQuestions(
              decodeURIComponent(modReorderMatch[1]),
              body?.questionIds,
            );
            return sendJson(res, 200, result, extraHeaders);
          }

          const modMatch = route.match(/^\/api\/admin\/catalog\/modules\/([^/]+)$/);
          if (modMatch && method === 'PATCH') {
            const body = await readJsonBody(req);
            const result = await catalogStore.updateModule(decodeURIComponent(modMatch[1]), {
              label: body?.label,
              archived: body?.archived,
            });
            return sendJson(res, 200, result, extraHeaders);
          }

          if (route === '/api/admin/catalog/questions' && method === 'POST') {
            const body = await readJsonBody(req);
            const result = await catalogStore.createQuestion(body ?? {});
            return sendJson(res, 201, result, extraHeaders);
          }

          const qMatch = route.match(/^\/api\/admin\/catalog\/questions\/([^/]+)$/);
          if (qMatch && method === 'PATCH') {
            const body = await readJsonBody(req);
            const result = await catalogStore.updateQuestion(decodeURIComponent(qMatch[1]), body ?? {});
            return sendJson(res, 200, result, extraHeaders);
          }
          if (qMatch && method === 'DELETE') {
            const id = decodeURIComponent(qMatch[1]);
            const state = await store.getState();
            const hasAnswers = state.data.patienter.some(
              p => Object.keys(p.svar).some(k => k === id || k.endsWith(`.${id}`)),
            );
            const result = await catalogStore.deleteOrArchiveQuestion(id, hasAnswers);
            return sendJson(res, 200, result, extraHeaders);
          }
        }
      }

      sendJson(res, 404, { error: 'Hittades inte.' });
    } catch (err) {
      const status = (err && typeof err === 'object' && typeof err.status === 'number')
        ? err.status
        : 400;
      const message = err instanceof Error ? err.message : 'Serverfel.';
      if (!res.headersSent) sendJson(res, status, { error: message });
    }
  });

  return { server, store, auth, catalogStore };
}

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Startar HTTP-servern med miljövariabler (används av både `node server/index.mjs` och `app.cjs`). */
export async function startServer() {
  const root = path.resolve(SERVER_DIR, '..');
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const dataFile = process.env.PPM_DATA_FILE || path.join(root, 'data', 'ppm-data.json');
  const configFile = process.env.PPM_CONFIG_FILE || path.join(root, 'data', 'ppm-config.json');
  const catalogFile = process.env.PPM_CATALOG_FILE || path.join(root, 'data', 'ppm-catalog.json');
  const distFile = path.join(root, 'dist', 'index.html');

  const { server, auth, catalogStore } = createAppServer({ dataFile, configFile, catalogFile, distFile });
  const [{ seededAdminPassword }] = await Promise.all([auth.ensureSeeded(), catalogStore.getCatalog()]);
  await new Promise(resolve => {
    server.listen(port, host, () => {
      console.log(`PPM snabbregistrering körs på http://localhost:${port}`);
      console.log(`Datafil (flatfile): ${dataFile}`);
      console.log(`Konfigurationsfil:  ${configFile}`);
      console.log(`Frågekatalog:       ${catalogFile}`);
      if (seededAdminPassword) {
        console.log(`Skapade initialt adminkonto -> användarnamn: admin, lösenord: ${seededAdminPassword}`);
      }
      resolve();
    });
  });
  return server;
}

// Starta direkt när filen körs med `node server/index.mjs`.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startServer().catch(err => {
    console.error('Kunde inte starta PPM snabbregistrering:', err);
    process.exit(1);
  });
}
