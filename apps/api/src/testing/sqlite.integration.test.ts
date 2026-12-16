import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { Secret, TOTP } from 'otpauth';
import { decode, encode } from 'jpeg-js';
import { expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { configureSqlite, createPrisma } from '../db.js';
import { hashPassword } from '../modules/auth/password.js';
import { PrismaUserRepository } from '../modules/auth/user.repository.prisma.js';
import { hashDeviceToken } from '../modules/auth/device-token.js';
import { faceModel } from '../modules/biometrics/face-policy.js';
import { FaceVault } from '../modules/biometrics/face-vault.js';

it('la migración no borra checadas si ya existían identificadores duplicados', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE att_punches (companyId TEXT, offlineId TEXT);');
    db.exec("INSERT INTO att_punches VALUES ('empresa', 'mismo-id'), ('empresa', 'mismo-id');");
    const migration = await readFile(new URL('../../prisma/migrations/20261214160000_idempotencia_empresa/migration.sql', import.meta.url), 'utf8');
    expect(() => db.exec(migration)).toThrow();
    expect(db.prepare('SELECT COUNT(*) AS total FROM att_punches').get()).toMatchObject({ total: 2 });
  } finally { db.close(); }
});

it('guarda checadas y MFA en SQLite y limita cada archivo a una empresa', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'relo-sqlite-'));
  const path = join(directory, 'test.sqlite');
  const snapshot = join(directory, 'respaldo.sqlite');
  const url = pathToFileURL(path).href;
  const migrationsDir = new URL('../../prisma/migrations/', import.meta.url);
  const entries = (await readdir(migrationsDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const initial = new DatabaseSync(path);
  try {
    for (const folder of entries) {
      const sql = await readFile(new URL(`${folder}/migration.sql`, migrationsDir), 'utf8');
      initial.exec(sql);
    }
  } finally {
    initial.close();
  }
  const db = createPrisma(url);
  await configureSqlite(db);
  // Estas pruebas envejecen o borran checadas a propósito; en operación esta tabla está siempre vacía.
  await db.$executeRawUnsafe('INSERT INTO integrity_override (id) VALUES (1)');
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: url, MFA_REQUIRED: 'true',
    JWT_SECRET: randomUUID() + randomUUID(), LOG_LEVEL: 'error',
  });
  const app = await buildApp({ config, db, users: new PrismaUserRepository(db) });
  try {
    const company = await db.company.create({ data: { name: 'Una empresa' } });
    await expect(db.company.create({ data: { name: 'Otra empresa' } })).rejects.toThrow();
    await expect(db.company.create({ data: { name: 'Otra empresa', instanceSlot: 2 } })).rejects.toThrow();
    const branch = await db.branch.create({
      data: { companyId: company.id, name: 'Matriz', lat: 19.432608, lng: -99.133209, radiusMeters: 100, maxAccuracyMeters: 80 },
    });
    const employee = await db.employee.create({
      data: { companyId: company.id, branchId: branch.id, number: '0001', name: 'Ana', dailySalary: 551.25,
        workMode: 'MULTI_BRANCH', allowedBranchIds: [branch.id] },
    });
    const password = 'Prueba#SQLite2026';
    const passwordHash = await hashPassword(password);
    await db.user.createMany({ data: [
      { companyId: company.id, email: 'rh@demo.test', name: 'RH', role: 'HR', passwordHash },
      { companyId: company.id, email: 'ana@demo.test', name: 'Ana', role: 'EMPLOYEE', employeeId: employee.id, passwordHash },
    ] });
    const login = (email: string) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
    const verify = (ticket: string, code: string) =>
      app.inject({ method: 'POST', url: '/api/v1/auth/mfa', payload: { ticket, code } });
    const first = await login('rh@demo.test');
    expect(first.statusCode, first.body).toBe(200);
    const enrollment = first.json<{ ticket: string; setup: { secret: string } }>();
    const generator = new TOTP({ secret: Secret.fromBase32(enrollment.setup.secret) });
    const enrollmentResult = await verify(enrollment.ticket, generator.generate());
    expect(enrollmentResult.statusCode, enrollmentResult.body).toBe(200);
    const { accessToken, recoveryCodes } = enrollmentResult.json<{ accessToken: string; recoveryCodes: string[] }>();
    const second = (await login('rh@demo.test')).json<{ ticket: string }>();
    expect((await verify(second.ticket, recoveryCodes[0]!)).statusCode).toBe(200);
    expect((await verify(second.ticket, recoveryCodes[0]!)).statusCode).toBe(401);

    const list = await app.inject({ url: '/api/v1/employees', headers: { authorization: `Bearer ${accessToken}` } });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json()).toMatchObject([{ name: 'Ana', dailySalary: 551.25, allowedBranchIds: [branch.id] }]);

    const badTz = await app.inject({
      method: 'PATCH', url: '/api/v1/company', headers: { authorization: `Bearer ${accessToken}` },
      payload: { timezone: 'Zona/Inexistente' },
    });
    expect(badTz.statusCode).toBe(400);

    const updatedCompany = await app.inject({
      method: 'PATCH', url: '/api/v1/company', headers: { authorization: `Bearer ${accessToken}` },
      payload: { name: 'Distribuidora del Bajío', rfc: 'dba210310xy4', timezone: 'America/Monterrey', state: 'Nuevo León', weekStartsOn: 1 },
    });
    expect(updatedCompany.statusCode, updatedCompany.body).toBe(200);
    expect(updatedCompany.json()).toEqual({
      id: company.id,
      name: 'Distribuidora del Bajío',
      rfc: 'DBA210310XY4',
      legalName: null,
      employerRegistration: null,
      timezone: 'America/Monterrey',
      state: 'Nuevo León',
      weekStartsOn: 1,
    });
    const currentCompany = await app.inject({ url: '/api/v1/company', headers: { authorization: `Bearer ${accessToken}` } });
    expect(currentCompany.statusCode).toBe(200);
    expect(currentCompany.json()).toMatchObject({ name: 'Distribuidora del Bajío', rfc: 'DBA210310XY4', state: 'Nuevo León' });

    const fkPragma = await db.$queryRaw<Array<{ foreign_keys: bigint | number }>>`PRAGMA foreign_keys`;
    expect(Number(fkPragma[0]?.foreign_keys)).toBe(1);
    const syncPragma = await db.$queryRaw<Array<{ synchronous: bigint | number }>>`PRAGMA synchronous`;
    expect(Number(syncPragma[0]?.synchronous)).toBe(2);
    const session = (await login('ana@demo.test')).json<{ accessToken: string }>();
    const consent = await app.inject({
      method: 'POST', url: '/api/v1/punches/consent', headers: { authorization: `Bearer ${session.accessToken}` },
      payload: { noticeVersion: 'LFPDPPP-2026.1', purposes: ['GEOLOCATION', 'BIOMETRY'] },
    });
    expect(consent.statusCode, consent.body).toBe(200);
    expect(consent.json()).toHaveLength(2);

    const punch = await app.inject({
      method: 'POST', url: '/api/v1/punches', headers: { authorization: `Bearer ${session.accessToken}` },
      payload: { type: 'IN', lat: 19.43262, lng: -99.13321, accuracy: 14 },
    });
    expect(punch.statusCode, punch.body).toBe(201);
    expect(punch.json()).toMatchObject({ companyId: company.id, employeeId: employee.id, status: 'REVIEW' });

    const todayRes = await app.inject({
      url: '/api/v1/punches/today', headers: { authorization: `Bearer ${session.accessToken}` },
    });
    expect(todayRes.statusCode, todayRes.body).toBe(200);
    expect(todayRes.json()).toMatchObject({ suggestedType: 'OUT', punches: [{ id: punch.json<{ id: string }>().id }] });

    const stationEmployee = await db.employee.create({
      data: { companyId: company.id, branchId: branch.id, number: '0002', name: 'Luis', dailySalary: 550 },
    });
    const deviceToken = Buffer.alloc(32, 71).toString('base64url');
    const device = await db.device.create({
      data: { companyId: company.id, branchId: branch.id, name: 'Estación', locationMode: 'FIXED', tokenHash: hashDeviceToken(deviceToken) },
    });
    const identity = { companyId: company.id, employeeId: stationEmployee.id, model: faceModel };
    const embedding = [1, ...Array<number>(1023).fill(0)];
    const vault = new FaceVault(Buffer.alloc(32, 70));
    const jpeg = (value: number) => encode({
      width: 8, height: 8, data: Buffer.from(Array.from({ length: 64 }, () => [value, value, value, 255]).flat()),
    }, 90).data;
    await db.faceProfile.create({
      data: { ...identity, noticeVersion: 'prueba',
        enrolledBy: (await db.user.findUniqueOrThrow({ where: { email: 'rh@demo.test' } })).id,
        sealed: Uint8Array.from(vault.seal(identity, [embedding])),
        referencePhoto: Uint8Array.from(vault.sealReference(identity, jpeg(120))) },
    });
    const station = await buildApp({ config, db, users: new PrismaUserRepository(db), biometrics: {
      vault, analyzer: { async analyze(frames) {
        return frames.map((image) => {
          const red = decode(image).data[0]!;
          const weak = [.57, Math.sqrt(1 - .57 ** 2), ...Array<number>(1022).fill(0)];
          return { embedding: red < 10 ? [0, 1, ...Array<number>(1022).fill(0)] : red >= 16 && red < 20 ? weak : embedding,
            live: red >= 10 && red < 16 ? .1 : .95, real: .95, yaw: red < 80 ? -.35 : red > 175 ? .35 : 0 };
        });
      } },
    } });
    try {
      const headers = { 'x-device-token': deviceToken };
      const profilesUrl = '/api/v1/punches/offline-profiles';
      expect((await station.inject({ url: profilesUrl })).statusCode).toBe(401);
      const provision = await station.inject({ url: profilesUrl, headers });
      expect(provision.statusCode, provision.body).toBe(200);
      expect(provision.headers['cache-control']).toContain('no-store');
      expect(provision.json()).toEqual({ model: faceModel, profiles: [{ employeeId: stationEmployee.id, templates: [embedding] }] });
      await db.employee.update({ where: { id: stationEmployee.id }, data: { active: false } });
      expect((await station.inject({ url: profilesUrl, headers })).json()).toEqual({ model: faceModel, profiles: [] });
      await db.employee.update({ where: { id: stationEmployee.id }, data: { active: true } });
      await db.device.update({ where: { id: device.id }, data: { active: false } });
      expect((await station.inject({ url: profilesUrl, headers })).statusCode).toBe(401);
      await db.device.update({ where: { id: device.id }, data: { active: true } });
      const frame = (value: number) => jpeg(value).toString('base64');
      const framesFor = (turn: string) => [frame(120), frame(turn === 'LEFT' ? 25 : 225), frame(120)];
      const challengeResponse = await station.inject({ method: 'POST', url: '/api/v1/punches/challenge', headers, payload: {} });
      expect(challengeResponse.statusCode, challengeResponse.body).toBe(200);
      const challenge = challengeResponse.json<{ id: string; turn: string }>();
      const location = { type: 'IN', automatic: true, lat: 19.43262, lng: -99.13321, accuracy: 14 };
      const payload = { ...location, offlineId: randomUUID(),
        faceProof: { challengeId: challenge.id, frames: framesFor(challenge.turn) } };
      const send = (data: object) => station.inject({ method: 'POST', url: '/api/v1/punches', headers, payload: data });
      const [firstSend, secondSend] = await Promise.all([send(payload), send(payload)]);
      const [recorded, replay] = firstSend.statusCode === 201 ? [firstSend, secondSend] : [secondSend, firstSend];
      expect(recorded.statusCode, recorded.body).toBe(201);
      expect(recorded.json()).toMatchObject({ type: 'IN', status: 'OK', employeeId: stationEmployee.id });
      expect(replay.statusCode, replay.body).toBe(200);
      expect(replay.json()).toEqual(recorded.json());
      expect(await db.punch.count({ where: { deviceId: device.id } })).toBe(1);
      const changed = await send({ ...payload, lat: 19.44 });
      expect(changed.statusCode, changed.body).toBe(409);
      const secondToken = Buffer.alloc(32, 72).toString('base64url');
      await db.device.create({ data: { companyId: company.id, branchId: branch.id, name: 'Otra estación', locationMode: 'FIXED', tokenHash: hashDeviceToken(secondToken) } });
      const otherDevice = await station.inject({ method: 'POST', url: '/api/v1/punches', headers: { 'x-device-token': secondToken }, payload });
      expect(otherDevice.statusCode, otherDevice.body).toBe(409);
      await expect(db.punch.create({ data: { companyId: company.id, employeeId: employee.id, branchId: branch.id,
        offlineId: payload.offlineId, type: 'IN', status: 'OK' } })).rejects.toThrow();

      const localEvent = { offlineId: randomUUID(), employeeId: stationEmployee.id, type: 'IN',
        capturedAt: new Date(Date.now() - 3 * 86400_000).toISOString(), location: { lat: 19.43262, lng: -99.13321, accuracy: 14 } };
      const syncLocal = (data: object, auth: Record<string, string> = headers) => station.inject({ method: 'POST', url: '/api/v1/punches/offline-local', headers: auth, payload: data });
      expect((await syncLocal(localEvent, {})).statusCode).toBe(401);
      expect((await syncLocal({ ...localEvent, photo: frame(120) })).statusCode).toBe(400);
      const [localA, localB] = await Promise.all([syncLocal(localEvent), syncLocal(localEvent)]);
      expect([localA.statusCode, localB.statusCode].sort()).toEqual([200, 201]);
      expect(localA.json().punch.id).toBe(localB.json().punch.id);
      expect(localA.json()).toMatchObject({ eventId: localEvent.offlineId, punch: { status: 'OK', reason: null, hasReviewPhoto: false } });
      expect((await syncLocal({ ...localEvent, type: 'OUT' })).statusCode).toBe(409);
      expect((await syncLocal(localEvent, { 'x-device-token': secondToken })).statusCode).toBe(409);
      expect((await syncLocal({ ...localEvent, offlineId: randomUUID(), capturedAt: new Date(Date.now() + 600_000).toISOString() })).statusCode).toBe(400);
      const noLocation = await syncLocal({ ...localEvent, offlineId: randomUUID(), location: null });
      expect(noLocation.statusCode, noLocation.body).toBe(201);
      expect(noLocation.json()).toMatchObject({ punch: { status: 'REVIEW', reason: 'OFFLINE_LOCATION_UNAVAILABLE', lat: null } });
      const outsideLocal = await syncLocal({ ...localEvent, offlineId: randomUUID(), location: { ...localEvent.location, lat: 20 } });
      expect(outsideLocal.statusCode, outsideLocal.body).toBe(201);
      expect(outsideLocal.json()).toMatchObject({ punch: { status: 'REJECTED', reason: 'OUTSIDE_GEOFENCE' } });
      const review = await station.inject({ method: 'PATCH', url: '/api/v1/punches/offline-review', headers: { authorization: `Bearer ${accessToken}` },
        payload: { ids: [localA.json<{ punch: { id: string } }>().punch.id], note: 'Intento de aprobación masiva' } });
      expect(review.statusCode).toBe(409);
      await db.punch.deleteMany({ where: { id: { in: [localA.json<{ punch: { id: string } }>().punch.id, noLocation.json<{ punch: { id: string } }>().punch.id, outsideLocal.json<{ punch: { id: string } }>().punch.id] } } });

      // El modo anónimo «x-mobile-station» ya no existe: se prueba con el equipo vinculado.
      const mobileHeaders = headers;
      const anonymousPhone = await station.inject({ method: 'POST', url: '/api/v1/punches/challenge', headers: { 'x-mobile-station': '1' }, payload: {} });
      expect(anonymousPhone.statusCode).toBe(401);
      const mobileChallenge = async () => {
        const response = await station.inject({ method: 'POST', url: '/api/v1/punches/challenge', headers: mobileHeaders, payload: {} });
        expect(response.statusCode, response.body).toBe(200);
        return response.json<{ id: string; turn: string }>();
      };
      const outsideChallenge = await mobileChallenge();
      const mobileSend = (data: object) => station.inject({ method: 'POST', url: '/api/v1/punches', headers: mobileHeaders, payload: data });
      const outside = await mobileSend({ ...location, lat: 20, offlineId: randomUUID(),
        faceProof: { challengeId: outsideChallenge.id, frames: framesFor(outsideChallenge.turn) } });
      expect(outside.statusCode, outside.body).toBe(201);
      expect(outside.json()).toMatchObject({ status: 'REJECTED', reason: 'OUTSIDE_GEOFENCE' });
      const reused = await mobileSend({ ...location, offlineId: randomUUID(),
        faceProof: { challengeId: outsideChallenge.id, frames: framesFor(outsideChallenge.turn) } });
      expect(reused.statusCode).toBe(409);
      await db.punch.update({ where: { id: recorded.json<{ id: string }>().id }, data: { at: new Date(Date.now() - 180_000) } });
      const insideChallenge = await mobileChallenge();
      const inside = await mobileSend({ ...location, offlineId: randomUUID(),
        faceProof: { challengeId: insideChallenge.id, frames: framesFor(insideChallenge.turn) } });
      expect(inside.statusCode, inside.body).toBe(201);
      expect(inside.json()).toMatchObject({ status: 'OK', employeeId: stationEmployee.id });
      const missingProof = await mobileSend({ ...location, offlineId: randomUUID() });
      expect(missingProof.statusCode).toBe(400);
      const failedChallenge = await mobileChallenge();
      const weakPresence = await mobileSend({ ...location, offlineId: randomUUID(),
        faceProof: { challengeId: failedChallenge.id, frames: [frame(120), frame(12), frame(120)] } });
      expect(weakPresence.statusCode).toBe(400);
      const anonymous = await station.inject({ method: 'POST', url: '/api/v1/punches/challenge', payload: {} });
      expect(anonymous.statusCode).toBe(401);

      const autoPayload = { photo: frame(120), lat: 19.43262, lng: -99.13321, accuracy: 14 };
      const auto = (data: object, auth: Record<string, string> = mobileHeaders) => station.inject({ method: 'POST', url: '/api/v1/punches/automatic-face', headers: auth, payload: data });
      expect((await auto(autoPayload, {})).statusCode).toBe(401);
      expect((await auto({ ...autoPayload, photo: frame(0) })).statusCode).toBe(409);
      expect((await auto({ ...autoPayload, photo: frame(12) })).statusCode).toBe(400);
      await db.punch.update({ where: { id: inside.json<{ id: string }>().id }, data: { at: new Date(Date.now() - 180_000) } });
      const outOfRange = await auto({ ...autoPayload, lat: 20 });
      expect(outOfRange.statusCode, outOfRange.body).toBe(403);
      const attemptId = randomUUID();
      const autoResult = await auto({ ...autoPayload, attemptId });
      expect(autoResult.statusCode, autoResult.body).toBe(201);
      expect(autoResult.json()).toMatchObject({ status: 'OK', employeeId: stationEmployee.id });
      const autoRetry = await auto({ ...autoPayload, attemptId });
      expect(autoRetry.statusCode, autoRetry.body).toBe(200);
      expect(autoRetry.json().id).toBe(autoResult.json().id);
      expect((await auto({ ...autoPayload, attemptId, lat: 20 })).statusCode).toBe(409);
      expect((await auto(autoPayload)).statusCode).toBe(409);
      const beforeHundred = await db.punch.count({ where: { companyId: company.id, employeeId: stationEmployee.id, status: 'OK' } });
      const historical = Array.from({ length: 99 - beforeHundred }, () => ({ companyId: company.id, employeeId: stationEmployee.id,
        branchId: branch.id, type: 'IN' as const, status: 'OK' as const, at: new Date(Date.now() - 86400_000), note: 'test-contador-100' }));
      await db.punch.createMany({ data: historical });
      await db.punch.update({ where: { id: autoResult.json<{ id: string }>().id }, data: { at: new Date(Date.now() - 180_000) } });
      const hundredth = await auto(autoPayload);
      expect(hundredth.statusCode, hundredth.body).toBe(428);
      const hundredChallenge = hundredth.json<{ challenge: { id: string; turn: string } }>().challenge;
      const hundredPayload = { ...location, offlineId: randomUUID(),
        faceProof: { challengeId: hundredChallenge.id, frames: framesFor(hundredChallenge.turn) } };
      const completedHundred = await mobileSend(hundredPayload);
      expect(completedHundred.statusCode, completedHundred.body).toBe(201);
      expect(completedHundred.json()).toMatchObject({ status: 'OK', employeeId: stationEmployee.id });
      const hundredRetry = await mobileSend(hundredPayload);
      expect(hundredRetry.statusCode, hundredRetry.body).toBe(200);
      expect(hundredRetry.json().id).toBe(completedHundred.json().id);
      await db.punch.delete({ where: { id: completedHundred.json<{ id: string }>().id } });
      await db.punch.deleteMany({ where: { note: 'test-contador-100' } });
      const weakMatch = await auto({ ...autoPayload, photo: frame(18) });
      expect(weakMatch.statusCode, weakMatch.body).toBe(201);
      expect(weakMatch.json()).toMatchObject({ status: 'OK', reason: null, hasReviewPhoto: false });
      await db.punch.delete({ where: { id: weakMatch.json<{ id: string }>().id } });
      const secondIdentity = { companyId: company.id, employeeId: employee.id, model: faceModel };
      await db.faceProfile.create({ data: { ...secondIdentity, noticeVersion: 'prueba',
        enrolledBy: (await db.user.findUniqueOrThrow({ where: { email: 'rh@demo.test' } })).id,
        sealed: Uint8Array.from(vault.seal(secondIdentity, [embedding])),
        referencePhoto: Uint8Array.from(vault.sealReference(secondIdentity, jpeg(120))) } });
      const uncertain = await auto(autoPayload);
      expect(uncertain.statusCode, uncertain.body).toBe(201);
      expect(uncertain.json()).toMatchObject({ status: 'OK', reason: null, hasReviewPhoto: false });
      await db.punch.delete({ where: { id: uncertain.json<{ id: string }>().id } });
      await db.faceProfile.delete({ where: { employeeId: employee.id } });

      await db.companySettings.upsert({ where: { companyId: company.id }, create: { companyId: company.id, optionalModules: { fakeGpsHeuristics: true } }, update: { optionalModules: { fakeGpsHeuristics: true } } });
      const offlineCapturedAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const offline = await send({ ...location, accuracy: 0, offlineId: randomUUID(), offlineCapturedAt,
        offlineFaceProof: { turn: 'LEFT', frames: framesFor('LEFT') } });
      expect(offline.statusCode, offline.body).toBe(201);
      expect(offline.json()).toMatchObject({ status: 'REVIEW', reason: 'SUSPICIOUS_GPS', offlineCapturedAt, hasReviewPhoto: true });
      const offlineId = offline.json<{ id: string }>().id;
      expect((await db.punch.findUniqueOrThrow({ where: { id: offlineId } })).reviewPhoto).toBeNull();
      const evidence = await station.inject({ url: `/api/v1/punches/${offlineId}/evidence`, headers: { authorization: `Bearer ${accessToken}` } });
      expect(evidence.statusCode, evidence.body).toBe(200);
      expect(evidence.json<{ reviewPhoto: string | null }>().reviewPhoto).toBeTruthy();
      const restarted = await buildApp({ config, db, users: new PrismaUserRepository(db), biometrics: { vault,
        analyzer: { async analyze() { return []; } } } });
      try {
        const afterRestart = await restarted.inject({ url: `/api/v1/punches/${offlineId}/evidence`, headers: { authorization: `Bearer ${accessToken}` } });
        expect(afterRestart.statusCode, afterRestart.body).toBe(200);
        expect(afterRestart.json()).toMatchObject({ reviewPhoto: null });
      } finally { await restarted.close(); }
      const approve = await station.inject({
        method: 'PATCH', url: `/api/v1/punches/${offlineId}/review`, headers: { authorization: `Bearer ${accessToken}` },
        payload: { status: 'OK', note: 'Ubicación validada en la estación' },
      });
      expect(approve.statusCode, approve.body).toBe(200);
      expect(approve.json()).toMatchObject({ status: 'OK' });
    } finally {
      await station.close();
    }

    const liveFile = new DatabaseSync(path, { readOnly: true });
    try { await backup(liveFile, snapshot); } finally { liveFile.close(); }
    const restored = createPrisma(pathToFileURL(snapshot).href);
    try {
      expect(await restored.company.count()).toBe(1);
      expect(await restored.punch.count()).toBe(6);
    } finally { await restored.$disconnect(); }
  } finally {
    await app.close();
    await db.$disconnect();
    for (const file of [path, snapshot]) {
      await rm(file, { force: true });
      await rm(`${file}-wal`, { force: true });
      await rm(`${file}-shm`, { force: true });
    }
    await rmdir(directory);
  }
}, 45_000);
