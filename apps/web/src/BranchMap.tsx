import { useEffect, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { isStandalone } from './offline-mode.js';

const mexicoCity: L.LatLngTuple = [19.432608, -99.133209];
const tiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

interface MapProps {
  lat: number | null;
  lng: number | null;
  radius: number;
  onPick: (lat: number, lng: number) => void;
}

export default function BranchMap({ lat, lng, radius, onPick }: MapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const circle = useRef<L.Circle | null>(null);
  const onPickRef = useRef(onPick);
  useEffect(() => { onPickRef.current = onPick; }, [onPick]);
  useEffect(() => {
    if (!container.current) return;
    // El formulario desmonta el mapa al guardar. Evita dejar transiciones
    // activas que intenten mover un panel que Leaflet ya eliminó.
    const instance = L.map(container.current, {
      maxBounds: [[-85, -180], [85, 180]], minZoom: 2, zoomAnimation: false, fadeAnimation: false,
    });
    map.current = instance;
    instance.setView(mexicoCity, 13);
    // Sin internet (versión independiente) no se piden mosaicos: el mapa queda en blanco, solo con el círculo y los puntos.
    if (isStandalone()) container.current.classList.add('no-tiles');
    else L.tileLayer(tiles, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    instance.on('click', ({ latlng }: L.LeafletMouseEvent) => {
      const point = latlng.wrap();
      onPickRef.current(Number(point.lat.toFixed(6)), Number(point.lng.toFixed(6)));
    });
    return () => {
      instance.remove();
      map.current = null;
      circle.current = null;
    };
  }, []);
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (lat === null || lng === null || radius <= 0) {
      circle.current?.remove();
      circle.current = null;
      return;
    }
    const point: L.LatLngTuple = [lat, lng];
    if (!circle.current) {
      instance.setView(point, 16);
      circle.current = L.circle(point, { color: '#08734d', fillOpacity: .22, radius, interactive: false }).addTo(instance);
    } else {
      circle.current.setLatLng(point).setRadius(radius);
      if (!instance.getBounds().contains(point)) instance.panTo(point, { animate: false });
    }
  }, [lat, lng, radius]);
  return <div className="branch-map" ref={container} aria-label="Mapa de la geocerca" />;
}
