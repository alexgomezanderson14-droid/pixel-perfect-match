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

const icons: Record<string, string> = { penya: "★", actuacion: "♪", evento: "●", recinto: "◆", servicio: "+", bano: "WC", emergencia: "✚", agua: "💧", parking: "P", accesibilidad: "♿", informacion: "i", personalizado: "•" };
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);


function addOfficialCv05Layers(map: any) {
  const base = "/map-data/";
  const styleLayers = map.getStyle().layers;
  const buildingLayer = styleLayers.find((layer: any) => layer.type === "fill" &&
    (layer["source-layer"] === "building" || layer["source-layer"] === "buildings") &&
    typeof layer.source === "string");
  const firstSymbol = styleLayers.find((layer: any) => layer.type === "symbol");
  const beforeBuildings = buildingLayer?.id || firstSymbol?.id;
  const add = (id: string, file: string) => {
    if (!map.getSource(id)) map.addSource(id, {
      type: "geojson", data: base + file, tolerance: 0.15, buffer: 64, maxzoom: 18,
    });
  };
  add("penyera-cv05-buildings", "alfas-buildings.geojson");
  add("penyera-cv05-cultivated", "cultivated.geojson");
  add("penyera-cv05-green", "green-areas-classified.geojson");
  add("penyera-cv05-water", "water-areas-classified.geojson");
  add("penyera-cv05-sports", "sports-facilities.geojson");
  add("penyera-cv05-parking", "parking.geojson");
  add("penyera-manual-trees", "trees-manual.geojson");
  if (!map.getSource("penyera-admin-map-features")) {
    map.addSource("penyera-admin-map-features", { type: "geojson", data: "/api/map-features", tolerance: 0.1, buffer: 64 });
  }

  const addLayer = (layer: any, before?: string) => {
    if (!map.getLayer(layer.id)) map.addLayer(layer, before);
  };
  // Terreno y vegetación en 2D, por debajo de las huellas de edificios.
  addLayer({ id: "penyera-cv05-cultivated-fill", type: "fill", source: "penyera-cv05-cultivated",
    paint: { "fill-color": "#ddd9b8", "fill-opacity": 0.38, "fill-outline-color": "#c9c5a5" } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-water-fill", type: "fill", source: "penyera-cv05-water",
    paint: { "fill-color": "#75bddd", "fill-opacity": 0.94, "fill-outline-color": "#5aa8cb" } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-green-shadow", type: "fill", source: "penyera-cv05-green",
    paint: { "fill-color": "#607e5d", "fill-translate": [0, 2], "fill-translate-anchor": "viewport", "fill-opacity": 0.16 } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-green-fill", type: "fill", source: "penyera-cv05-green",
    paint: { "fill-color": "#a9c99c", "fill-opacity": 0.88, "fill-outline-color": "#91b887" } }, beforeBuildings);

  // Falsa profundidad 2D: sombra desplazada, cuerpo cálido y contorno fino.
  // Se elimina por completo la extrusión; las alturas estimadas no se dibujan.
  addLayer({ id: "penyera-cv05-buildings-shadow", type: "fill", source: "penyera-cv05-buildings",
    minzoom: 14.2,
    paint: { "fill-color": "#8f8172", "fill-translate": [2, 2], "fill-translate-anchor": "viewport", "fill-opacity": 0.24 } }, firstSymbol?.id);
  addLayer({ id: "penyera-cv05-buildings-fill", type: "fill", source: "penyera-cv05-buildings",
    minzoom: 14.2,
    paint: { "fill-color": "#f0e5d5", "fill-outline-color": "#ddcdb9", "fill-opacity": 1 } }, firstSymbol?.id);

  // Instalaciones deportivas municipales digitalizadas sobre la referencia satélite.
  addLayer({ id: "penyera-sports-fill", type: "fill", source: "penyera-cv05-sports",
    minzoom: 14.8,
    paint: { "fill-color": ["match", ["get", "kind"], "track", "#c7a18e", "field", "#78aa76", "court", "#78b8c8", "pool", "#58add5", "building", "#e7d8c5", "#b8c9bd"], "fill-opacity": 0.96 } });
  addLayer({ id: "penyera-sports-outline", type: "line", source: "penyera-cv05-sports",
    paint: { "line-color": "#f8f5ed", "line-width": 2.2, "line-opacity": 1, "line-join": "round" } });
  addLayer({ id: "penyera-sports-labels", type: "symbol", source: "penyera-cv05-sports",
    layout: { "text-field": ["get", "name"], "text-size": 11, "text-font": ["Open Sans Semibold"], "text-offset": [0, 0], "text-anchor": "center", "text-allow-overlap": true },
    paint: { "text-color": "#244653", "text-halo-color": "#fffdf7", "text-halo-width": 1.8 } });

  // Aparcamientos: polígono azul translúcido, contorno marcado y una P centrada.
  // Se mantienen visibles por defecto; el filtro de categorías puede ocultarlos.
  addLayer({ id: "penyera-parking-shadow", type: "fill", source: "penyera-cv05-parking",
    paint: { "fill-color": "#173f52", "fill-translate": [0, 2], "fill-translate-anchor": "viewport", "fill-opacity": 0.22 } });
  addLayer({ id: "penyera-parking-fill", type: "fill", source: "penyera-cv05-parking",
    paint: { "fill-color": "#55a8bd", "fill-opacity": 0.38 } });
  addLayer({ id: "penyera-parking-outline", type: "line", source: "penyera-cv05-parking",
    paint: { "line-color": "#174e65", "line-width": ["interpolate", ["linear"], ["zoom"], 15, 2.2, 18, 4], "line-opacity": 1, "line-join": "round" } });
  addLayer({ id: "penyera-parking-labels", type: "symbol", source: "penyera-cv05-parking",
    layout: { "text-field": "P", "text-size": ["interpolate", ["linear"], ["zoom"], 15, 15, 18, 19], "text-font": ["Open Sans Semibold"], "text-anchor": "center", "text-allow-overlap": true, "text-ignore-placement": true },
    paint: { "text-color": "#ffffff", "text-halo-color": "#174e65", "text-halo-width": 3.2 } });

  // Capas cartográficas creadas desde el editor integrado de administración.
  addLayer({ id: "penyera-admin-polygons-shadow", type: "fill", source: "penyera-admin-map-features",
    filter: ["in", ["get", "tipo"], ["literal", ["parking","zona_verde","edificio","deportivo","agua","cultivo"]]],
    paint: { "fill-color": "#536b70", "fill-translate": [1,2], "fill-opacity": 0.18 } });
  addLayer({ id: "penyera-admin-polygons-fill", type: "fill", source: "penyera-admin-map-features",
    filter: ["in", ["get", "tipo"], ["literal", ["parking","zona_verde","edificio","deportivo","agua","cultivo"]]],
    paint: { "fill-color": ["match", ["get","tipo"], "parking","#55a8bd", "zona_verde","#a9c99c", "edificio","#f0e5d5", "deportivo","#78b8c8", "agua","#75bddd", "cultivo","#ddd9b8", "#b8c9bd"], "fill-opacity": 0.86, "fill-outline-color": "#45636a" } });
  addLayer({ id: "penyera-admin-polygons-outline", type: "line", source: "penyera-admin-map-features",
    filter: ["in", ["get", "tipo"], ["literal", ["parking","zona_verde","edificio","deportivo","agua","cultivo"]]],
    paint: { "line-color": "#fffdf7", "line-width": 2, "line-join": "round" } });
  addLayer({ id: "penyera-admin-map-points", type: "circle", source: "penyera-admin-map-features",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 7, "circle-color": "#d49a55", "circle-stroke-color": "#fffdf7", "circle-stroke-width": 2 } });

  // Modelos cenitales ilustrados: una sola capa GeoJSON y el campo "tipo"
  // selecciona la copa correspondiente a cada árbol.
  const drawTreeIcon = (kind: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = 96; canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    ctx.translate(48, 48);
    ctx.shadowColor = "rgba(25,55,42,.28)"; ctx.shadowBlur = 7; ctx.shadowOffsetY = 4;
    ctx.fillStyle = "#244d35"; ctx.beginPath(); ctx.ellipse(0, 0, 34, 34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "#f4f3df"; ctx.lineWidth = 3;
    ctx.fillStyle = kind === "palmera" ? "#579b70" : kind === "pino" ? "#286b48" : kind === "cipres" ? "#397b58" : "#78a96c";
    if (kind === "palmera") {
      for (let i=0;i<8;i++) { ctx.save(); ctx.rotate(i*Math.PI/4); ctx.beginPath(); ctx.moveTo(0,0); ctx.quadraticCurveTo(8,-18,0,-36); ctx.quadraticCurveTo(-5,-17,0,0); ctx.fill(); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle="#8a6847"; ctx.beginPath(); ctx.arc(0,0,7,0,Math.PI*2); ctx.fill();
    } else if (kind === "pino") {
      for (let r=27;r>=9;r-=9) { ctx.beginPath(); for(let i=0;i<12;i++){const a=i*Math.PI/6, rr=r+(i%2?-3:3); const x=Math.cos(a)*rr,y=Math.sin(a)*rr; if (i > 0) ctx.lineTo(x,y); else ctx.moveTo(x,y);} ctx.closePath(); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle="#7d6245"; ctx.beginPath(); ctx.arc(0,0,4,0,Math.PI*2); ctx.fill();
    } else if (kind === "cipres") {
      ctx.beginPath(); ctx.ellipse(0,0,15,32,0,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle="#b6d59a"; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(0,-25); ctx.lineTo(0,24); ctx.stroke();
    } else {
      for (let i=0;i<7;i++) { const a=i*Math.PI*2/7; ctx.beginPath(); ctx.arc(Math.cos(a)*12,Math.sin(a)*12,16,0,Math.PI*2); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle="#8a6847"; ctx.beginPath(); ctx.arc(0,0,6,0,Math.PI*2); ctx.fill();
    }
    ctx.strokeStyle="rgba(255,255,255,.32)"; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(-5,-6,23,Math.PI*1.05,Math.PI*1.65); ctx.stroke();
    return canvas;
  };
  (["pino","palmera","frondoso","cipres"] as const).forEach((kind) => {
    const imageId = "penyera-tree-" + kind;
    if (!map.hasImage(imageId)) map.addImage(imageId, drawTreeIcon(kind), { pixelRatio: 2 });
  });
  addLayer({ id: "penyera-admin-map-tree-backup", type: "circle", source: "penyera-admin-map-features",
    filter: ["in", ["get","tipo"], ["literal", ["pino","palmera","frondoso","cipres"]]],
    paint: { "circle-radius": 11, "circle-color": "#286b48", "circle-stroke-color": "#fffdf7", "circle-stroke-width": 2.5, "circle-opacity": 0.98 } });
  addLayer({ id: "penyera-admin-map-trees", type: "symbol", source: "penyera-admin-map-features",
    filter: ["in", ["get","tipo"], ["literal", ["pino","palmera","frondoso","cipres"]]],
    layout: { "icon-image": ["match", ["get","tipo"], "pino","penyera-tree-pino", "palmera","penyera-tree-palmera", "cipres","penyera-tree-cipres", "penyera-tree-frondoso"], "icon-size": 0.72, "icon-allow-overlap": true, "icon-ignore-placement": true, "text-field": ["get","nombre"], "text-size": 10, "text-offset": [0,1.2], "text-anchor": "top", "text-optional": true },
    paint: { "text-color": "#244653", "text-halo-color": "#fffdf7", "text-halo-width": 1.5 } });

  addLayer({ id: "penyera-manual-tree-backup", type: "circle", source: "penyera-manual-trees",
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 7, 18, 13], "circle-color": "#286b48", "circle-stroke-color": "#fffdf7", "circle-stroke-width": 2.5, "circle-opacity": 1 } });
  addLayer({ id: "penyera-trees-symbols", type: "symbol", source: "penyera-manual-trees",
    layout: {
      "icon-image": ["match", ["get", "tipo"], "palmera", "penyera-tree-palmera", "pino", "penyera-tree-pino", "cipres", "penyera-tree-cipres", "penyera-tree-frondoso"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 15, 0.82, 18, 1.12],
      "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-optional": true
    }
  });
}

function addOfficialStreetLabels(map: any) {
  if (!map.getSource("penyera-official-street-labels")) {
    map.addSource("penyera-official-street-labels", { type: "geojson", data: "/map-data/street-names.geojson", tolerance: 0.3 });
  }
  if (!map.getLayer("penyera-official-street-labels-text")) {
    map.addLayer({
      id: "penyera-official-street-labels-text", type: "symbol", source: "penyera-official-street-labels",
      minzoom: 13.5,
      layout: {
        "symbol-placement": "line",
        "text-field": ["get", "texto"],
        "text-font": ["Open Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 11, 15, 12, 17, 14, 19, 16],
        "text-max-angle": 40, "text-padding": 3, "symbol-spacing": 220,
        "text-keep-upright": true, "text-allow-overlap": false, "text-ignore-placement": false,
      },
      paint: { "text-color": "#344a57", "text-halo-color": "#fffdf8", "text-halo-width": 3, "text-halo-blur": 0.35 },
    });
  }
}

function applyFestAlfasCartography(map: any) {
  // La capa de edificios del mapa base mezcla geometrías y estilos que no
  // coinciden con la cartografía local. Se retiran todas sus variantes 2D/3D:
  // los edificios visibles serán únicamente los polígonos locales uniformes.
  map.getStyle().layers.slice().forEach((layer: any) => {
    const sourceLayer = String(layer["source-layer"] || "");
    const layerId = String(layer.id || "");
    const isBaseBuilding = ["building", "buildings"].includes(sourceLayer) ||
      /^building(?:-|$)/i.test(layerId);
    if (layer.type === "fill-extrusion" || isBaseBuilding) {
      map.removeLayer(layer.id);
      return;
    }
    if (layer.type === "line" && sourceLayer === "transportation") {
      const filter = JSON.stringify(layer.filter || []);
      if (filter.includes('"trunk"') && !filter.includes('"motorway"')) {
        map.setPaintProperty(layer.id, "line-color", "#e8e4dc");
      }
    }
    if (layer.type !== "fill") return;
    if (sourceLayer === "landcover") map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
    if (sourceLayer === "park") map.setPaintProperty(layer.id, "fill-color", "#c5dfb2");
  });
}

// Prioridad visual: calles y cartografía base abajo; carpas encima;
// edificios locales y etiquetas por encima. Se mueve cada grupo al final
// explícitamente para que el orden no dependa de la posición original del estilo.
function restoreCarpaLayerOrder(map: any) {
  const ids = (map.getStyle().layers || []).map((layer: any) => layer.id);
  const haloIds = ids.filter((id: string) => /^penyera-carpa-(?:.*-)?halo-/.test(id));
  const bodyIds = ids.filter((id: string) => /^penyera-carpa-/.test(id) && !haloIds.includes(id));
  // Orden visual: cartografía base < edificios < halo < estructura de carpa < etiquetas.
  // El halo queda pegado por debajo de la cubierta, pero siempre sobre el mapa.
  ["penyera-cv05-buildings-shadow", "penyera-cv05-buildings-fill"].forEach((id) => {
    if (map.getLayer(id)) map.moveLayer(id);
  });
  haloIds.forEach((id: string) => { if (map.getLayer(id)) map.moveLayer(id); });
  bodyIds.forEach((id: string) => { if (map.getLayer(id)) map.moveLayer(id); });
  map.getStyle().layers.filter((layer: any) => layer.type === "symbol").forEach((layer: any) => {
    if (map.getLayer(layer.id)) map.moveLayer(layer.id);
  });
  // Los árboles deben quedar sobre todas las capas (calles, etiquetas,
  // aparcamientos y carpas), pero debajo de las huellas de edificios.
  ["penyera-admin-map-tree-backup", "penyera-admin-map-trees", "penyera-manual-tree-backup", "penyera-trees-symbols"].forEach((id) => {
    if (map.getLayer(id)) map.moveLayer(id);
  });
  ["penyera-cv05-buildings-shadow", "penyera-cv05-buildings-fill"].forEach((id) => {
    if (map.getLayer(id)) map.moveLayer(id);
  });
}

export default function FestMap({
  lugares,
  focusId,
  onPick,
  pick,
  onPenyaClick,
  onItemClick,
  carpaEnabled = false,
  carpaConfig,
  carpaEditMode = false,
  onCarpaConfigChange,
  initialCenter,
  initialZoom,
  carpaUpcomingEvent,
  carpaMurciaEnabled = false,
  hideBuildings = false,
  selectedCategory = null,
  focusPrimaryRecinto = false,
  primaryRecinto,
  carpaMurciaConfig,
  carpaMurciaEditMode = false,
  onCarpaMurciaConfigChange,
  editPointId = null,
  onPointMove,
  mapEditingEnabled = false,
  focusCoordinate,
}: {
  lugares: Lugar[];
  focusId?: string | null;
  onPick?: (lat: number, lng: number) => void;
  pick?: { lat: number; lng: number } | null;
  onPenyaClick?: (id: string) => void;
  onItemClick?: (id: string) => void;
  carpaEnabled?: boolean;
  carpaConfig?: { lat?: number; lng?: number; rotation?: number; width?: number; length?: number };
  carpaEditMode?: boolean;
  onCarpaConfigChange?: (next: { lat: number; lng: number; rotation: number }) => void;
  initialCenter?: [number, number];
  initialZoom?: number;
  carpaUpcomingEvent?: { title: string; dia?: string; hora?: string; lugar?: string; descripcion?: string; detalleId?: string } | null;
  carpaMurciaEnabled?: boolean;
  hideBuildings?: boolean;
  selectedCategory?: string | null;
  focusPrimaryRecinto?: boolean;
  primaryRecinto?: { lat: number; lng: number };
  carpaMurciaConfig?: { lat?: number | null; lng?: number | null; rotation?: number; width?: number; length?: number };
  carpaMurciaEditMode?: boolean;
  onCarpaMurciaConfigChange?: (next: { lat: number; lng: number; rotation: number }) => void;
  editPointId?: string | null;
  onPointMove?: (id: string, lat: number, lng: number) => void;
  mapEditingEnabled?: boolean;
  focusCoordinate?: { lat: number; lng: number } | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  const [viewportVersion, setViewportVersion] = useState(0);
  const map = useRef<any>(null);
  const mapApi = useRef<MapLibreApi | null>(null);
  const markers = useRef<Record<string, any>>({});
  const markerSignatures = useRef<Record<string, string>>({});
  const lastFocusedId = useRef<string | null>(null);
  const primaryRecintoFocused = useRef(false);
  const pickMarker = useRef<any>(null);
  const carpaControlMarkers = useRef<any[]>([]);
  const carpaMurciaControlMarkers = useRef<any[]>([]);
  const treeMarkers = useRef<any[]>([]);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  // El mapa se crea una sola vez; mantener el modo de edición en un ref
  // evita que el listener de clics conserve el valor inicial (false).
  const mapEditingRef = useRef(mapEditingEnabled);
  mapEditingRef.current = mapEditingEnabled;
  const penyaClickRef = useRef(onPenyaClick);
  penyaClickRef.current = onPenyaClick;
  const itemClickRef = useRef(onItemClick);
  itemClickRef.current = onItemClick;
  const carpaEventRef = useRef(carpaUpcomingEvent);
  carpaEventRef.current = carpaUpcomingEvent;
  const pointMoveRef = useRef(onPointMove);
  pointMoveRef.current = onPointMove;

  useEffect(() => {
    if (!focusCoordinate || !map.current || !mapReady) return;
    map.current.flyTo({ center: [focusCoordinate.lng, focusCoordinate.lat], zoom: 18.3, duration: 750, essential: true });
  }, [focusCoordinate, mapReady]);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    const resizeFrame = 0;
    const startMap = () => loadMapLibre().then((api) => {
      if (cancelled || !el.current || map.current) return;
      mapApi.current = api;
      const instance = new api.Map({
        container: el.current,
        style: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
        // Cartografía plana 2D, manteniendo el encuadre urbano acotado aprobado.
        center: initialCenter || [Number("-0.10229998737249646"), Number("38.57998426262741")],
        zoom: initialZoom ?? (window.matchMedia("(max-width: 639px)").matches ? 15.8 : 16.0),
        minZoom: 15.8,
        maxZoom: 19,
        maxBounds: [[-0.113, 38.571], [-0.091, 38.590]],
        maxBoundsViscosity: 1.0,
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        trackResize: false,
        renderWorldCopies: false,
        antialias: true,
        attributionControl: { compact: false },
        canvasContextAttributes: { antialias: true },
      });
      map.current = instance;
      // Actualiza los puntos solo cuando termina el movimiento de cámara.
      instance.on("moveend", () => setViewportVersion((version) => version + 1));
      instance.on("zoomend", () => setViewportVersion((version) => version + 1));
      instance.addControl(new api.NavigationControl({ visualizePitch: false }), "top-right");
      instance.on("load", () => {
        if (cancelled || !map.current) return;
        // Cartografía 2D con profundidad gráfica mediante sombras y tonos suaves.
        // Los marcadores se inicializan aunque falle alguna capa decorativa.
        setMapReady(true);
        try { applyFestAlfasCartography(instance); }
        catch (error) { console.warn("No se pudieron aplicar algunos estilos del mapa; se mantienen los marcadores.", error); }
        fetch("/api/map-features", { cache: "no-store" }).then((response) => response.ok ? response.json() : null).then((collection) => {
          if (!collection?.managed) return;
          ["penyera-cv05-cultivated-fill","penyera-cv05-water-fill","penyera-cv05-green-shadow","penyera-cv05-green-fill","penyera-cv05-buildings-shadow","penyera-cv05-buildings-fill","penyera-sports-fill","penyera-sports-outline","penyera-sports-labels"].forEach((id) => {
            if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", "none");
          });
        }).catch(() => undefined);
        try { addOfficialCv05Layers(instance); }
        catch (error) { console.warn("No se pudieron cargar algunas capas cartográficas locales.", error); }
        try { addOfficialStreetLabels(instance); }
        catch (error) { console.warn("No se pudieron cargar las etiquetas de calles.", error); }
        try { restoreCarpaLayerOrder(instance); }
        catch (error) { console.warn("No se pudo aplicar el orden visual de árboles y edificios.", error); }
        // Los polígonos de aparcamiento y los árboles son objetos interactivos del mapa.
        const showMapFeaturePopup = (event: any, kind: "parking" | "tree") => {
          const feature = event.features?.[0];
          if (!feature) return;
          const p = feature.properties || {};
          const title = String(p.nombre || p.name || (kind === "parking" ? "Aparcamiento" : "Árbol"));
          const subtitle = kind === "parking" ? "Aparcamiento" : String(p.especie || p.tipo || "Árbol urbano");
          const description = String(p.descripcion || p.detalle || (kind === "parking" ? "Zona destinada al estacionamiento." : "Elemento de arbolado urbano."));
          const parkingLocation = kind === "parking" ? `<div style="margin-top:8px;padding:8px 10px;border-radius:11px;background:#f2f6f3;font-size:11px;color:#40575e;"><strong>Ubicación:</strong> ${Number(event.lngLat.lat).toFixed(5)}, ${Number(event.lngLat.lng).toFixed(5)}</div>` : "";
          const extra = kind === "parking"
            ? `<div style="margin-top:8px;padding:8px 10px;border-radius:11px;background:#f2f6f3;font-size:11px;color:#40575e;"><strong>Plazas:</strong> ${p.plazas !== null && p.plazas !== undefined && p.plazas !== "" ? esc(String(p.plazas)) : "Dato pendiente de completar"}</div>${p.tipo ? `<div style="margin-top:6px;font-size:11px;color:#52666b;"><strong>Tipo:</strong> ${esc(String(p.tipo))}</div>` : ""}${parkingLocation}`
            : (p.tipo ? `<div style="margin-top:6px;font-size:11px;color:#52666b;"><strong>Tipo:</strong> ${esc(String(p.tipo))}</div>` : "");
          const html = `<article style="width:100%;overflow:hidden;border-radius:21px;background:#fff;color:#173f52;font-family:inherit;"><header style="padding:16px 48px 14px 16px;background:linear-gradient(125deg,#173f52 0%,#285d68 72%,#527b72 140%);color:#fff;"><div style="font-size:9px;font-weight:850;letter-spacing:.16em;text-transform:uppercase;color:#ffffffb8;">${esc(subtitle)}</div><div style="margin-top:5px;font-size:19px;font-weight:900;line-height:1.12;">${esc(title)}</div></header><div style="padding:13px 14px 14px;"><p style="margin:0;color:#52666b;font-size:12px;line-height:1.5;">${esc(description)}</p>${extra}</div></article>`;
          const popup = new api.Popup({ offset: 16, closeButton: true, maxWidth: "310px", className: "fest-carpa-popup" }).setLngLat(event.lngLat).setHTML(html).addTo(instance);
          popup.on("open", () => {
            const root = popup.getElement() as HTMLElement | null;
            const box = root?.querySelector(".maplibregl-popup-content") as HTMLElement | null;
            if (box) { box.style.padding = "0"; box.style.borderRadius = "23px"; box.style.background = "#fff"; box.style.overflow = "hidden"; box.style.boxShadow = "0 16px 42px rgba(20,45,54,.22)"; box.style.border = "0"; }
            const tip = root?.querySelector(".maplibregl-popup-tip") as HTMLElement | null; if (tip) tip.style.display = "none";
            const close = root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement | null;
            if (close) { close.style.top = "10px"; close.style.right = "10px"; close.style.width = "27px"; close.style.height = "27px"; close.style.borderRadius = "50%"; close.style.background = "rgba(255,255,255,.2)"; close.style.color = "#fff"; close.style.fontSize = "20px"; }
          });
        };
        instance.on("click", "penyera-parking-fill", (event: any) => { event.preventDefault?.(); showMapFeaturePopup(event, "parking"); });
        instance.on("click", "penyera-parking-outline", (event: any) => { event.preventDefault?.(); showMapFeaturePopup(event, "parking"); });
        instance.on("click", "penyera-parking-labels", (event: any) => { event.preventDefault?.(); showMapFeaturePopup(event, "parking"); });
        instance.on("mouseenter", "penyera-parking-fill", () => { instance.getCanvas().style.cursor = "pointer"; });
        instance.on("mouseleave", "penyera-parking-fill", () => { instance.getCanvas().style.cursor = ""; });
        instance.on("click", "penyera-trees-symbols", (event: any) => { event.preventDefault?.(); showMapFeaturePopup(event, "tree"); });
        instance.on("mouseenter", "penyera-trees-symbols", () => { instance.getCanvas().style.cursor = "pointer"; });
        instance.on("mouseleave", "penyera-trees-symbols", () => { instance.getCanvas().style.cursor = ""; });

        // Los árboles del editor se representan también como marcadores DOM
        // independientes: no dependen de sprites ni de capas de símbolos.
        fetch("/api/map-features", { cache: "no-store", credentials: "same-origin" })
          .then((response) => { if (!response.ok) throw new Error("No se pudieron recuperar los árboles guardados."); return response.json(); })
          .then((collection) => {
            if (cancelled || !Array.isArray(collection?.features)) return;
            treeMarkers.current.forEach((marker) => marker.remove());
            treeMarkers.current = [];
            const treeKinds: Record<string, { glyph: string; label: string }> = {
              pino: { glyph: "🌲", label: "Pino" }, palmera: { glyph: "🌴", label: "Palmera" },
              frondoso: { glyph: "🌳", label: "Árbol frondoso" }, cipres: { glyph: "🌲", label: "Ciprés" },
              arbol: { glyph: "🌳", label: "Árbol" },
            };
            collection.features.forEach((feature: any) => {
              const kind = String(feature?.properties?.tipo || "").toLowerCase();
              const tree = treeKinds[kind], coordinates = feature?.geometry?.coordinates;
              if (!tree || feature?.geometry?.type !== "Point" || !Array.isArray(coordinates) ||
                  !Number.isFinite(Number(coordinates[0])) || !Number.isFinite(Number(coordinates[1]))) return;
              const lng = Number(coordinates[0]), lat = Number(coordinates[1]);
              if (lng < -0.12 || lng > -0.08 || lat < 38.56 || lat > 38.60) return;
              const properties = feature.properties || {}, name = String(properties.nombre || tree.label);
              const markerElement = document.createElement("button");
              markerElement.type = "button"; markerElement.className = "fest-tree-map-marker";
              markerElement.setAttribute("aria-label", name); markerElement.title = name; markerElement.textContent = tree.glyph;
              markerElement.style.cssText = "width:38px;height:38px;display:flex;align-items:center;justify-content:center;border:2px solid #fffdf7;border-radius:50%;background:#286b48;box-shadow:0 3px 10px rgba(15,45,30,.38);font-size:23px;line-height:1;cursor:pointer;padding:0;";
              markerElement.addEventListener("click", (event) => {
                event.preventDefault(); event.stopPropagation();
                const description = String(properties.descripcion || properties.especie || tree.label);
                const html = '<article style="min-width:170px;padding:13px 15px;border-radius:17px;background:#fff;color:#173f52;font-family:inherit;"><div style="font-size:9px;font-weight:850;letter-spacing:.14em;text-transform:uppercase;color:#64806c;">Arbolado urbano</div><div style="margin-top:4px;font-size:17px;font-weight:900;">' + esc(name) + '</div><p style="margin:6px 0 0;color:#52666b;font-size:12px;line-height:1.45;">' + esc(description) + '</p></article>';
                new api.Popup({ offset: 23, closeButton: true, maxWidth: "270px", className: "fest-carpa-popup" }).setLngLat([lng, lat]).setHTML(html).addTo(instance);
              });
              const marker = new api.Marker({ element: markerElement, anchor: "center" }).setLngLat([lng, lat]).addTo(instance);
              treeMarkers.current.push(marker);
            });
          })
          .catch((error) => console.warn("[map trees] No se pudieron representar los árboles guardados:", error));
      });
      instance.on("click", (event: any) => {
        // En modo edición, los clics sobre marcadores o cubiertas son
        // interacciones con esos elementos, nunca una nueva orden de ubicación.
        const target = event.originalEvent?.target as HTMLElement | null;
        if (target?.closest(".maplibregl-marker")) return;
        if (mapEditingRef.current) {
          pickRef.current?.(event.lngLat.lat, event.lngLat.lng);
          return;
        }
        const overlayLayers = [
          "penyera-carpa-halo-pink",
          "penyera-carpa-halo-violet",
          "penyera-carpa-halo-cyan",
          "penyera-carpa-halo-edge",
          "penyera-carpa-murcia-halo-pink",
          "penyera-carpa-murcia-halo-violet",
          "penyera-carpa-murcia-halo-cyan",
          "penyera-carpa-murcia-halo-edge",
          "penyera-carpa-shadow-soft",
          "penyera-carpa-shadow",
          "penyera-carpa-walls",
          "penyera-carpa-roofs",
          "penyera-carpa-ridge",
          "penyera-carpa-murcia-shadow",
          "penyera-carpa-murcia-walls",
          "penyera-carpa-murcia-roof",
          "penyera-carpa-murcia-ridge",
          "penyera-parking-fill",
          "penyera-trees-symbols",
        ].filter((id) => instance.getLayer(id));
        if (overlayLayers.length) {
          const hits = instance.queryRenderedFeatures(event.point, { layers: overlayLayers });
          if (hits.length) return;
        }
        pickRef.current?.(event.lngLat.lat, event.lngLat.lng);
      });
      resizeObserver = new ResizeObserver(() => {
        if (!map.current) return;
        map.current.resize();
      });
      resizeObserver.observe(el.current);
    }).catch((error) => {
      console.error("No se pudo iniciar el mapa de FestAlfàs", error);
      if (el.current && !cancelled) el.current.innerHTML = '<div class="flex h-full items-center justify-center rounded-2xl bg-[#eaf0ef] p-5 text-center text-sm font-semibold text-[#52666b]">No se ha podido cargar el mapa. Comprueba tu conexión e inténtalo de nuevo.</div>';
    });
    const mapObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        mapObserver.disconnect();
        startMap();
      }
    }, { rootMargin: "0px" });
    if (el.current) mapObserver.observe(el.current);
    return () => {
      cancelled = true;
      mapObserver.disconnect();
      resizeObserver?.disconnect();
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      map.current?.remove();
      map.current = null;
      mapApi.current = null;
      markers.current = {};
      markerSignatures.current = {};
      pickMarker.current = null;
      carpaControlMarkers.current.forEach((marker) => marker.remove());
      carpaControlMarkers.current = [];
      carpaMurciaControlMarkers.current.forEach((marker) => marker.remove());
      carpaMurciaControlMarkers.current = [];
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    const visibility = hideBuildings ? "none" : "visible";
    ["penyera-cv05-buildings-shadow", "penyera-cv05-buildings-fill"].forEach((id) => {
      if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", visibility);
    });
  }, [hideBuildings, mapReady]);

  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    const visibility = selectedCategory === "parking" ? "visible" : "none";
    ["penyera-parking-shadow", "penyera-parking-fill", "penyera-parking-outline", "penyera-parking-labels"].forEach((id) => {
      if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", visibility);
    });
    if (selectedCategory === "parking" && instance.getSource("penyera-cv05-parking")) {
      ["penyera-parking-fill", "penyera-parking-outline", "penyera-parking-labels"].forEach((id) => {
        if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", "visible");
      });
    }
  }, [selectedCategory, mapReady]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    const bounds = instance.getBounds();
    // Solo mantenemos marcadores dentro de la cámara actual; los que quedan
    // fuera se eliminan y se crean cuando la cámara llegue a esa zona.
    const visibles = lugares.filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lng) && bounds.contains([l.lng, l.lat]));
    const incomingIds = new Set(visibles.map((l) => l.id));
    Object.keys(markers.current).forEach((id) => {
      if (!incomingIds.has(id)) {
        markers.current[id].remove();
        delete markers.current[id];
        delete markerSignatures.current[id];
      }
    });
    visibles.forEach((l) => {
      const signature = JSON.stringify([l.lng,l.lat,l.categoria,l.foto,l.fotoZoom,l.fotoX,l.fotoY,l.esMayorales,l.nombre,l.descripcion,l.dia,l.hora,l.detalleId,editPointId===l.id]);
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
          ? `<div style="position:relative;width:56px;height:56px;display:flex;align-items:center;justify-content:center;border:3px solid #D4AF37;border-radius:50%;padding:2px;box-sizing:border-box;background:#D4AF37;box-shadow:0 2px 8px rgba(0,0,0,.38);"><div style="width:46px;height:46px;box-sizing:border-box;overflow:hidden;display:flex;align-items:center;justify-content:center;border:3px solid #fff;border-radius:50%;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;">${l.foto ? `<img src="${esc(l.foto)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" />` : initial}</div><span aria-hidden="true" style="position:absolute;top:-2px;right:-3px;width:23px;height:23px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:2px solid #fff;border-radius:50%;background:#D4AF37;color:#3B2A0A;font-size:14px;font-weight:900;line-height:1;box-shadow:0 2px 5px #0005;">♛</span></div>`
          : l.foto
            ? `<div style="width:50px;height:50px;box-sizing:border-box;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.35);padding:0;display:block;"><img src="${esc(l.foto)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" /></div>`
            : `<div style="width:50px;height:50px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;box-shadow:0 2px 8px rgba(0,0,0,.35);">${initial}</div>`
        : `<div class="fest-pin fest-pin-${esc(l.categoria)}">${icons[l.categoria] || "•"}</div>`;
      const element = document.createElement("div");
      element.className = "festalfas-map-marker";
      element.innerHTML = markerHtml;
      if (l.categoria === "recinto") {
        element.style.filter = "drop-shadow(0 0 3px rgba(255,79,163,.95)) drop-shadow(0 0 7px rgba(134,91,255,.82)) drop-shadow(0 0 11px rgba(53,217,232,.72))";
        element.style.zIndex = "4";
      }
      const isEditingPoint = editPointId === l.id && Boolean(onPointMove);
      if (isEditingPoint) {
        element.style.cursor = "grab";
        element.style.filter = "drop-shadow(0 0 0.22rem rgba(23,63,82,.85))";
        element.style.outline = "3px solid #ffffff";
        element.style.outlineOffset = "3px";
        element.title = "Arrastra este marcador para ajustar su ubicación";
      }
      const marker = new api.Marker({ element, anchor: "center", draggable: isEditingPoint }).setLngLat([l.lng, l.lat]).addTo(instance);
      if (isEditingPoint) {
        marker.on("dragstart", () => { instance.dragPan.disable(); element.style.cursor = "grabbing"; });
        marker.on("dragend", () => {
          const position = marker.getLngLat();
          instance.dragPan.enable();
          element.style.cursor = "grab";
          pointMoveRef.current?.(l.id, position.lat, position.lng);
        });
      }
      if (l.categoria === "penya") {
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          penyaClickRef.current?.(l.id);
        });
        element.addEventListener("mouseenter", () => { marker.setOffset([0, -2]); element.style.zIndex = "20"; element.style.filter = "drop-shadow(0 5px 8px rgba(0,0,0,.35))"; });
        element.addEventListener("mouseleave", () => { marker.setOffset([0, 0]); element.style.zIndex = ""; element.style.filter = ""; });
      } else {
        const categoryLabel: Record<string, string> = { actuacion: "Actuación", evento: "Evento", recinto: "Recinto", servicio: "Servicio", bano: "Baños públicos", emergencia: "Emergencias", agua: "Punto de agua", parking: "Aparcamiento", accesibilidad: "Accesibilidad", informacion: "Información", personalizado: "Punto personalizado" };
        const category = categoryLabel[l.categoria] || "Punto de interés";
        const popupHtml = `<article style="width:100%;overflow:hidden;border-radius:21px;background:#fff;color:#173f52;font-family:inherit;">
          <header style="position:relative;padding:16px 48px 14px 16px;background:linear-gradient(125deg,#173f52 0%,#285d68 72%,#527b72 140%);color:#fff;">
            <div style="font-size:9px;font-weight:850;letter-spacing:.16em;text-transform:uppercase;color:#ffffffb8;">${esc(category)}</div>
            <div style="margin-top:5px;font-size:19px;font-weight:900;letter-spacing:-.035em;line-height:1.12;">${esc(l.nombre)}</div>
          </header>
          <div style="padding:13px 14px 14px;">
            ${l.foto ? `<img src="${esc(l.foto)}" alt="" style="display:block;width:100%;max-height:142px;object-fit:cover;border-radius:13px;margin:0 0 10px"/>` : ""}
            ${l.descripcion ? `<p style="margin:0;color:#52666b;font-size:12px;line-height:1.5;">${esc(l.descripcion)}</p>` : ""}
            ${l.dia ? `<div style="margin-top:10px;padding:9px 10px;border-radius:12px;background:#f2f6f3;color:#52666b;font-size:11px;font-weight:750;">${esc(l.dia)}${l.hora ? " · " + esc(l.hora) : ""}</div>` : ""}
            ${l.detalleId ? `<button type="button" data-detail-id="${esc(l.detalleId)}" style="display:inline-flex;align-items:center;justify-content:center;margin-top:12px;padding:9px 14px;border:0;border-radius:999px;background:#173f52;color:#fff;font-size:11px;font-weight:850;cursor:pointer;">Ver actividad <span style="margin-left:5px;">→</span></button>` : ""}
          </div>
        </article>`;
        const popup = new api.Popup({ offset: 18, closeButton: true, maxWidth: "320px", className: l.categoria === "recinto" ? "fest-carpa-popup" : "fest-map-object-popup" }).setHTML(popupHtml);
        marker.setPopup(popup);
        popup.on("open", () => {
          const root = popup.getElement() as HTMLElement | null;
          const popupContent = root?.querySelector(".maplibregl-popup-content") as HTMLElement | null;
          if (popupContent) {
            popupContent.style.setProperty("padding", "0", "important");
            popupContent.style.setProperty("border-radius", l.categoria === "recinto" ? "27px" : "23px", "important");
            popupContent.style.setProperty("background", "transparent", "important");
            popupContent.style.setProperty("overflow", "visible", "important");
            popupContent.style.setProperty("box-shadow", "0 18px 48px rgba(20,45,54,.22), 0 4px 14px rgba(20,45,54,.09)", "important");
            popupContent.style.setProperty("border", "0", "important");
             popupContent.style.setProperty("outline", "0", "important");
          }
          if (l.categoria === "recinto") { const tip = root?.querySelector(".maplibregl-popup-tip") as HTMLElement | null; if (tip) tip.style.display = "none"; }
          const close = root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement | null;
          if (close) {
            close.style.setProperty("position", "absolute", "important");
            close.style.setProperty("z-index", "5", "important");
            close.style.setProperty("top", "12px", "important");
            close.style.setProperty("right", "12px", "important");
            close.style.setProperty("float", "none", "important");
            close.style.setProperty("display", "flex", "important");
            close.style.setProperty("align-items", "center", "important");
            close.style.setProperty("justify-content", "center", "important");
            close.style.setProperty("width", "27px", "important");
            close.style.setProperty("height", "27px", "important");
            close.style.setProperty("padding", "0", "important");
            close.style.setProperty("border", "1px solid rgba(255,255,255,.45)", "important");
            close.style.setProperty("border-radius", "50%", "important");
            close.style.setProperty("background", "rgba(255,255,255,.17)", "important");
            close.style.setProperty("color", "#fff", "important");
            close.style.setProperty("font-size", "20px", "important");
            close.style.setProperty("line-height", "1", "important");
            close.style.setProperty("text-align", "center", "important");
            close.style.setProperty("backdrop-filter", "blur(8px)", "important");
          }
          const button = root?.querySelector("[data-detail-id]") as HTMLButtonElement | null;
          button?.addEventListener("click", () => itemClickRef.current?.(l.detalleId!));
        });
      }
      markers.current[l.id] = marker;
      markerSignatures.current[l.id] = signature;
    });
  }, [lugares, mapReady, editPointId, Boolean(onPointMove), viewportVersion]);


  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    const drawCarpa = () => {
    if (!instance.isStyleLoaded()) {
      instance.once("idle", drawCarpa);
      return;
    }
    carpaControlMarkers.current.forEach((marker) => marker.remove());
    carpaControlMarkers.current = [];
    const sourceId = "penyera-carpa-temporal";
    const layerIds = ["penyera-carpa-halo-pink", "penyera-carpa-halo-violet", "penyera-carpa-halo-cyan", "penyera-carpa-halo-edge", "penyera-carpa-shadow-soft", "penyera-carpa-shadow", "penyera-carpa-walls", "penyera-carpa-roofs", "penyera-carpa-ridge"];
    if (!carpaEnabled && !carpaEditMode) {
      layerIds.forEach((id) => { if (instance.getLayer(id)) instance.removeLayer(id); });
      if (instance.getSource(sourceId)) instance.removeSource(sourceId);
      return;
    }

    // La instalación se construye en metros alrededor de un centro geográfico.
    // La carpa se representa completamente en 2D: sombras desplazadas, faldones
    // perimetrales, dos paños de cubierta y cumbrera sombreada.
    const centerLat = Number.isFinite(Number(carpaConfig?.lat)) ? Number(carpaConfig?.lat) : 38.580445;
    const centerLng = Number.isFinite(Number(carpaConfig?.lng)) ? Number(carpaConfig?.lng) : -0.102545;
    const rotation = (Number(carpaConfig?.rotation) || 0) * Math.PI / 180;
    const mainWidth = Math.max(8, Math.min(35, Number(carpaConfig?.width) || 20));
    const mainLength = Math.max(15, Math.min(75, Number(carpaConfig?.length) || 50));
    // Proporciones del croquis aprobado: nave principal ~1.000 m²,
    // anexo lateral ~25 m² adosado al muro y entrada ~120 m² en el extremo.
    const sideWidth = Math.max(6, mainWidth * 0.36);
    const sideLength = mainLength * 0.46;
    const entranceWidth = mainWidth * 0.34;
    const entranceLength = Math.max(6, mainWidth * 0.30);
    const cosLat = Math.cos(centerLat * Math.PI / 180);
    const geo = ([x, y]: number[]) => {
      const rx = x * Math.cos(rotation) - y * Math.sin(rotation);
      const ry = x * Math.sin(rotation) + y * Math.cos(rotation);
      return [centerLng + rx / (111320 * cosLat), centerLat + ry / 110540];
    };
    const closeRing = (points: number[][]) => [...points, points[0]!];
    // Redondeo geométrico del perímetro para que el halo siga las siluetas
    // sin esquinas en punta. La cubierta conserva sus paños rectos originales.
    const roundedRect = (cx:number,cy:number,width:number,length:number,radius=1.35,steps=5) => {
      const r=Math.min(radius,width/2-0.01,length/2-0.01);
      const corners=[
        {x:cx+width/2-r,y:cy-length/2+r,start:-90},
        {x:cx+width/2-r,y:cy+length/2-r,start:0},
        {x:cx-width/2+r,y:cy+length/2-r,start:90},
        {x:cx-width/2+r,y:cy-length/2+r,start:180},
      ];
      return corners.flatMap(c=>Array.from({length:steps+1},(_,i)=>{
        const angle=(c.start+i*90/steps)*Math.PI/180;
        return [c.x+r*Math.cos(angle),c.y+r*Math.sin(angle)];
      }));
    };
    const rect = (cx: number, cy: number, width: number, length: number) => [
      [cx-width/2,cy-length/2],[cx+width/2,cy-length/2],
      [cx+width/2,cy+length/2],[cx-width/2,cy+length/2],
    ];
    const sideCenterX = -(mainWidth/2 + sideWidth/2);
    // El anexo queda adosado al lateral izquierdo, hacia la mitad superior.
    const sideCenterY = mainLength * 0.20;
    const entranceCenterY = -(mainLength/2 + entranceLength/2 - 0.5);
    const main = rect(0,0,mainWidth,mainLength);
    const side = rect(sideCenterX,sideCenterY,sideWidth,sideLength);
    const entrance = rect(0,entranceCenterY,entranceWidth,entranceLength);
    const polygon = (kind:string, points:number[][]) => ({
      type:"Feature", properties:{kind},
      geometry:{type:"Polygon",coordinates:[closeRing(points.map(geo))]},
    });
    // Dos grandes faldones inclinados: una cara clara y otra sombreada.
    // El desplazamiento del eje de cumbrera y los aleros crea volumen en 2D.
    const roofBands = (ring:number[][], prefix:string) => {
      const west=ring[0]![0], east=ring[1]![0], south=ring[0]![1], north=ring[2]![1], mid=(west+east)/2;
      const lift=Math.max(0.65,(north-south)*0.018);
      const left=polygon("roof",[[west,south],[mid,south+lift],[mid,north+lift],[west,north]]);
      left.properties={...left.properties,tone:"#faf8f3",part:prefix};
      const right=polygon("roof",[[mid,south+lift],[east,south],[east,north],[mid,north+lift]]);
      right.properties={...right.properties,tone:"#ded6ca",part:prefix};
      return [left,right];
    };
    // La entrada tiene una cubierta apuntada, con cuatro faldones que
    // convergen en una cumbrera/punta central, no una cubierta rectangular.
    const pointedRoof = (ring:number[][], prefix:string) => {
      const cx=ring.reduce((sum,p)=>sum+p[0],0)/ring.length;
      const cy=ring.reduce((sum,p)=>sum+p[1],0)/ring.length;
      const apex:[number,number]=[cx,cy+Math.max(2.2,entranceWidth*0.22)];
      return ring.map((point,i)=>{
        const next=ring[(i+1)%ring.length]!;
        const face=polygon("roof",[[point[0],point[1]],[next[0],next[1]],apex]);
        face.properties={...face.properties,tone:i%2===0?"#faf8f3":"#ded6ca",part:prefix};
        return face;
      });
    };
    const wallStrips = (ring:number[][], thickness=0.65) => {
      const cx=ring.reduce((sum,p)=>sum+p[0],0)/ring.length, cy=ring.reduce((sum,p)=>sum+p[1],0)/ring.length;
      return ring.map((a,i)=>{
        const b=ring[(i+1)%ring.length]!;
        const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
        const dx=cx-mx,dy=cy-my,len=Math.hypot(dx,dy)||1;
        const ix=dx/len*thickness,iy=dy/len*thickness;
        return polygon("wall",[[a[0],a[1]],[b[0],b[1]],[b[0]+ix,b[1]+iy],[a[0]+ix,a[1]+iy]]);
      });
    };
    const entranceRoof = pointedRoof(entrance,"entrance");
    const ridgeBeam = (x:number,y:number,length:number) => polygon("ridge",[[x-0.16,y-length/2],[x+0.16,y-length/2],[x+0.16,y+length/2],[x-0.16,y+length/2]]);
    const shadow = (ring:number[][],kind:string,dx:number,dy:number) => polygon(kind,ring.map(([x,y])=>[x+dx,y+dy]));
    const features = [
      shadow(main,"shadow-soft",3.0,-4.0),shadow(side,"shadow-soft",3.0,-4.0),shadow(entrance,"shadow-soft",3.0,-4.0),
      shadow(main,"shadow",1.3,-1.8),shadow(side,"shadow",1.3,-1.8),shadow(entrance,"shadow",1.3,-1.8),
      polygon("halo",roundedRect(0,0,mainWidth,mainLength,2.8,10)),polygon("halo",roundedRect(sideCenterX,sideCenterY,sideWidth,sideLength,2.0,10)),polygon("halo",roundedRect(0,entranceCenterY,entranceWidth,entranceLength,1.8,10)),
      ...wallStrips(main),...wallStrips(side),...wallStrips(entrance),
      ...roofBands(main,"main"),...roofBands(side,"side"),...entranceRoof,
      shadow(rect(0,0,0.8,mainLength+0.8),"shadow",0.35,-0.45),
      ridgeBeam(0,0,mainLength),ridgeBeam(sideCenterX,sideCenterY,sideLength),ridgeBeam(0,entranceCenterY,entranceLength),
    ];
    const collection={type:"FeatureCollection",features};
    const existingCarpaSource = instance.getSource(sourceId);
    if (existingCarpaSource) existingCarpaSource.setData(collection);
    else instance.addSource(sourceId,{type:"geojson",data:collection});

    // Controles directos de edición: arrastrar el punto central desplaza el
    // conjunto; arrastrar el mando exterior cambia su orientación. Se guarda
    // al soltar para evitar reconstruir las capas mientras el usuario arrastra.
    if (carpaEditMode && onCarpaConfigChange) {
      const makeHandle = (label:string, symbol:string, background:string) => {
        const node=document.createElement("button");
        node.type="button"; node.title=label; node.setAttribute("aria-label",label);
        node.textContent=symbol;
        node.style.cssText="width:34px;height:34px;border:2px solid white;border-radius:50%;background:"+background+";color:white;font-size:19px;font-weight:800;box-shadow:0 2px 9px #0006;cursor:grab;display:flex;align-items:center;justify-content:center;touch-action:none;";
        return node;
      };
      const centerHandle=makeHandle("Arrastrar para mover toda la carpa","✥","#176b91");
      const centerMarker=new (mapApi.current as MapLibreApi).Marker({element:centerHandle,draggable:true,anchor:"center"}).setLngLat([centerLng,centerLat]).addTo(instance);
      centerMarker.on("dragstart",()=>instance.dragPan.disable());centerMarker.on("dragend",()=>{const p=centerMarker.getLngLat();instance.dragPan.enable();onCarpaConfigChange({lat:p.lat,lng:p.lng,rotation:Number(carpaConfig?.rotation)||0});});
      carpaControlMarkers.current.push(centerMarker);
      const handleDistance=mainLength/2+7;
      const handleLng=centerLng+(-Math.sin(rotation)*handleDistance)/(111320*cosLat);
      const handleLat=centerLat+(Math.cos(rotation)*handleDistance)/110540;
      const rotateHandle=makeHandle("Arrastrar para girar la carpa","↻","#b36b25");
      const rotateMarker=new (mapApi.current as MapLibreApi).Marker({element:rotateHandle,draggable:true,anchor:"center"}).setLngLat([handleLng,handleLat]).addTo(instance);
      rotateMarker.on("dragstart",()=>instance.dragPan.disable());rotateMarker.on("dragend",()=>{const p=rotateMarker.getLngLat();const dx=(p.lng-centerLng)*111320*cosLat;const dy=(p.lat-centerLat)*110540;const angle=(Math.atan2(-dx,dy)*180/Math.PI+360)%360;instance.dragPan.enable();onCarpaConfigChange({lat:centerLat,lng:centerLng,rotation:Math.round(angle*10)/10});});
      carpaControlMarkers.current.push(rotateMarker);
    }
    // La carpa queda sobre la cartografía de calles, pero por debajo de las
    // huellas y sombras de los edificios para que estos siempre la tapen.
    const add=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
    add({id:layerIds[0],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#ff4fa3","line-width":96,"line-blur":58,"line-opacity":0.78,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[1],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#865bff","line-width":66,"line-blur":42,"line-opacity":0.68,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[2],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#35d9e8","line-width":42,"line-blur":28,"line-opacity":0.60,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[3],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#fff0a8","line-width":1.2,"line-blur":5,"line-opacity":0.22,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[4],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow-soft"],paint:{"fill-color":"#655b50","fill-opacity":0.18}});
    add({id:layerIds[5],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#655b50","fill-opacity":0.30}});
    add({id:layerIds[6],type:"fill",source:sourceId,filter:["==",["get","kind"],"wall"],paint:{"fill-color":"#d0c4b5","fill-outline-color":"#b9aa98","fill-opacity":1}});
    add({id:layerIds[7],type:"fill",source:sourceId,filter:["==",["get","kind"],"roof"],paint:{"fill-color":["get","tone"],"fill-outline-color":"#d7cfc4","fill-opacity":1}});
    add({id:layerIds[8],type:"fill",source:sourceId,filter:["==",["get","kind"],"ridge"],paint:{"fill-color":"#c9bba8","fill-outline-color":"#a99985","fill-opacity":1}});
    restoreCarpaLayerOrder(instance);
    if (!(instance as any).__penyeraCarpaEvents) {
      (instance as any).__penyeraCarpaEvents = true;
      instance.on("click","penyera-carpa-roofs",(event:any)=>{
        event.preventDefault?.();
        const upcoming=carpaEventRef.current;
        const eventDate=upcoming?.dia ? new Date(String(upcoming.dia).slice(0,10)+"T12:00:00") : null;
        const dateLabel=eventDate && !Number.isNaN(eventDate.getTime())
          ? eventDate.toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"long"})
          : "";
        const upcomingHtml=upcoming
          ? `<section style="margin-top:13px;padding:12px;border:1px solid #e4e9e6;border-radius:14px;background:linear-gradient(135deg,#f7faf8,#edf3f0);">
              <div style="font-size:9px;font-weight:900;letter-spacing:.16em;text-transform:uppercase;color:#9a7629;">Próximo evento</div>
              <div style="margin-top:5px;font-size:15px;line-height:1.25;font-weight:850;color:#173f52;">${esc(upcoming.title)}</div>
              <div style="margin-top:6px;font-size:11px;font-weight:750;color:#52666b;">${esc(dateLabel)}${upcoming.hora ? " · "+esc(upcoming.hora) : ""}</div>
              ${upcoming.lugar ? `<div style="margin-top:4px;font-size:10px;color:#718487;">📍 ${esc(upcoming.lugar)}</div>` : ""}
              ${upcoming.descripcion ? `<p style="margin:7px 0 0;font-size:11px;line-height:1.45;color:#52666b;">${esc(upcoming.descripcion)}</p>` : ""}
              ${upcoming.detalleId ? `<button type="button" data-detail-id="${esc(upcoming.detalleId)}" style="margin-top:9px;border:0;border-radius:999px;background:#173f52;color:white;padding:7px 12px;font-size:10px;font-weight:800;cursor:pointer;">Ver evento →</button>` : ""}
            </section>`
          : `<div style="margin-top:12px;padding:11px 12px;border-radius:13px;background:#f4f7f5;color:#718487;font-size:11px;line-height:1.45;">Todavía no hay eventos programados en este recinto.</div>`;
        const html=`<div style="width:100%;min-height:100%;box-sizing:border-box;font-family:inherit;color:#173f52;background:#ffffff;border-radius:20px;overflow:hidden;">
          <div style="position:relative;overflow:hidden;padding:18px 17px 15px;border-radius:19px;background:linear-gradient(125deg,#173f52 0%,#285d68 62%,#c6a24b 150%);color:white;">
            <div style="font-size:9px;font-weight:850;letter-spacing:.18em;text-transform:uppercase;color:#ffffffb8;">Recinto festero</div>
            <div style="margin-top:4px;font-size:21px;font-weight:900;letter-spacing:-.04em;line-height:1.05;">Carpa municipal</div>
            <div style="margin-top:5px;font-size:10px;font-weight:650;color:#ffffffd9;">Punto de encuentro de las fiestas</div>
            <div aria-hidden="true" style="position:absolute;right:13px;top:10px;font-size:34px;opacity:.22;">⌂</div>
          </div>
          <div style="padding:13px 13px 12px;background:#ffffff;color:#173f52;">
            <p style="margin:0;font-size:11px;line-height:1.5;color:#52666b;">Instalación temporal destinada a actos, celebraciones y actividades festivas de l’Alfàs del Pi.</p>
            <div style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;padding:9px 10px;border-radius:12px;background:#f5f7f5;">
              <span style="font-size:14px;">📍</span><span style="font-size:11px;line-height:1.4;color:#40575e;"><strong style="display:block;color:#173f52;">Ubicación</strong>Parking municipal La Bolleta</span>
            </div>
            ${upcomingHtml}
          </div>
        </div>`;
        const popup=new (mapApi.current as any).Popup({closeButton:true,offset:14,maxWidth:"330px",className:"fest-carpa-popup"}).setLngLat(event.lngLat).setHTML(html).addTo(instance);
        popup.on("open",()=>{
          const root=popup.getElement() as HTMLElement|null;
          const content=root?.querySelector(".maplibregl-popup-content") as HTMLElement|null;
          if(content){
            content.style.padding="0";
            content.style.borderRadius="25px";
            content.style.background="#ffffff";
            content.style.overflow="hidden";
            content.style.boxShadow="0 14px 42px rgba(20,45,54,.22),0 3px 10px rgba(20,45,54,.10)";content.style.border="0";content.style.outline="0";
            const popupRoot=root?.querySelector(".maplibregl-popup") as HTMLElement|null; if(popupRoot){popupRoot.style.background="transparent";popupRoot.style.border="0";popupRoot.style.borderRadius="25px";popupRoot.style.boxShadow="none";}const tip=root?.querySelector(".maplibregl-popup-tip") as HTMLElement|null;if(tip)tip.style.display="none";
          }
          const close=root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement|null;
          if(close){
            close.style.position="absolute";
            close.style.zIndex="3";
            close.style.top="15px";
            close.style.right="15px";
            close.style.width="29px";
            close.style.height="29px";
            close.style.padding="0";
            close.style.border="0";
            close.style.outline="0";
            close.style.borderRadius="50%";
            close.style.borderRadius="50%";
            close.style.background="rgba(255,255,255,.2)";
            close.style.color="#fff";
            close.style.fontSize="20px";
            close.style.lineHeight="25px";
            close.style.backdropFilter="blur(8px)";
          }
          const button=popup.getElement()?.querySelector("[data-detail-id]") as HTMLButtonElement|null;
          button?.addEventListener("click",()=>{const id=button.getAttribute("data-detail-id");if(id)itemClickRef.current?.(id);popup.remove();});
        });
      });
      instance.on("mouseenter","penyera-carpa-roofs",()=>{instance.getCanvas().style.cursor="pointer";});
      instance.on("mouseleave","penyera-carpa-roofs",()=>{instance.getCanvas().style.cursor="";});
    }
    };
    drawCarpa();
    return () => { instance.off("idle", drawCarpa); };
  // Al cambiar los filtros del mapa se reconstruyen las carpas para que
  // nunca dependan del conjunto de marcadores visibles.
  }, [carpaEnabled, carpaEditMode, carpaConfig?.lat, carpaConfig?.lng, carpaConfig?.rotation, carpaConfig?.width, carpaConfig?.length, mapReady, lugares]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    const sourceId = "penyera-carpa-murcia";
    const layerIds = ["penyera-carpa-murcia-halo-pink", "penyera-carpa-murcia-halo-violet", "penyera-carpa-murcia-halo-cyan", "penyera-carpa-murcia-halo-edge", "penyera-carpa-murcia-shadow", "penyera-carpa-murcia-walls", "penyera-carpa-murcia-roof", "penyera-carpa-murcia-ridge"];
    const draw = () => {
      if (!instance.isStyleLoaded()) { instance.once("idle", draw); return; }
      carpaMurciaControlMarkers.current.forEach((marker) => marker.remove());
      carpaMurciaControlMarkers.current = [];
      const config = carpaMurciaConfig || {};
      const hasCenter = Number.isFinite(Number(config.lat)) && Number.isFinite(Number(config.lng));
      if (!carpaMurciaEditMode || !hasCenter) {
        layerIds.forEach((id) => { if (instance.getLayer(id)) instance.removeLayer(id); });
        if (instance.getSource(sourceId)) instance.removeSource(sourceId);
        return;
      }
      const lat = Number(config.lat), lng = Number(config.lng);
      const width = Math.max(8, Math.min(60, Number(config.width) || 20));
      const length = Math.max(12, Math.min(100, Number(config.length) || 50));
      const angle = (Number(config.rotation) || 0) * Math.PI / 180;
      const cosLat = Math.cos(lat * Math.PI / 180);
      const geo = (x:number,y:number) => { const rx=x*Math.cos(angle)-y*Math.sin(angle), ry=x*Math.sin(angle)+y*Math.cos(angle); return [lng+rx/(111320*cosLat),lat+ry/110540]; };
      const ring = [[-width/2,-length/2],[width/2,-length/2],[width/2,length/2],[-width/2,length/2]];
      const roundedRing = (radius=1.5,steps=5) => {
        const r=Math.min(radius,width/2-0.01,length/2-0.01);
        const corners=[
          {x:width/2-r,y:-length/2+r,start:-90},
          {x:width/2-r,y:length/2-r,start:0},
          {x:-width/2+r,y:length/2-r,start:90},
          {x:-width/2+r,y:-length/2+r,start:180},
        ];
        return corners.flatMap(c=>Array.from({length:steps+1},(_,i)=>{
          const a=(c.start+i*90/steps)*Math.PI/180;
          return [c.x+r*Math.cos(a),c.y+r*Math.sin(a)];
        }));
      };
      const close = (pts:number[][]) => [...pts,pts[0]!];
      const feature = (kind:string,pts:number[][],extra:Record<string,any>={}) => ({type:"Feature",properties:{kind,...extra},geometry:{type:"Polygon",coordinates:[close(pts.map(([x,y])=>geo(x,y)))]}});
      const centerY=0;
      const wallStrips=ring.map((a,i)=>{const b=ring[(i+1)%ring.length]!,mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2,dx=-mx,dy=centerY-my,len=Math.hypot(dx,dy)||1,ix=dx/len*0.65,iy=dy/len*0.65;return feature("wall",[a,b,[b[0]+ix,b[1]+iy],[a[0]+ix,a[1]+iy]]);});
      const ridgeLift=Math.max(0.65,length*0.018);
      const roofBands=[
        feature("roof",[[-width/2,-length/2],[0,-length/2+ridgeLift],[0,length/2+ridgeLift],[-width/2,length/2]],{tone:"#faf8f3"}),
        feature("roof",[[0,-length/2+ridgeLift],[width/2,-length/2],[width/2,length/2],[0,length/2+ridgeLift]],{tone:"#ded6ca"}),
      ];
      const features = [
        feature("halo",roundedRing(1.7)),
        feature("shadow",ring.map(([x,y])=>[x+2.6,y-3.4])),
        ...wallStrips,...roofBands,
        feature("ridge",[[-0.16,-length/2],[0.16,-length/2],[0.16,length/2],[-0.16,length/2]],{top:6.12}),
      ];
      const murciaCollection={type:"FeatureCollection",features};
      const existingMurciaSource=instance.getSource(sourceId);
      if(existingMurciaSource)existingMurciaSource.setData(murciaCollection);
      else instance.addSource(sourceId,{type:"geojson",data:murciaCollection});
      // Igual que la carpa principal: encima de las calles y detrás de edificios.
      const addMurciaLayer=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
       addMurciaLayer({id:layerIds[0],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#ff4fa3","line-width":58,"line-blur":30,"line-opacity":0.58,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[1],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#865bff","line-width":40,"line-blur":21,"line-opacity":0.52,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[2],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#35d9e8","line-width":24,"line-blur":14,"line-opacity":0.46,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[3],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#fff0a8","line-width":0.8,"line-blur":8,"line-opacity":0.10,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[4],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#655b50","fill-opacity":0.24}});
       addMurciaLayer({id:layerIds[5],type:"fill",source:sourceId,filter:["==",["get","kind"],"wall"],paint:{"fill-color":"#d9d0c4","fill-outline-color":"#c7b9a8","fill-opacity":1}});
       addMurciaLayer({id:layerIds[6],type:"fill",source:sourceId,filter:["==",["get","kind"],"roof"],paint:{"fill-color":["get","tone"],"fill-outline-color":"#e4ddd3","fill-opacity":1}});
       addMurciaLayer({id:layerIds[7],type:"fill",source:sourceId,filter:["==",["get","kind"],"ridge"],paint:{"fill-color":"#c9bba8","fill-outline-color":"#a99985","fill-opacity":1}});
      restoreCarpaLayerOrder(instance);
      if (carpaMurciaEditMode && onCarpaMurciaConfigChange) {
        const make = (label:string,symbol:string,color:string) => { const node=document.createElement("button");node.type="button";node.title=label;node.setAttribute("aria-label",label);node.textContent=symbol;node.style.cssText="width:34px;height:34px;border:2px solid white;border-radius:50%;background:"+color+";color:white;font-size:19px;font-weight:800;box-shadow:0 2px 9px #0006;cursor:grab;display:flex;align-items:center;justify-content:center;touch-action:none;";return node; };
        const center=new api.Marker({element:make("Arrastrar para mover la carpa de calle Murcia","✥","#176b91"),draggable:true,anchor:"center"}).setLngLat([lng,lat]).addTo(instance);
        center.on("dragstart",()=>instance.dragPan.disable());center.on("dragend",()=>{const p=center.getLngLat();instance.dragPan.enable();onCarpaMurciaConfigChange({lat:p.lat,lng:p.lng,rotation:Number(config.rotation)||0});});carpaMurciaControlMarkers.current.push(center);
        const dist=length/2+7, handleLng=lng+(-Math.sin(angle)*dist)/(111320*cosLat),handleLat=lat+(Math.cos(angle)*dist)/110540;
        const rotate=new api.Marker({element:make("Arrastrar para girar la carpa de calle Murcia","↻","#b36b25"),draggable:true,anchor:"center"}).setLngLat([handleLng,handleLat]).addTo(instance);
        rotate.on("dragstart",()=>instance.dragPan.disable());rotate.on("dragend",()=>{const p=rotate.getLngLat(),dx=(p.lng-lng)*111320*cosLat,dy=(p.lat-lat)*110540,rotation=(Math.atan2(-dx,dy)*180/Math.PI+360)%360;instance.dragPan.enable();onCarpaMurciaConfigChange({lat,lng,rotation:Math.round(rotation*10)/10});});carpaMurciaControlMarkers.current.push(rotate);
      }
      if (!(instance as any).__penyeraMurciaPopup) { (instance as any).__penyeraMurciaPopup=true; instance.on("click",layerIds[6],(event:any)=>{event.preventDefault?.();const popup=new api.Popup({closeButton:true,offset:14,maxWidth:"300px",className:"fest-carpa-popup"}).setLngLat(event.lngLat).setHTML(`<div style="font-family:inherit;color:#173f52;"><div style="padding:18px;border-radius:18px;background:linear-gradient(125deg,#173f52,#285d68);color:white;"><small style="font-weight:850;letter-spacing:.15em;text-transform:uppercase;opacity:.75;">Recinto temporal</small><div style="margin-top:5px;font-size:21px;font-weight:900;">Carpa de la calle Murcia</div></div><p style="padding:12px 5px 4px;font-size:12px;line-height:1.5;color:#52666b;">Instalación temporal de fiestas con cubierta blanca a dos aguas.</p></div>`).addTo(instance);popup.on("open",()=>{const root=popup.getElement() as HTMLElement|null;const content=root?.querySelector(".maplibregl-popup-content") as HTMLElement|null;if(content){content.style.padding="8px";content.style.borderRadius="28px";content.style.background="#fff";content.style.overflow="hidden";content.style.boxShadow="0 14px 42px rgba(20,45,54,.22),0 3px 10px rgba(20,45,54,.10)";content.style.border="0";content.style.outline="0";const tip=root?.querySelector(".maplibregl-popup-tip") as HTMLElement|null;if(tip)tip.style.display="none";}const close=root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement|null;if(close){close.style.top="7px";close.style.right="7px";close.style.width="27px";close.style.height="27px";close.style.padding="0";close.style.border="1px solid rgba(255,255,255,.55)";close.style.borderRadius="50%";close.style.background="rgba(255,255,255,.22)";close.style.color="#fff";close.style.fontSize="19px";close.style.lineHeight="24px";close.style.backdropFilter="blur(7px)";}});}); }
      // No mover las capas al final: deben seguir debajo de los edificios.
    };
    draw();
    return () => { instance.off("idle",draw); };
  }, [carpaMurciaEnabled,carpaMurciaEditMode,carpaMurciaConfig?.lat,carpaMurciaConfig?.lng,carpaMurciaConfig?.rotation,carpaMurciaConfig?.width,carpaMurciaConfig?.length,mapReady,lugares]);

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
    if (!focusPrimaryRecinto) { primaryRecintoFocused.current = false; return; }
    if (!mapReady || !instance || primaryRecintoFocused.current || !primaryRecinto) return;
    const recintoCount = lugares.filter((l) => l.categoria === "recinto").length;
    if (recintoCount !== 1) return;
    primaryRecintoFocused.current = true;
    instance.stop();
    instance.easeTo({ center: [primaryRecinto.lng, primaryRecinto.lat], zoom: 17.4, pitch: 0, duration: 850 });
  }, [focusPrimaryRecinto, primaryRecinto?.lat, primaryRecinto?.lng, lugares, mapReady]);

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
