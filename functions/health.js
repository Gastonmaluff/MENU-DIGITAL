'use strict';

const { performance } = require('node:perf_hooks');

/**
 * Health check puro y sin dependencias directas de Firebase.
 *
 * Toda la infraestructura (Firestore, Auth, Storage) se inyecta, de modo que
 * esta lógica es testeable sin credenciales reales. No expone datos de
 * clientes: los resultados de las comprobaciones se descartan y solo se
 * conserva si la operación técnica respondió y cuánto tardó.
 */

// Componentes cuya falla degrada el estado general a "error".
// Storage es no crítico para un menú digital: su caída degrada a "warn".
const CRITICAL_COMPONENTS = new Set(['database', 'authentication', 'functions']);

const DEFAULT_TIMEOUT_MS = 3000;

// Documento técnico dedicado. No contiene datos comerciales ni de clientes.
const HEALTH_COLLECTION = '_health';
const HEALTH_DOC = 'status';

function noopLogger() {}

function makeLogger(logger) {
  return {
    error: (logger && typeof logger.error === 'function')
      ? logger.error.bind(logger)
      : noopLogger,
  };
}

/**
 * Race entre una promesa y un timeout. Si vence el timeout, rechaza con un
 * error cuyo `code` es 'TIMEOUT' para poder sanitizar el errorCode público.
 */
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('health check timed out');
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Ejecuta `fn` con timeout y devuelve el tiempo de respuesta redondeado en ms.
 */
async function measure(fn, timeoutMs) {
  const start = performance.now();
  await withTimeout(Promise.resolve().then(fn), timeoutMs);
  return Math.max(0, Math.round(performance.now() - start));
}

function errorResult(prefix, err) {
  const code = err && err.code === 'TIMEOUT' ? `${prefix}_TIMEOUT` : `${prefix}_UNAVAILABLE`;
  return { status: 'error', errorCode: code };
}

/**
 * DATABASE: lectura real y liviana de un documento técnico dedicado.
 * No lee datos privados ni cuenta documentos comerciales. Si el documento no
 * existe, lo inicializa una única vez de forma segura (solo la primera vez).
 */
async function checkDatabase(firestore, timeoutMs, logger) {
  try {
    const responseMs = await measure(async () => {
      const ref = firestore.collection(HEALTH_COLLECTION).doc(HEALTH_DOC);
      const snap = await ref.get();
      if (!snap.exists) {
        await ref.set(
          { initializedAt: new Date().toISOString(), purpose: 'healthcheck' },
          { merge: true },
        );
      }
    }, timeoutMs);
    return { status: 'ok', responseMs };
  } catch (err) {
    logger.error('health.database', err);
    return errorResult('DATABASE', err);
  }
}

/**
 * AUTHENTICATION: operación mínima que confirma acceso al servicio de Auth.
 * Se pide como máximo 1 usuario y el resultado se descarta: no se devuelven
 * correos, UID, nombres ni cantidad de usuarios.
 */
async function checkAuthentication(auth, timeoutMs, logger) {
  try {
    const responseMs = await measure(async () => {
      await auth.listUsers(1);
    }, timeoutMs);
    return { status: 'ok', responseMs };
  } catch (err) {
    logger.error('health.authentication', err);
    return errorResult('AUTH', err);
  }
}

/**
 * STORAGE: comprueba que el bucket existe y es accesible leyendo solo sus
 * metadatos. No lista, descarga ni expone nombres de archivos.
 */
async function checkStorage(bucket, timeoutMs, logger) {
  try {
    const responseMs = await measure(async () => {
      await bucket.getMetadata();
    }, timeoutMs);
    return { status: 'ok', responseMs };
  } catch (err) {
    logger.error('health.storage', err);
    return errorResult('STORAGE', err);
  }
}

/**
 * Calcula el estado general a partir de los componentes presentes.
 * - error: falla un componente crítico (database, authentication, functions)
 * - warn: degradación o falla de un componente no crítico (storage)
 * - ok: todos los componentes comprobados están bien
 */
function computeOverallStatus(report) {
  let overall = 'ok';
  for (const key of ['database', 'authentication', 'functions', 'storage']) {
    const component = report[key];
    if (!component) continue;
    const failed = component.status === 'error' || component.status === 'down';
    const degraded = component.status === 'warn' || component.status === 'degraded';
    if (failed) {
      if (CRITICAL_COMPONENTS.has(key)) return 'error';
      overall = 'warn';
    } else if (degraded && overall === 'ok') {
      overall = 'warn';
    }
  }
  return overall;
}

/**
 * Orquesta todas las comprobaciones en paralelo y arma el reporte con los
 * nombres de campo exactos que espera Centro de Control. Un componente cuya
 * dependencia no se inyecta (ej. Storage no usado) se omite por completo.
 */
async function runHealthChecks({
  firestore = null,
  auth = null,
  storageBucket = null,
  version,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  handlerStart = performance.now(),
  logger = null,
} = {}) {
  const log = makeLogger(logger);
  const results = {};
  const tasks = [];

  if (firestore) {
    tasks.push(checkDatabase(firestore, timeoutMs, log).then((r) => { results.database = r; }));
  }
  if (auth) {
    tasks.push(checkAuthentication(auth, timeoutMs, log).then((r) => { results.authentication = r; }));
  }
  if (storageBucket) {
    tasks.push(checkStorage(storageBucket, timeoutMs, log).then((r) => { results.storage = r; }));
  }

  await Promise.all(tasks);

  // FUNCTIONS: que este handler esté ejecutando confirma el backend. El
  // responseMs refleja la latencia real desde el inicio del handler.
  results.functions = {
    status: 'ok',
    responseMs: Math.max(0, Math.round(performance.now() - handlerStart)),
  };

  // Orden de campos alineado con la spec de Centro de Control.
  const report = { status: 'ok' };
  if (results.database) report.database = results.database;
  if (results.authentication) report.authentication = results.authentication;
  report.functions = results.functions;
  if (results.storage) report.storage = results.storage;
  report.version = version;
  report.checkedAt = new Date().toISOString();

  report.status = computeOverallStatus(report);
  return report;
}

module.exports = {
  runHealthChecks,
  computeOverallStatus,
  withTimeout,
  measure,
  CRITICAL_COMPONENTS,
  HEALTH_COLLECTION,
  HEALTH_DOC,
  DEFAULT_TIMEOUT_MS,
};
