import { expect, test } from '@playwright/test';
import type * as QueueModule from '../src/offline-punches.js';

test('conserva cifrada una checada sin foto y la reenvía sin duplicarla si se pierde la respuesta', async ({ page }) => {
  const token = Buffer.alloc(32, 47).toString('base64url');
  const event = { offlineId: crypto.randomUUID(), employeeId: crypto.randomUUID(), type: 'IN' as const,
    capturedAt: new Date().toISOString(), location: { lat: 19.43262, lng: -99.13321, accuracy: 14 } };
  let requests = 0;
  await page.route('**/api/v1/punches/offline-local', async (route) => {
    requests++;
    if (requests === 1) { await route.abort(); return; }
    await route.fulfill({ status: 200, json: { eventId: event.offlineId, punch: {
      id: crypto.randomUUID(), companyId: crypto.randomUUID(), employeeId: event.employeeId, branchId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(), type: event.type, at: new Date().toISOString(), offlineCapturedAt: event.capturedAt,
      lat: event.location.lat, lng: event.location.lng, accuracy: event.location.accuracy, distanceM: 5,
      status: 'REVIEW', reason: 'OFFLINE_UNVERIFIED',
    } } });
  });
  await page.goto('/');
  await page.evaluate(async ({ token, event }) => {
    const path = '/src/offline-punches.ts';
    const queue = await import(/* @vite-ignore */ path) as typeof QueueModule;
    await queue.saveLocalRecognizedPunch(token, event);
  }, { token, event });
  const rejectedWrites = await page.evaluate(async ({ token, event }) => {
    const path = '/src/offline-punches.ts';
    const queue = await import(/* @vite-ignore */ path) as typeof QueueModule;
    let duplicateRejected = false; let photoRejected = false;
    try { await queue.saveLocalRecognizedPunch(token, { ...event, type: 'OUT' }); } catch { duplicateRejected = true; }
    try { await queue.saveLocalRecognizedPunch(token, { ...event, offlineId: crypto.randomUUID(), photo: 'imagen' } as typeof event); } catch { photoRejected = true; }
    return { duplicateRejected, photoRejected, pending: await queue.listLocalRecognizedPunches(token) };
  }, { token, event });
  expect(rejectedWrites).toEqual({ duplicateRejected: true, photoRejected: true, pending: [event] });
  const raw = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('relochecador-offline', 2);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const entries = await new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction('punches').objectStore('punches').getAll();
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    db.close(); return JSON.stringify(entries);
  });
  expect(raw).not.toContain(event.employeeId);
  expect(raw).not.toContain(String(event.location.lat));
  await page.reload();
  const pendingAfterFailure = await page.evaluate(async (token) => {
    const path = '/src/offline-punches.ts';
    const queue = await import(/* @vite-ignore */ path) as typeof QueueModule;
    try { await queue.syncLocalRecognizedPunches(token); } catch { /* Se conserva para el siguiente intento. */ }
    return queue.listLocalRecognizedPunches(token);
  }, token);
  expect(pendingAfterFailure).toEqual([event]);
  const result = await page.evaluate(async (token) => {
    const path = '/src/offline-punches.ts';
    const queue = await import(/* @vite-ignore */ path) as typeof QueueModule;
    const [a, b] = await Promise.all([queue.syncLocalRecognizedPunches(token), queue.syncLocalRecognizedPunches(token)]);
    return { a, b, pending: await queue.listLocalRecognizedPunches(token) };
  }, token);
  expect(requests).toBe(2);
  expect(result.a[0]?.eventId).toBe(event.offlineId);
  expect(result.b[0]?.eventId).toBe(event.offlineId);
  expect(result.pending).toEqual([]);
});

test('conserva la checada si el comprobante pertenece a otro evento', async ({ page }) => {
  const token = Buffer.alloc(32, 48).toString('base64url');
  const event = { offlineId: crypto.randomUUID(), employeeId: crypto.randomUUID(), type: 'OUT' as const,
    capturedAt: new Date().toISOString(), location: null };
  await page.route('**/api/v1/punches/offline-local', async (route) => route.fulfill({ status: 200, json: {
    eventId: crypto.randomUUID(), punch: { id: crypto.randomUUID(), companyId: crypto.randomUUID(), employeeId: event.employeeId,
      branchId: crypto.randomUUID(), deviceId: crypto.randomUUID(), type: event.type, at: new Date().toISOString(),
      offlineCapturedAt: event.capturedAt, lat: null, lng: null, accuracy: null, distanceM: null,
      status: 'REVIEW', reason: 'OFFLINE_LOCATION_UNAVAILABLE' },
  } }));
  await page.goto('/');
  const result = await page.evaluate(async ({ token, event }) => {
    const path = '/src/offline-punches.ts';
    const queue = await import(/* @vite-ignore */ path) as typeof QueueModule;
    await queue.saveLocalRecognizedPunch(token, event);
    let error = '';
    try { await queue.syncLocalRecognizedPunches(token); } catch (failure) { error = String(failure); }
    return { error, pending: await queue.listLocalRecognizedPunches(token) };
  }, { token, event });
  expect(result.error).toContain('comprobante que no corresponde');
  expect(result.pending).toEqual([event]);
});
