'use strict';

const { performance } = require('node:perf_hooks');
const { onRequest } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');

const { runHealthChecks } = require('./health');
const pkg = require('./package.json');

admin.initializeApp();

// Región colocada con Firestore (nam5 -> us-central1). Si el proyecto cambia
// de región, actualizar también el rewrite en firebase.json.
const REGION = 'us-central1';

// Timeout por componente. La comprobación completa corre en paralelo, así que
// el peor caso ronda este valor, no la suma.
const COMPONENT_TIMEOUT_MS = 3000;

// Versión desplegada. Prioridad: SHA de commit / variable de entorno de
// versión (inyectada en el deploy) -> versión de package.json.
const VERSION =
  process.env.HEALTH_VERSION ||
  process.env.SHORT_SHA ||
  process.env.K_REVISION ||
  pkg.version;

// Bucket de Storage del proyecto. Se fija explícitamente porque los proyectos
// nuevos usan el dominio `.firebasestorage.app` y el default de Admin puede
// resolver al `.appspot.com` inexistente. Se puede sobrescribir por entorno.
const DEFAULT_STORAGE_BUCKET = 'menu-digital-57523.firebasestorage.app';

function getStorageBucket() {
  try {
    const name = process.env.HEALTH_STORAGE_BUCKET || DEFAULT_STORAGE_BUCKET;
    return admin.storage().bucket(name);
  } catch (err) {
    logger.error('health.storage.init', err);
    return null;
  }
}

exports.healthCheck = onRequest(
  {
    region: REGION,
    cors: true,
    memory: '256MiB',
    timeoutSeconds: 15,
    maxInstances: 5,
    invoker: 'public',
  },
  async (req, res) => {
    const handlerStart = performance.now();

    res.set('Cache-Control', 'no-store');
    res.set('Content-Type', 'application/json; charset=utf-8');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({
        status: 'error',
        errorCode: 'METHOD_NOT_ALLOWED',
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    try {
      const report = await runHealthChecks({
        firestore: admin.firestore(),
        auth: admin.auth(),
        storageBucket: getStorageBucket(),
        version: VERSION,
        timeoutMs: COMPONENT_TIMEOUT_MS,
        handlerStart,
        logger,
      });

      // Siempre 200 mientras podamos generar un JSON válido: Centro de Control
      // interpreta el estado de cada componente desde el cuerpo.
      res.status(200).json(report);
    } catch (err) {
      // Solo si no pudimos armar ninguna respuesta válida. Error sanitizado
      // hacia afuera; el detalle completo queda en los logs seguros.
      logger.error('health.fatal', err);
      res.status(500).json({
        status: 'error',
        errorCode: 'HEALTHCHECK_FAILED',
        checkedAt: new Date().toISOString(),
      });
    }
  },
);
