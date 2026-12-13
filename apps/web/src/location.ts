export function currentLocation(permissionMessage: string): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error('Abre el sitio con HTTPS para usar tu ubicación.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      (error) => reject(new Error(error.code === 1 ? permissionMessage
        : 'No se pudo encontrar tu ubicación. Activa la ubicación y vuelve a intentarlo.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}
