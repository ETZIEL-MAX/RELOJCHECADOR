/// <reference lib="webworker" />
import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { api, browserSession, temporaryPunchError } from './api.js';
import { listOfflinePunches, listStationPunches, punchSyncSource, punchSyncTag, removeOfflinePunch, sendStationPunch } from './offline-punches.js';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  addEventListener(type: 'sync', listener: (event: ExtendableEvent & { tag: string }) => void): void;
};

precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));
void self.skipWaiting();
self.addEventListener('activate', (event: ExtendableEvent) => event.waitUntil(self.clients.claim()));

async function syncPunches() {
  const [station, employee] = await Promise.all([punchSyncSource('station'), punchSyncSource('employee')]);
  let retry = false;
  if (station) {
    for (const punch of await listStationPunches(station)) {
      try {
        const receipt = await sendStationPunch(station, punch);
        if (receipt.id) await removeOfflinePunch(punch.input.offlineId);
      } catch (error) {
        if (temporaryPunchError(error)) { retry = true; break; }
      }
    }
  }
  if (employee) {
    try {
      const user = await api.me(browserSession, AbortSignal.timeout(8_000));
      if (user.role === 'EMPLOYEE' && `${user.companyId}:${user.id}` === employee) {
        for (const input of await listOfflinePunches(employee)) {
          const receipt = await api.punch(input, { token: browserSession }, AbortSignal.timeout(20_000));
          if (receipt.id) await removeOfflinePunch(input.offlineId);
        }
      }
    } catch (error) {
      if (temporaryPunchError(error)) retry = true;
    }
  }
  if (retry) throw new Error('Quedan checadas pendientes de sincronizar.');
}

self.addEventListener('sync', (event) => {
  if (event.tag === punchSyncTag) event.waitUntil(syncPunches());
});
