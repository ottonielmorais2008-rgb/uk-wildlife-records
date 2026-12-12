import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { WildlifeRecord } from "../lib/gbif";
import { describeBasis, describeLicence, formatEventDate, occurrenceUrl } from "../lib/format";

const UK_CENTRE: L.LatLngExpression = [54.5, -3.2];
const UK_ZOOM = 5;

export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

interface Props {
  records: WildlifeRecord[];
  focusKey?: number;
  label: string;
}

/** Popup content built with DOM methods and textContent, so text from GBIF is never parsed as HTML. */
function popupContent(record: WildlifeRecord): HTMLElement {
  const box = document.createElement("div");
  const line = (text: string, strong = false) => {
    const p = document.createElement("p");
    if (strong) {
      const b = document.createElement("strong");
      b.textContent = text;
      p.append(b);
    } else p.textContent = text;
    box.append(p);
  };
  line(formatEventDate(record.eventDate) ?? "Date not recorded", true);
  line(record.datasetName ?? "Dataset not named");
  line(describeBasis(record.basisOfRecord));
  line(`Licence: ${describeLicence(record.license).label}`);
  const link = document.createElement("a");
  link.href = occurrenceUrl(record.key);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "View record on GBIF";
  box.append(link);
  return box;
}

export function RecordsMap({ records, focusKey, label }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef(new Map<number, L.CircleMarker>());

  useEffect(() => {
    if (!containerRef.current) return;
    const map = L.map(containerRef.current, { center: UK_CENTRE, zoom: UK_ZOOM, keyboard: true, scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: OSM_ATTRIBUTION }).addTo(map);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();
    for (const record of records) {
      const marker = L.circleMarker([record.latitude, record.longitude], {
        radius: 6,
        color: "#0b3d62",
        weight: 2,
        fillColor: "#ffbf47",
        fillOpacity: 0.85,
      }).bindPopup(() => popupContent(record));
      marker.addTo(layer);
      markersRef.current.set(record.key, marker);
    }
    if (records.length > 0) {
      const bounds = L.latLngBounds(records.map((r) => [r.latitude, r.longitude] as L.LatLngTuple));
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 10 });
    } else {
      map.setView(UK_CENTRE, UK_ZOOM);
    }
  }, [records]);

  useEffect(() => {
    if (focusKey === undefined) return;
    const marker = markersRef.current.get(focusKey);
    const map = mapRef.current;
    if (!marker || !map) return;
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 10));
    marker.openPopup();
  }, [focusKey, records]);

  return (
    <div className="map-wrap">
      <p className="hint" id="map-help">
        Each circle is one record; select a circle to see its details. Use the arrow keys and + and − to move and zoom once the
        map has focus. The list view shows the same records with full details.
      </p>
      <div ref={containerRef} className="map" role="region" aria-label={label} aria-describedby="map-help" data-testid="records-map" />
    </div>
  );
}
