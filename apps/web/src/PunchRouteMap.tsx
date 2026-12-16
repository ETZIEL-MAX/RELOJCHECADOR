import { useEffect, useRef } from 'react';
import type { PunchDto } from '@relochecador/shared';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { isStandalone } from './offline-mode.js';

const mexicoCity: L.LatLngTuple = [19.432608, -99.133209];
const tiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const shortTime = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' });

interface RouteMapProps {
  punches: PunchDto[];
  labels: Record<PunchDto['type'], string>;
  statusLabels: Record<PunchDto['status'], string>;
}

export default function PunchRouteMap({ punches, labels, statusLabels }: RouteMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, {
      maxBounds: [[-85, -180], [85, 180]], minZoom: 2, zoomAnimation: false, fadeAnimation: false,
    });
    map.current = instance;
    instance.setView(mexicoCity, 12);
    // Sin internet (versión independiente) no se piden mosaicos: el mapa queda en blanco, solo con el círculo y los puntos.
    if (isStandalone()) container.current.classList.add('no-tiles');
    else L.tileLayer(tiles, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    overlay.current = L.layerGroup().addTo(instance);
    return () => {
      instance.remove();
      map.current = null;
      overlay.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    const group = overlay.current;
    if (!instance || !group) return;
    group.clearLayers();

    const located = punches
      .filter((p): p is PunchDto & { lat: number; lng: number } => p.lat !== null && p.lng !== null)
      .sort((a, b) => a.at.localeCompare(b.at));
    if (located.length === 0) return;

    const byEmployee = new Map<string, L.LatLngTuple[]>();
    const allCoords: L.LatLngTuple[] = [];

    located.forEach((punch, index) => {
      const point: L.LatLngTuple = [punch.lat, punch.lng];
      allCoords.push(point);
      const track = byEmployee.get(punch.employeeId) ?? [];
      track.push(point);
      byEmployee.set(punch.employeeId, track);

      const statusClass = `status-${punch.status.toLowerCase()}`;
      const icon = L.divIcon({
        className: 'route-pin-wrap',
        html: `<span class="route-pin ${statusClass}">${index + 1}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const who = punch.employeeName ?? punch.employeeNumber ?? punch.employeeId;
      const place = punch.clientSiteName ?? punch.branchName ?? '';
      const marker = L.marker(point, { icon, title: `${index + 1}. ${labels[punch.type]} · ${who}` });
      const popup = document.createElement('div');
      const heading = document.createElement('strong');
      heading.textContent = `${index + 1}. ${labels[punch.type]}`;
      const details = document.createElement('div');
      details.textContent = `${who} · ${shortTime.format(new Date(punch.at))} · ${statusLabels[punch.status]}${place ? ` · ${place}` : ''}`;
      popup.append(heading, details);
      if (punch.note) {
        const note = document.createElement('small');
        note.textContent = punch.note;
        popup.append(note);
      }
      marker.bindPopup(popup);
      marker.addTo(group);
    });

    for (const track of byEmployee.values()) {
      if (track.length >= 2) {
        L.polyline(track, { color: '#176041', weight: 3, opacity: 0.78, dashArray: '6 6' }).addTo(group);
      }
    }

    if (allCoords.length === 1) {
      instance.setView(allCoords[0]!, 15, { animate: false });
    } else {
      instance.fitBounds(L.latLngBounds(allCoords), { padding: [28, 28], maxZoom: 16, animate: false });
    }
  }, [punches, labels, statusLabels]);

  return <div className="branch-map" ref={container} aria-label="Mapa de ruta de checadas" />;
}
