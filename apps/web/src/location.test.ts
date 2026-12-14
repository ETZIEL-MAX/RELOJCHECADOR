import { afterEach, expect, it, vi } from 'vitest';
import { currentLocation } from './location.js';

afterEach(() => vi.unstubAllGlobals());

it('vuelve a intentar sin alta precisión si el GPS no responde', async () => {
  const coordinates = { latitude: 19, longitude: -99, accuracy: 75 };
  const getCurrentPosition = vi.fn()
    .mockImplementationOnce((_success, failure) => failure({ code: 3 }))
    .mockImplementationOnce((success) => success({ coords: coordinates }));
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
  await expect(currentLocation('Permite ubicación')).resolves.toEqual(coordinates);
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  expect(getCurrentPosition.mock.calls[1]?.[2]).toMatchObject({ enableHighAccuracy: false, maximumAge: 0 });
});

it('no vuelve a solicitar la ubicación si se negó el permiso', async () => {
  const getCurrentPosition = vi.fn((_success, failure) => failure({ code: 1 }));
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
  await expect(currentLocation('Permite ubicación')).rejects.toThrow('Permite ubicación');
  expect(getCurrentPosition).toHaveBeenCalledTimes(1);
});
