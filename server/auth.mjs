// Flatfile-lagring för sjukhus, avdelningar (med tillåtna mätningar) och användarkonton.
// Lösenord hashas med Node:s inbyggda scrypt och slumpmässigt salt.
// Sessioner signeras med HMAC-SHA256 så de överlever processomstarter på webbhotell.
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CONFIG_SCHEMA = 'ppm-config/1';
const DEFAULT_MODULES = ['fall', 'mun', 'infart'];
const MODULE_ID_PATTERN = /^[a-z0-9_-]{1,40}$/;

const DEFAULT_HOSPITALS = [
  { id: 'h-a', name: 'Sjukhus A' },
  { id: 'h-b', name: 'Sjukhus B' },
  { id: 'h-c', name: 'Sjukhus C' },
];

const DEFAULT_WARD_NAMES = [
  'Kirurgisk vårdavdelning',
  'Medicinsk vårdenhet',
  'Psykiatrisk vårdenhet',
];

function defaultWards() {
  const wards = [];
  let n = 1;
  for (const hospital of DEFAULT_HOSPITALS) {
    for (const name of DEFAULT_WARD_NAMES) {
      wards.push({
        id: `w-${n++}`,
        hospitalId: hospital.id,
        name,
        modules: [...DEFAULT_MODULES],
      });
    }
  }
  return wards;
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

function normalizeModules(modules) {
  if (!Array.isArray(modules) || modules.length === 0) return null;
  const unique = [];
  for (const m of modules) {
    if (typeof m !== 'string' || !MODULE_ID_PATTERN.test(m)) return null;
    if (!unique.includes(m)) unique.push(m);
  }
  return unique.length > 0 ? unique : null;
}

function makeError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function createAuthStore(
  configFile,
  {
    defaultAdminPassword = process.env.PPM_ADMIN_PASSWORD || 'admin123',
    sessionTtlMs = Math.max(1, Number(process.env.PPM_SESSION_MINUTES) || 60) * 60 * 1000,
    sessionSecretOverride = process.env.PPM_SESSION_SECRET || null,
  } = {},
) {
  let seq = 0;
  let queue = Promise.resolve();
  /** Utloggade token-hashar under aktuell processlivstid. */
  const revokedTokens = new Set();
  let seededAdminPassword = null;
  const sessionTtlSeconds = Math.max(60, Math.round(sessionTtlMs / 1000));

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.then(() => {}, () => {});
    return run;
  }

  function signToken(userId, secret, expiresAt = Date.now() + sessionTtlMs) {
    const payload = Buffer.from(JSON.stringify({ uid: userId, exp: expiresAt }), 'utf8').toString('base64url');
    const sig = createHmac('sha256', secret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  function verifyToken(token, secret) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const dot = token.indexOf('.');
    const payload = token.slice(0, dot);
    const sigHex = token.slice(dot + 1);
    if (!payload || !/^[0-9a-f]{64}$/i.test(sigHex)) return null;
    const expected = createHmac('sha256', secret).update(payload).digest();
    const actual = Buffer.from(sigHex, 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (typeof parsed?.uid !== 'string' || typeof parsed?.exp !== 'number') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function writeConfig(config) {
    await mkdir(path.dirname(configFile), { recursive: true });
    const tmp = `${configFile}.${process.pid}.${++seq}.tmp`;
    await writeFile(tmp, JSON.stringify(config, null, 2) + '\n', 'utf8');
    await rename(tmp, configFile);
  }

  async function readOrSeed() {
    try {
      const raw = await readFile(configFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed?.schema !== CONFIG_SCHEMA) {
        throw makeError('Konfigurationsfilen har fel schema.', 500);
      }
      if (!parsed.sessionSecret) {
        parsed.sessionSecret = randomBytes(32).toString('hex');
        await writeConfig(parsed);
      }
      return parsed;
    } catch (err) {
      if (err && typeof err === 'object' && err.code === 'ENOENT') {
        const now = new Date().toISOString();
        const seeded = {
          schema: CONFIG_SCHEMA,
          sessionSecret: randomBytes(32).toString('hex'),
          hospitals: DEFAULT_HOSPITALS.map(h => ({ ...h })),
          wards: defaultWards(),
          users: [
            {
              id: 'u-admin',
              username: 'admin',
              role: 'admin',
              wardId: null,
              passwordHash: hashPassword(defaultAdminPassword),
              created: now,
            },
          ],
        };
        await writeConfig(seeded);
        seededAdminPassword = defaultAdminPassword;
        return seeded;
      }
      throw err;
    }
  }

  function secretFor(config) {
    return sessionSecretOverride || config.sessionSecret;
  }

  function publicUser(user, config) {
    const ward = user.wardId ? config.wards.find(w => w.id === user.wardId) ?? null : null;
    const hospital = ward ? config.hospitals.find(h => h.id === ward.hospitalId) ?? null : null;
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      wardId: user.wardId,
      ward: ward
        ? {
            id: ward.id,
            name: ward.name,
            hospitalId: ward.hospitalId,
            hospitalName: hospital?.name ?? '',
            modules: [...ward.modules],
          }
        : null,
      created: user.created,
    };
  }

  function publicOrganization(config) {
    return {
      hospitals: config.hospitals.map(h => ({ ...h })),
      wards: config.wards.map(w => ({ ...w, modules: [...w.modules] })),
    };
  }

  async function ensureSeeded() {
    return enqueue(async () => {
      await readOrSeed();
      return { seededAdminPassword };
    });
  }

  async function login(username, password) {
    const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!cleanUser || typeof password !== 'string' || password === '') {
      throw makeError('Ange användarnamn och lösenord.', 401);
    }
    return enqueue(async () => {
      const config = await readOrSeed();
      const user = config.users.find(u => u.username.toLowerCase() === cleanUser);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        throw makeError('Fel användarnamn eller lösenord.', 401);
      }
      const token = signToken(user.id, secretFor(config));
      return {
        token,
        user: publicUser(user, config),
        organization: publicOrganization(config),
      };
    });
  }

  function logout(token) {
    if (token) revokedTokens.add(token);
  }

  async function getSession(token, { refresh = false } = {}) {
    if (!token || revokedTokens.has(token)) return null;
    return enqueue(async () => {
      const config = await readOrSeed();
      const secret = secretFor(config);
      const parsed = verifyToken(token, secret);
      if (!parsed || Date.now() > parsed.exp) return null;
      const user = config.users.find(u => u.id === parsed.uid);
      if (!user) return null;
      const refreshedToken = refresh && (parsed.exp - Date.now()) < (sessionTtlMs - 60_000)
        ? signToken(user.id, secret)
        : null;
      return {
        user: publicUser(user, config),
        organization: publicOrganization(config),
        refreshedToken,
      };
    });
  }

  async function getAdminOverview() {
    return enqueue(async () => {
      const config = await readOrSeed();
      return {
        hospitals: config.hospitals.map(h => ({ ...h })),
        wards: config.wards.map(w => ({ ...w, modules: [...w.modules] })),
        users: config.users.map(u => publicUser(u, config)),
      };
    });
  }

  async function createHospital(name) {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) throw makeError('Ange sjukhusets namn.');
    if (clean.length > 80) throw makeError('Sjukhusnamnet får vara högst 80 tecken.');
    return enqueue(async () => {
      const config = await readOrSeed();
      if (config.hospitals.some(h => h.name.toLowerCase() === clean.toLowerCase())) {
        throw makeError('Det finns redan ett sjukhus med det namnet.');
      }
      const hospital = { id: `h-${randomUUID().slice(0, 8)}`, name: clean };
      config.hospitals.push(hospital);
      await writeConfig(config);
      return hospital;
    });
  }

  async function deleteHospital(id) {
    return enqueue(async () => {
      const config = await readOrSeed();
      const exists = config.hospitals.some(h => h.id === id);
      if (!exists) throw makeError('Sjukhuset hittades inte.', 404);
      if (config.wards.some(w => w.hospitalId === id)) {
        throw makeError('Ta bort eller flytta sjukhusets avdelningar först.');
      }
      config.hospitals = config.hospitals.filter(h => h.id !== id);
      await writeConfig(config);
    });
  }

  async function createWard({ hospitalId, name, modules }) {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) throw makeError('Ange avdelningens namn.');
    if (clean.length > 80) throw makeError('Avdelningsnamnet får vara högst 80 tecken.');
    const normalizedModules = normalizeModules(modules);
    if (!normalizedModules) throw makeError('Välj minst en giltig mätning för avdelningen.');

    return enqueue(async () => {
      const config = await readOrSeed();
      if (!config.hospitals.some(h => h.id === hospitalId)) {
        throw makeError('Valt sjukhus finns inte.');
      }
      if (config.wards.some(w => w.hospitalId === hospitalId && w.name.toLowerCase() === clean.toLowerCase())) {
        throw makeError('Det finns redan en avdelning med det namnet på sjukhuset.');
      }
      const ward = {
        id: `w-${randomUUID().slice(0, 8)}`,
        hospitalId,
        name: clean,
        modules: normalizedModules,
      };
      config.wards.push(ward);
      await writeConfig(config);
      return ward;
    });
  }

  async function updateWard(id, { hospitalId, name, modules }) {
    return enqueue(async () => {
      const config = await readOrSeed();
      const ward = config.wards.find(w => w.id === id);
      if (!ward) throw makeError('Avdelningen hittades inte.', 404);

      const nextHospitalId = hospitalId ?? ward.hospitalId;
      const nextName = name !== undefined ? String(name).trim() : ward.name;
      const nextModules = modules !== undefined ? normalizeModules(modules) : ward.modules;

      if (!nextName) throw makeError('Ange avdelningens namn.');
      if (nextName.length > 80) throw makeError('Avdelningsnamnet får vara högst 80 tecken.');
      if (!nextModules) throw makeError('Välj minst en giltig mätning för avdelningen.');
      if (!config.hospitals.some(h => h.id === nextHospitalId)) {
        throw makeError('Valt sjukhus finns inte.');
      }
      if (config.wards.some(
        w => w.id !== id && w.hospitalId === nextHospitalId && w.name.toLowerCase() === nextName.toLowerCase(),
      )) {
        throw makeError('Det finns redan en avdelning med det namnet på sjukhuset.');
      }

      ward.hospitalId = nextHospitalId;
      ward.name = nextName;
      ward.modules = nextModules;
      await writeConfig(config);
      return { ...ward, modules: [...ward.modules] };
    });
  }

  async function deleteWard(id) {
    return enqueue(async () => {
      const config = await readOrSeed();
      if (!config.wards.some(w => w.id === id)) throw makeError('Avdelningen hittades inte.', 404);
      if (config.users.some(u => u.wardId === id)) {
        throw makeError('Ta bort användarkonton som hör till avdelningen först.');
      }
      config.wards = config.wards.filter(w => w.id !== id);
      await writeConfig(config);
    });
  }

  async function createUser({ username, password, role = 'ward', wardId = null }) {
    const clean = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!/^[a-z0-9._-]{2,40}$/.test(clean)) {
      throw makeError('Användarnamn måste vara 2–40 tecken (a–z, 0–9, ., _, -).');
    }
    if (typeof password !== 'string' || password.length < 6) {
      throw makeError('Lösenordet måste vara minst 6 tecken.');
    }
    if (role !== 'admin' && role !== 'ward') {
      throw makeError('Ogiltig roll.');
    }

    return enqueue(async () => {
      const config = await readOrSeed();
      if (config.users.some(u => u.username.toLowerCase() === clean)) {
        throw makeError('Användarnamnet används redan.');
      }
      let resolvedWardId = null;
      if (role === 'ward') {
        if (!wardId || !config.wards.some(w => w.id === wardId)) {
          throw makeError('Välj en avdelning för användarkontot.');
        }
        resolvedWardId = wardId;
      }

      const user = {
        id: `u-${randomUUID().slice(0, 8)}`,
        username: clean,
        role,
        wardId: resolvedWardId,
        passwordHash: hashPassword(password),
        created: new Date().toISOString(),
      };
      config.users.push(user);
      await writeConfig(config);
      return publicUser(user, config);
    });
  }

  async function updateUserPassword(id, password) {
    if (typeof password !== 'string' || password.length < 6) {
      throw makeError('Lösenordet måste vara minst 6 tecken.');
    }
    return enqueue(async () => {
      const config = await readOrSeed();
      const user = config.users.find(u => u.id === id);
      if (!user) throw makeError('Användaren hittades inte.', 404);
      user.passwordHash = hashPassword(password);
      await writeConfig(config);
    });
  }

  async function deleteUser(id, actingUserId) {
    if (id === actingUserId) {
      throw makeError('Du kan inte ta bort ditt eget inloggade konto.');
    }
    return enqueue(async () => {
      const config = await readOrSeed();
      const user = config.users.find(u => u.id === id);
      if (!user) throw makeError('Användaren hittades inte.', 404);
      if (user.role === 'admin' && config.users.filter(u => u.role === 'admin').length <= 1) {
        throw makeError('Det måste finnas minst ett adminkonto.');
      }
      config.users = config.users.filter(u => u.id !== id);
      await writeConfig(config);
    });
  }

  return {
    ensureSeeded,
    login,
    logout,
    getSession,
    sessionTtlSeconds,
    getAdminOverview,
    createHospital,
    deleteHospital,
    createWard,
    updateWard,
    deleteWard,
    createUser,
    updateUserPassword,
    deleteUser,
    configFile,
  };
}
