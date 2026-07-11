'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runHealthChecks, computeOverallStatus } = require('../health');

// --- Fakes inyectables (sin Firebase real) --------------------------------

function okFirestore() {
  return {
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: true }),
        set: async () => {},
      }),
    }),
  };
}

// Firestore donde el documento técnico no existe: debe inicializarlo una vez.
function firestoreMissingDoc(onSet) {
  return {
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: false }),
        set: async (...args) => { onSet(args); },
      }),
    }),
  };
}

function failingFirestore() {
  return {
    collection: () => ({
      doc: () => ({
        get: async () => { throw new Error('firestore boom'); },
        set: async () => {},
      }),
    }),
  };
}

function okAuth() {
  return { listUsers: async () => ({ users: [{ uid: 'secret-should-not-leak' }] }) };
}

function failingAuth() {
  return { listUsers: async () => { throw new Error('auth boom'); } };
}

function okBucket() {
  return { getMetadata: async () => [{ name: 'bucket', location: 'US' }] };
}

function failingBucket() {
  return { getMetadata: async () => { throw new Error('storage boom'); } };
}

function neverResolves() {
  return new Promise(() => {});
}

// --- Tests -----------------------------------------------------------------

test('todos los componentes correctos -> status ok', async () => {
  const report = await runHealthChecks({
    firestore: okFirestore(),
    auth: okAuth(),
    storageBucket: okBucket(),
    version: '1.2.3',
  });

  assert.equal(report.status, 'ok');
  assert.equal(report.database.status, 'ok');
  assert.equal(report.authentication.status, 'ok');
  assert.equal(report.functions.status, 'ok');
  assert.equal(report.storage.status, 'ok');
  assert.equal(report.version, '1.2.3');
  assert.match(report.checkedAt, /^\d{4}-\d{2}-\d{2}T.*Z$/);

  // responseMs presente y numérico en cada componente comprobado.
  for (const key of ['database', 'authentication', 'functions', 'storage']) {
    assert.equal(typeof report[key].responseMs, 'number');
    assert.ok(report[key].responseMs >= 0);
  }
});

test('inicializa el documento técnico una sola vez si no existe', async () => {
  const sets = [];
  const report = await runHealthChecks({
    firestore: firestoreMissingDoc((args) => sets.push(args)),
    auth: okAuth(),
    storageBucket: okBucket(),
    version: '1.0.0',
  });

  assert.equal(report.database.status, 'ok');
  assert.equal(sets.length, 1, 'debe escribir exactamente una vez para inicializar');
  // El init no guarda datos comerciales.
  assert.deepEqual(Object.keys(sets[0][0]).sort(), ['initializedAt', 'purpose']);
});

test('error de Firestore -> database error y status general error', async () => {
  const report = await runHealthChecks({
    firestore: failingFirestore(),
    auth: okAuth(),
    storageBucket: okBucket(),
    version: '1.0.0',
  });

  assert.equal(report.status, 'error');
  assert.equal(report.database.status, 'error');
  assert.equal(report.database.errorCode, 'DATABASE_UNAVAILABLE');
  // Sanitización: no se filtra el mensaje técnico ni el stack.
  assert.equal(report.database.message, undefined);
  assert.equal(report.database.stack, undefined);
});

test('error de Authentication -> status general error (componente crítico)', async () => {
  const report = await runHealthChecks({
    firestore: okFirestore(),
    auth: failingAuth(),
    storageBucket: okBucket(),
    version: '1.0.0',
  });

  assert.equal(report.status, 'error');
  assert.equal(report.authentication.status, 'error');
  assert.equal(report.authentication.errorCode, 'AUTH_UNAVAILABLE');
});

test('error de Storage -> status general warn (componente no crítico)', async () => {
  const report = await runHealthChecks({
    firestore: okFirestore(),
    auth: okAuth(),
    storageBucket: failingBucket(),
    version: '1.0.0',
  });

  assert.equal(report.status, 'warn');
  assert.equal(report.storage.status, 'error');
  assert.equal(report.storage.errorCode, 'STORAGE_UNAVAILABLE');
});

test('componente no utilizado (sin Storage) -> se omite el campo', async () => {
  const report = await runHealthChecks({
    firestore: okFirestore(),
    auth: okAuth(),
    storageBucket: null,
    version: '1.0.0',
  });

  assert.equal(report.status, 'ok');
  assert.ok(!('storage' in report), 'storage no debe aparecer si no se usa');
});

test('respuesta parcial: db ok + auth error -> error, cada componente reportado', async () => {
  const report = await runHealthChecks({
    firestore: okFirestore(),
    auth: failingAuth(),
    storageBucket: okBucket(),
    version: '1.0.0',
  });

  assert.equal(report.database.status, 'ok');
  assert.equal(report.authentication.status, 'error');
  assert.equal(report.storage.status, 'ok');
  assert.equal(report.status, 'error');
});

test('timeout de un componente -> errorCode *_TIMEOUT', async () => {
  const report = await runHealthChecks({
    firestore: {
      collection: () => ({ doc: () => ({ get: () => neverResolves(), set: async () => {} }) }),
    },
    auth: okAuth(),
    storageBucket: okBucket(),
    version: '1.0.0',
    timeoutMs: 50,
  });

  assert.equal(report.database.status, 'error');
  assert.equal(report.database.errorCode, 'DATABASE_TIMEOUT');
  assert.equal(report.status, 'error');
});

test('sanitización: ningún componente expone datos sensibles ni PII', async () => {
  const report = await runHealthChecks({
    firestore: okFirestore(),
    auth: okAuth(),
    storageBucket: okBucket(),
    version: '1.0.0',
  });

  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes('secret-should-not-leak'), 'no debe filtrar UID de Auth');
  assert.ok(!serialized.includes('bucket'), 'no debe filtrar metadatos del bucket');

  // Cada componente solo expone claves de salud conocidas.
  const allowed = new Set(['status', 'responseMs', 'errorCode']);
  for (const key of ['database', 'authentication', 'functions', 'storage']) {
    if (!report[key]) continue;
    for (const field of Object.keys(report[key])) {
      assert.ok(allowed.has(field), `campo inesperado en ${key}: ${field}`);
    }
  }
});

test('computeOverallStatus: prioriza error crítico sobre warn de storage', () => {
  assert.equal(
    computeOverallStatus({
      database: { status: 'error' },
      storage: { status: 'warn' },
    }),
    'error',
  );
  assert.equal(
    computeOverallStatus({
      database: { status: 'ok' },
      storage: { status: 'error' },
    }),
    'warn',
  );
  assert.equal(
    computeOverallStatus({
      database: { status: 'ok' },
      authentication: { status: 'ok' },
      functions: { status: 'ok' },
    }),
    'ok',
  );
});
