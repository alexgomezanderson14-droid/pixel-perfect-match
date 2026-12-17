import { useEffect, useRef, useState } from "react";
import type { Lugar } from "@/content/fiestas";
import { getPenyaPhotoInlineStyle } from "@/lib/penya-photo";

type MapLibreApi = {
  Map: new (options: any) => any;
  Marker: new (options?: any) => any;
  Popup: new (options?: any) => any;
  NavigationControl: new (options?: any) => any;
};
declare global {
  interface Window { maplibregl?: MapLibreApi; }
}

let mapLibreLoader: Promise<MapLibreApi> | null = null;
function loadMapLibre(): Promise<MapLibreApi> {
  if (typeof window !== "undefined" && window.maplibregl) return Promise.resolve(window.maplibregl);
  if (!mapLibreLoader) {
    const pending = new Promise<MapLibreApi>((resolve, reject) => {
      const cssId = "festalfas-maplibre-css";
      if (!document.getElementById(cssId)) {
        const link = document.createElement("link");
        link.id = cssId;
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.css";
        document.head.appendChild(link);
      }
      const existing = document.querySelector<HTMLScriptElement>('script[data-festalfas-maplibre="true"]');
      if (existing) {
        existing.addEventListener("load", () => window.maplibregl ? resolve(window.maplibregl) : reject(new Error("MapLibre no disponible")));
        existing.addEventListener("error", () => reject(new Error("No se pudo cargar MapLibre")));
        return;
      }
      const script = document.createElement("script");
      script.src = "https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.js";
      script.async = true;
      script.dataset["festalfasMaplibre"] = "true";
      script.onload = () => window.maplibregl ? resolve(window.maplibregl) : reject(new Error("MapLibre no disponible"));
      script.onerror = () => reject(new Error("No se pudo cargar MapLibre"));
      document.head.appendChild(script);
    });
    mapLibreLoader = pending.catch((error) => { document.querySelector('script[data-festalfas-maplibre="true"]')?.remove(); mapLibreLoader = null; throw error; });
  }
  return mapLibreLoader;
}

const icons: Record<string, string> = { penya: "★", actuacion: "♪", evento: "●", recinto: "◆", servicio: "+" };
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);


function mercatorToLngLat(x: number, y: number): [number, number] {
  const origin = 20037508.342789244;
  return [
    (x / origin) * 180,
    (Math.atan(Math.exp((y / origin) * Math.PI)) * 2 - Math.PI / 2) * (180 / Math.PI),
  ];
}

function parseCatastroGml(xmlText: string): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const xml = new DOMParser().parseFromString(xmlText, "application/xml");
  if (xml.querySelector("parsererror")) return { type: "FeatureCollection", features: [] };
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  Array.from(xml.getElementsByTagNameNS("*", "Polygon")).forEach((polygon) => {
    const rings: number[][][] = [];
    const ringNodes = [
      ...Array.from(polygon.getElementsByTagNameNS("*", "exterior")),
      ...Array.from(polygon.getElementsByTagNameNS("*", "interior")),
    ];
    ringNodes.forEach((ringNode) => {
      const posList = ringNode.getElementsByTagNameNS("*", "posList")[0];
      if (!posList?.textContent) return;
      const values = posList.textContent.trim().split(/\\s+/).map(Number);
      const dimension = Number(posList.getAttribute("srsDimension") || ringNode.getAttribute("srsDimension") || "2");
      if (dimension < 2 || values.length < dimension * 4) return;
      const coordinates: number[][] = [];
      for (let i = 0; i + 1 < values.length; i += dimension) {
        if (Number.isFinite(values[i]) && Number.isFinite(values[i + 1])) coordinates.push(mercatorToLngLat(values[i], values[i + 1]));
      }
      if (coordinates.length >= 4) rings.push(coordinates);
    });
    if (rings.length && rings[0].length >= 4) {
      features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: rings } });
    }
  });
  return { type: "FeatureCollection", features };
}

let catastroRequestSequence = 0;
async function loadCatastroBuildings(map: any) {
  const requestSequence = ++catastroRequestSequence;
  const bounds = map.getBounds();
  const toMercator = (lng: number, lat: number) => {
    const x = (lng * 20037508.342789244) / 180;
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const y = Math.log(Math.tan(((90 + safeLat) * Math.PI) / 360)) / (Math.PI / 180);
    return [x, (y * 20037508.342789244) / 180] as const;
  };
  const [west, south] = toMercator(bounds.getWest(), bounds.getSouth());
  const [east, north] = toMercator(bounds.getEast(), bounds.getNorth());
  const cellSize = 1400;
  const jobs: Promise<GeoJSON.FeatureCollection<GeoJSON.Polygon>>[] = [];
  for (let x = Math.floor(west / cellSize) * cellSize; x < east; x += cellSize) {
    for (let y = Math.floor(south / cellSize) * cellSize; y < north; y += cellSize) {
      const minX = Math.max(west, x), maxX = Math.min(east, x + cellSize);
      const minY = Math.max(south, y), maxY = Math.min(north, y + cellSize);
      if ((maxX - minX) * (maxY - minY) > 2500000) continue;
      const query = new URLSearchParams({ minX: String(minX), minY: String(minY), maxX: String(maxX), maxY: String(maxY) });
      jobs.push(fetch("/api/catastro-buildings?" + query.toString())
        .then((response) => response.ok ? response.text() : "")
        .then((body) => body ? parseCatastroGml(body) : { type: "FeatureCollection", features: [] }));
    }
  }
  const collections = await Promise.all(jobs);
  if (requestSequence !== catastroRequestSequence) return;
  const features = collections.flatMap((collection) => collection.features);
  map.getSource("festalfas-catastro-buildings")?.setData({ type: "FeatureCollection", features });
}

function applyFestAlfasCartography(map: any) {
  // Ajustes suaves sobre las capas vectoriales existentes de CARTO.
  // No se carga ninguna capa externa del Catastro ni sus contornos/rotulación.
  const buildingLayers = map.getStyle().layers.filter((layer: any) =>
    layer.type === "fill" &&
    layer["source-layer"] === "building" &&
    typeof layer.source === "string"
  );

  map.getStyle().layers.forEach((layer: any) => {
    if (layer["source-layer"] === "transportation" && layer.type === "line") {
      const filter = JSON.stringify(layer.filter || []);
      if (filter.includes('"trunk"') && !filter.includes('"motorway"')) {
        map.setPaintProperty(layer.id, "line-color", "#e8e4dc");
      }
    }
    if (layer.type !== "fill") return;
    if (layer["source-layer"] === "landcover") {
      map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
    } else if (layer["source-layer"] === "park") {
      map.setPaintProperty(layer.id, "fill-color", "#c5dfb2");
    } else if (layer["source-layer"] === "landuse" && JSON.stringify(layer.filter || []).match(/grass|recreation_ground|park|garden/)) {
      map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
    }
  });

  // Las huellas vectoriales de edificios se convierten en piezas color crema.
  // Una copia ligeramente desplazada debajo de cada capa crea una sombra
  // gráfica discreta que da sensación de altura sin usar extrusión 3D.
  buildingLayers.forEach((layer: any) => {
    const shadowId = `festalfas-building-shadow-${layer.id}`;
    if (!map.getLayer(shadowId)) {
      map.addLayer({
        id: shadowId,
        type: "fill",
        source: layer.source,
        "source-layer": layer["source-layer"],
        ...(layer.filter ? { filter: layer.filter } : {}),
        ...(layer.minzoom !== undefined ? { minzoom: layer.minzoom } : {}),
        ...(layer.maxzoom !== undefined ? { maxzoom: layer.maxzoom } : {}),
        paint: {
          "fill-color": "#b9a58e",
          "fill-translate": [2, 3],
          "fill-translate-anchor": "viewport",
          "fill-opacity": 0.48,
        },
      }, layer.id);
    }
    map.setPaintProperty(layer.id, "fill-color", "#f0e5d5");
    map.setPaintProperty(layer.id, "fill-outline-color", "#ddcdb9");
    map.setPaintProperty(layer.id, "fill-opacity", ["interpolate", ["linear"], ["zoom"], 14.0, 0.25, 14.8, 0.92, 15.5, 1]);
  });
}

export default function FestMap({
  lugares,
  focusId,
  onPick,
  pick,
  onPenyaClick,
  onItemClick,
}: {
  lugares: Lugar[];
  focusId?: string | null;
  onPick?: (lat: number, lng: number) => void;
  pick?: { lat: number; lng: number } | null;
  onPenyaClick?: (id: string) => void;
  onItemClick?: (id: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  const map = useRef<any>(null);
  const mapApi = useRef<MapLibreApi | null>(null);
  const markers = useRef<Record<string, any>>({});
  const markerSignatures = useRef<Record<string, string>>({});
  const lastFocusedId = useRef<string | null>(null);
  const pickMarker = useRef<any>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const penyaClickRef = useRef(onPenyaClick);
  penyaClickRef.current = onPenyaClick;
  const itemClickRef = useRef(onItemClick);
  itemClickRef.current = onItemClick;

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let resizeFrame = 0;
    loadMapLibre().then((api) => {
      if (cancelled || !el.current || map.current) return;
      mapApi.current = api;
      const instance = new api.Map({
        container: el.current,
        style: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
        center: [-0.103, 38.580],
        zoom: window.matchMedia("(max-width: 639px)").matches ? 14.7 : 15.0,
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        minZoom: 13.6,
        maxZoom: 19,
        maxBounds: [[-0.132, 38.548], [-0.028, 38.626]],
        maxBoundsViscosity: 1,
        trackResize: false,
        renderWorldCopies: false,
        antialias: window.innerWidth > 700 && (window.devicePixelRatio || 1) <= 1.5,
        attributionControl: { compact: true },
        canvasContextAttributes: { antialias: window.innerWidth > 700 && (window.devicePixelRatio || 1) <= 1.5 },
      });
      map.current = instance;
      instance.addControl(new api.NavigationControl({ visualizePitch: false }), "top-right");
      instance.on("load", () => {
        if (cancelled || !map.current) return;
        // Cartografía plana, más verde y con volumen gráfico; no toca coordenadas ni marcadores.
        applyFestAlfasCartography(instance);
        instance.addSource("festalfas-catastro-buildings", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const roadsLayer = instance.getStyle().layers.find((layer: any) => layer["source-layer"] === "transportation" && layer.type === "line");
        const insertBefore = roadsLayer?.id;
        instance.addLayer({ id: "festalfas-catastro-building-shadow", type: "fill", source: "festalfas-catastro-buildings", paint: { "fill-color": "#b9a58e", "fill-translate": [2, 3], "fill-translate-anchor": "viewport", "fill-opacity": 0.48 } }, insertBefore);
        instance.addLayer({ id: "festalfas-catastro-building-fill", type: "fill", source: "festalfas-catastro-buildings", paint: { "fill-color": "#f0e5d5", "fill-outline-color": "#ddcdb9", "fill-opacity": 0.96 } }, insertBefore);
        setMapReady(true);
        void loadCatastroBuildings(instance);
        instance.on("moveend", () => { void loadCatastroBuildings(instance); });
      });
      instance.on("click", (event: any) => pickRef.current?.(event.lngLat.lat, event.lngLat.lng));
      resizeObserver = new ResizeObserver(() => {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; map.current?.resize(); });
      });
      resizeObserver.observe(el.current);
    }).catch((error) => {
      console.error("No se pudo iniciar el mapa de FestAlfàs", error);
      if (el.current && !cancelled) el.current.innerHTML = '<div class="flex h-full items-center justify-center rounded-2xl bg-[#eaf0ef] p-5 text-center text-sm font-semibold text-[#52666b]">No se ha podido cargar el mapa. Comprueba tu conexión e inténtalo de nuevo.</div>';
    });
    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      map.current?.remove();
      map.current = null;
      mapApi.current = null;
      markers.current = {};
      markerSignatures.current = {};
      pickMarker.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    const incomingIds = new Set(lugares.map((l) => l.id));
    Object.keys(markers.current).forEach((id) => {
      if (!incomingIds.has(id)) {
        markers.current[id].remove();
        delete markers.current[id];
        delete markerSignatures.current[id];
      }
    });
    lugares.forEach((l) => {
      const signature = JSON.stringify([l.lng,l.lat,l.categoria,l.foto,l.fotoZoom,l.fotoX,l.fotoY,l.esMayorales,l.nombre,l.descripcion,l.dia,l.hora,l.detalleId]);
      if (markers.current[l.id] && markerSignatures.current[l.id] === signature) return;
      markers.current[l.id]?.remove();
      delete markers.current[l.id];
      const normalizedPenyaName = l.nombre.toLocaleLowerCase("es").normalize("NFD").replace(/[^a-z0-9]/g, "");
      const isCuBaTa = l.categoria === "penya" && (normalizedPenyaName.includes("cubata") || normalizedPenyaName.includes("cobrebariotantalo") || (normalizedPenyaName.includes("cobre") && normalizedPenyaName.includes("bario") && normalizedPenyaName.includes("tantal")));
      const isMayorales = l.categoria === "penya" && l.esMayorales === true;
      const showCrown = isMayorales || isCuBaTa;
      const profilePhotoStyle = getPenyaPhotoInlineStyle({ zoom: l.fotoZoom, x: l.fotoX, y: l.fotoY });
      const initial = esc((l.nombre.trim().charAt(0) || "•").toLocaleUpperCase("es"));
      const markerHtml = l.categoria === "penya"
        ? showCrown
          ? `<div style="position:relative;width:56px;height:56px;display:flex;align-items:center;justify-content:center;border:3px solid #D4AF37;border-radius:50%;padding:2px;box-sizing:border-box;background:#D4AF37;box-shadow:0 2px 8px rgba(0,0,0,.38);"><div style="width:46px;height:46px;box-sizing:border-box;overflow:hidden;display:flex;align-items:center;justify-content:center;border:3px solid #fff;border-radius:50%;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;">${l.foto ? `<img src="${esc(l.foto)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" />` : initial}</div><span aria-hidden="true" style="position:absolute;top:-2px;right:-3px;width:23px;height:23px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:2px solid #fff;border-radius:50%;background:#D4AF37;color:#3B2A0A;font-size:14px;font-weight:900;line-height:1;box-shadow:0 2px 5px #0005;">♛</span></div>`
          : l.foto
            ? `<div style="width:50px;height:50px;box-sizing:border-box;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.35);padding:0;display:block;"><img src="${esc(l.foto)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" /></div>`
            : `<div style="width:50px;height:50px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;box-shadow:0 2px 8px rgba(0,0,0,.35);">${initial}</div>`
        : `<div class="fest-pin fest-pin-${esc(l.categoria)}">${icons[l.categoria] || "•"}</div>`;
      const element = document.createElement("div");
      element.className = "festalfas-map-marker";
      element.innerHTML = markerHtml;
      const marker = new api.Marker({ element, anchor: "center" }).setLngLat([l.lng, l.lat]).addTo(instance);
      if (l.categoria === "penya") {
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          penyaClickRef.current?.(l.id);
        });
        element.addEventListener("mouseenter", () => { marker.setOffset([0, -2]); element.style.zIndex = "20"; element.style.filter = "drop-shadow(0 5px 8px rgba(0,0,0,.35))"; });
        element.addEventListener("mouseleave", () => { marker.setOffset([0, 0]); element.style.zIndex = ""; element.style.filter = ""; });
      } else {
        const categoryLabel: Record<string, string> = { actuacion: "Actuación", evento: "Evento", recinto: "Recinto", servicio: "Servicio" };
        const popupHtml = `${l.foto ? `<img src="${esc(l.foto)}" alt="" style="width:180px;height:110px;object-fit:cover;border-radius:10px;margin-bottom:6px"/>` : ""}<small>${categoryLabel[l.categoria] || "Punto de interés"}</small><br/><strong>${esc(l.nombre)}</strong>${l.descripcion ? `<br/><span>${esc(l.descripcion)}</span>` : ""}${l.dia ? `<br/><small>${esc(l.dia)}${l.hora ? " · " + esc(l.hora) : ""}</small>` : ""}${l.detalleId ? `<br/><button type="button" data-detail-id="${esc(l.detalleId)}" class="fest-popup-detail">Ver actividad</button>` : ""}`;
        const popup = new api.Popup({ offset: 18, closeButton: true, maxWidth: "280px" }).setHTML(popupHtml);
        marker.setPopup(popup);
        popup.on("open", () => {
          const button = popup.getElement()?.querySelector("[data-detail-id]") as HTMLButtonElement | null;
          button?.addEventListener("click", () => itemClickRef.current?.(l.detalleId!));
        });
      }
      markers.current[l.id] = marker;
      markerSignatures.current[l.id] = signature;
    });
  }, [lugares, mapReady]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    if (!pick) {
      pickMarker.current?.remove();
      pickMarker.current = null;
      return;
    }
    if (!pickMarker.current) {
      const element = document.createElement("div");
      element.innerHTML = '<div class="fest-pin fest-pin-penya">★</div>';
      pickMarker.current = new api.Marker({ element, anchor: "center", draggable: true }).setLngLat([pick.lng, pick.lat]).addTo(instance);
      pickMarker.current.on("dragend", () => {
        const position = pickMarker.current?.getLngLat();
        if (position) pickRef.current?.(position.lat, position.lng);
      });
    } else pickMarker.current.setLngLat([pick.lng, pick.lat]);
    instance.easeTo({ center: [pick.lng, pick.lat], duration: 450 });
  }, [pick, mapReady]);

  useEffect(() => {
    const instance = map.current;
    if (!focusId) {
      lastFocusedId.current = null;
      return;
    }
    if (!mapReady || !instance || lastFocusedId.current === focusId) return;
    const marker = markers.current[focusId];
    if (!marker) return;
    lastFocusedId.current = focusId;
    instance.stop();
    instance.easeTo({ center: marker.getLngLat(), zoom: 17, pitch: 0, duration: 650 });
    marker.togglePopup?.();
  }, [focusId, lugares, mapReady]);

  return <div ref={el} className="h-full w-full" />;
}
