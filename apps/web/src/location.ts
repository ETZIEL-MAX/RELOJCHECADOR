export function currentLocation(permissionMessage: string): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error('Abre el sitio con HTTPS para usar tu ubicación.'));
      return;
    }
    const failure = (error: GeolocationPositionError) => reject(new Error(error.code === 1 ? permissionMessage
      : 'No se pudo obtener la ubicación. Actívala en el dispositivo, permite el acceso en el navegador y vuelve a intentar. Si estás configurando una sucursal, puedes marcarla en el mapa.'));
    const success = ({ coords }: GeolocationPosition) => resolve(coords);
    navigator.geolocation.getCurrentPosition(success, (error) => {
      if (error.code === 1) { failure(error); return; }
      navigator.geolocation.getCurrentPosition(success, failure, { enableHighAccuracy: false, timeout: 15_000, maximumAge: 0 });
    }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 });
  });
}
