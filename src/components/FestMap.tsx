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


function applyFestAlfasCartography(map: any) {
  // Ajustes suaves sobre las capas vectoriales existentes de CARTO.
  const styleLayers = map.getStyle().layers;
  // CARTO antiguo (OpenMapTiles v1) usa "building"; Protomaps v2 usa "buildings".
  const buildingLayers = styleLayers.filter((layer: any) =>
    layer.type === "fill" &&
    (layer["source-layer"] === "building" || layer["source-layer"] === "buildings") &&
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
    const sourceLayer = layer["source-layer"];
    const filterText = JSON.stringify(layer.filter || []);
    if (sourceLayer === "landcover" || sourceLayer === "natural") {
      if (!filterText || /wood|forest|grass|scrub|park|garden|meadow|heath|wetland/i.test(filterText)) {
        map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
      }
    } else if (sourceLayer === "park") {
      map.setPaintProperty(layer.id, "fill-color", "#c5dfb2");
    } else if (sourceLayer === "landuse" && /grass|recreation_ground|park|garden|forest|meadow|village_green|orchard/i.test(filterText)) {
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


type OsmOverpassElement = {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
};

function addVisibleOpenStreetMapOverlay(map: any) {
  const sourceId = "penyera-osm-visible";
  if (map.getSource(sourceId)) return () => {};
  map.addSource(sourceId, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  const firstLabel = map.getStyle().layers.find((layer: any) => layer.type === "symbol")?.id;
  const before = firstLabel;
  map.addLayer({
    id: "penyera-osm-green",
    type: "fill",
    source: sourceId,
    filter: ["==", ["get", "kind"], "green"],
    paint: { "fill-color": "#cfe3bf", "fill-opacity": 0.82, "fill-outline-color": "#b8d0a8" },
  }, before);
  map.addLayer({
    id: "penyera-osm-building-shadow",
    type: "fill",
    source: sourceId,
    filter: ["==", ["get", "kind"], "building"],
    paint: {
      "fill-color": "#b9a58e",
      "fill-translate": [2, 3],
      "fill-translate-anchor": "viewport",
      "fill-opacity": 0.48,
    },
  }, before);
  map.addLayer({
    id: "penyera-osm-buildings",
    type: "fill",
    source: sourceId,
    filter: ["==", ["get", "kind"], "building"],
    paint: {
      "fill-color": "#f0e5d5",
      "fill-outline-color": "#ddcdb9",
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0.25, 14.8, 0.92, 15.5, 1],
    },
  }, before);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;
  let lastKey = "";
  let disposed = false;
  const cache = new Map<string, any>();
  const update = () => {
    if (disposed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      const bounds = map.getBounds();
      const south = Math.max(38.548, bounds.getSouth());
      const west = Math.max(-0.132, bounds.getWest());
      const north = Math.min(38.626, bounds.getNorth());
      const east = Math.min(-0.028, bounds.getEast());
      if (south >= north || west >= east) return;
      const round = (n: number) => Number(n.toFixed(4));
      const box = [round(south), round(west), round(north), round(east)];
      const key = box.join(",");
      if (key === lastKey) return;
      lastKey = key;
      const source = map.getSource(sourceId);
      if (!source) return;
      const cached = cache.get(key);
      if (cached) {
        source.setData(cached);
        return;
      }
      controller?.abort();
      controller = new AbortController();
      const [s, w, n, e] = box;
      const query = `[out:json][timeout:35];(way["building"](${s},${w},${n},${e});way["leisure"~"park|garden|recreation_ground|nature_reserve|common|playground"](${s},${w},${n},${e});way["landuse"~"grass|recreation_ground|forest|meadow|orchard|allotments|cemetery|village_green"](${s},${w},${n},${e});way["natural"~"wood|scrub|grassland|heath|wetland"](${s},${w},${n},${e}););out geom;`;
      try {
        const response = await fetch("https://overpass-api.de/api/interpreter", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: new URLSearchParams({ data: query }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
        const payload = await response.json() as { elements?: OsmOverpassElement[] };
        const features = (payload.elements || []).flatMap((element) => {
          const points = element.geometry || [];
          if (element.type !== "way" || points.length < 4 ||
              points[0].lat !== points[points.length - 1].lat ||
              points[0].lon !== points[points.length - 1].lon) return [];
          const tags = element.tags || {};
          const isBuilding = Boolean(tags.building);
          const isGreen = Boolean(tags.leisure || tags.landuse || tags.natural);
          if (!isBuilding && !isGreen) return [];
          return [{
            type: "Feature",
            id: element.id,
            properties: { kind: isBuilding ? "building" : "green" },
            geometry: { type: "Polygon", coordinates: [points.map((point) => [point.lon, point.lat])] },
          }];
        });
        const geojson = { type: "FeatureCollection", features };
        if (disposed || key !== lastKey || controller?.signal.aborted) return;
        cache.set(key, geojson);
        // Keep memory bounded while the user explores the map.
        if (cache.size > 12) cache.delete(cache.keys().next().value as string);
        map.getSource(sourceId)?.setData(geojson);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          console.warn("No se pudo actualizar la cartografía OSM visible", error);
        }
      }
    }, 550);
  };
  map.on("moveend", update);
  update();
  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    controller?.abort();
    map.off("moveend", update);
  };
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
      const cartoApiKey = import.meta.env.VITE_CARTO_API_KEY?.trim();
      const cartoStyleUrl = cartoApiKey
        ? "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json?key=" + encodeURIComponent(cartoApiKey)
        : "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";
      const instance = new api.Map({
        container: el.current,
        style: cartoStyleUrl,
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
        addVisibleOpenStreetMapOverlay(instance);
        setMapReady(true);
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
