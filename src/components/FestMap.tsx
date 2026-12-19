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
  // OpenFreeMap ya sirve edificios y carreteras vectoriales. No descargamos
  // los GeoJSON duplicados de 5,5 MB y 1,3 MB: en móviles provocaban un pico
  // innecesario de memoria al llegar al mapa.
  const buildingLayer = map.getStyle().layers.find((layer: any) =>
    layer.type === "fill" &&
    (layer["source-layer"] === "building" || layer["source-layer"] === "buildings") &&
    typeof layer.source === "string"
  );
  const firstSymbol = map.getStyle().layers.find((layer: any) => layer.type === "symbol");
  const before = buildingLayer?.id || firstSymbol?.id;
  const add = (id: string, file: string) => {
    if (!map.getSource(id)) map.addSource(id, {
      type: "geojson", data: base + file, tolerance: 1.25, buffer: 32, maxzoom: 15,
    });
  };
  // Solo se cargan capas locales que aportan información que no ofrece
  // el mapa vectorial base. Se insertan antes de los edificios vectoriales.
  add("penyera-cv05-trees", "trees.geojson");
  add("penyera-cv05-cultivated", "cultivated.geojson");
  add("penyera-cv05-green", "green-areas-classified.geojson");
  add("penyera-cv05-water", "water-areas-classified.geojson");

  const addLayer = (layer: any) => { if (!map.getLayer(layer.id)) map.addLayer(layer, before); };
  addLayer({ id: "penyera-cv05-cultivated-fill", type: "fill", source: "penyera-cv05-cultivated",
    paint: { "fill-color": "#e6e5c9", "fill-opacity": 0.32, "fill-outline-color": "#d4d2b5" } });
  addLayer({ id: "penyera-cv05-water-fill", type: "fill", source: "penyera-cv05-water",
    paint: { "fill-color": "#83c7e5", "fill-opacity": 0.92, "fill-outline-color": "#63afd4" } });
  addLayer({ id: "penyera-cv05-green-fill", type: "fill", source: "penyera-cv05-green",
    paint: { "fill-color": "#b9dcb8", "fill-opacity": 0.94, "fill-outline-color": "#a4cda2" } });
  addLayer({ id: "penyera-cv05-trees-fill", type: "fill", source: "penyera-cv05-trees",
    paint: { "fill-color": "#c8dfc0", "fill-outline-color": "#b3d1aa", "fill-opacity": 0.86 } });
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
        map.setPaintProperty(layer.id, "fill-color", "#c7e2c7");
      }
    } else if (sourceLayer === "park") {
      map.setPaintProperty(layer.id, "fill-color", "#bdddbb");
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

  // Positron prioriza una estética muy limpia y no dibuja los aparcamientos.
  // Recuperamos esa información desde las teselas vectoriales y damos más
  // contraste a calles secundarias, pistas y caminos peatonales.
  const vectorSource = Object.entries(map.getStyle().sources).find(([, source]: [string, any]) => source.type === "vector")?.[0];
  const baseLayer = buildingLayers[0]?.id || styleLayers.find((layer: any) => layer.type === "symbol")?.id;
  if (vectorSource && baseLayer) {
    const addIfMissing = (layer: any) => {
      if (!map.getLayer(layer.id)) map.addLayer(layer, baseLayer);
    };

    // Textura cartográfica de aparcamiento: las teselas vectoriales aportan
    // el contorno real de cada zona etiquetada como parking y esta trama
    // aporta una lectura visual de plazas y pasillo, recortada por ese contorno.
    // No se dibujan plazas inventadas como geometrías geográficas independientes.
    if (!map.hasImage("penyera-parking-surface")) {
      const tile = document.createElement("canvas");
      tile.width = 128;
      tile.height = 128;
      const ctx = tile.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#d4ddd8";
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = "#c5d0ca";
        ctx.fillRect(0, 48, 128, 32);
        ctx.strokeStyle = "#f8fbf8";
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.92;
        // Plazas perpendiculares a ambos lados de un pasillo central.
        for (let x = 8; x <= 120; x += 22) {
          ctx.beginPath();
          ctx.moveTo(x, 3);
          ctx.lineTo(x, 47);
          ctx.moveTo(x, 81);
          ctx.lineTo(x, 125);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(0, 47);
        ctx.lineTo(128, 47);
        ctx.moveTo(0, 81);
        ctx.lineTo(128, 81);
        ctx.stroke();
        ctx.globalAlpha = 1;
        map.addImage("penyera-parking-surface", tile, { pixelRatio: 2 });
      }
    }

    addIfMissing({
      id: "festalfas-parking-areas",
      type: "fill",
      source: vectorSource,
      "source-layer": "landuse",
      filter: ["any", ["==", ["get", "class"], "parking"], ["==", ["get", "subclass"], "parking"]],
      paint: {
        "fill-pattern": "penyera-parking-surface",
        "fill-opacity": 0.96,
        "fill-outline-color": "#82968d",
      },
    });
    addIfMissing({
      id: "festalfas-secondary-roads-casing",
      type: "line",
      source: vectorSource,
      "source-layer": "transportation",
      filter: ["match", ["get", "class"], ["path", "track", "service", "minor"], true, false],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#c8b9a5",
        "line-opacity": 0.9,
        "line-width": ["interpolate", ["linear"], ["zoom"], 13.5, 2.0, 16, 3.2, 19, 5.2],
      },
    });
    addIfMissing({
      id: "festalfas-secondary-roads",
      type: "line",
      source: vectorSource,
      "source-layer": "transportation",
      filter: ["match", ["get", "class"], ["path", "track", "service", "minor"], true, false],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["match", ["get", "class"], "path", "#e7d9c4", "track", "#e7d9c4", "service", "#fffdf9", "minor", "#fffdf9", "#fffdf9"],
        "line-opacity": 1,
        "line-width": ["interpolate", ["linear"], ["zoom"], 13.5, 1.0, 16, 1.9, 19, 3.5],
      },
    });
  }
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
  carpaMurciaConfig,
  carpaMurciaEditMode = false,
  onCarpaMurciaConfigChange,
  editPointId = null,
  onPointMove,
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
  carpaMurciaConfig?: { lat?: number | null; lng?: number | null; rotation?: number; width?: number; length?: number };
  carpaMurciaEditMode?: boolean;
  onCarpaMurciaConfigChange?: (next: { lat: number; lng: number; rotation: number }) => void;
  editPointId?: string | null;
  onPointMove?: (id: string, lat: number, lng: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  const [viewportVersion, setViewportVersion] = useState(0);
  const map = useRef<any>(null);
  const mapApi = useRef<MapLibreApi | null>(null);
  const markers = useRef<Record<string, any>>({});
  const markerSignatures = useRef<Record<string, string>>({});
  const lastFocusedId = useRef<string | null>(null);
  const pickMarker = useRef<any>(null);
  const carpaControlMarkers = useRef<any[]>([]);
  const carpaMurciaControlMarkers = useRef<any[]>([]);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const penyaClickRef = useRef(onPenyaClick);
  penyaClickRef.current = onPenyaClick;
  const itemClickRef = useRef(onItemClick);
  itemClickRef.current = onItemClick;
  const carpaEventRef = useRef(carpaUpcomingEvent);
  carpaEventRef.current = carpaUpcomingEvent;
  const pointMoveRef = useRef(onPointMove);
  pointMoveRef.current = onPointMove;

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let resizeFrame = 0;
    const startMap = () => loadMapLibre().then((api) => {
      if (cancelled || !el.current || map.current) return;
      mapApi.current = api;
      // Zona permitida: casco urbano de l’Alfàs y alrededores próximos.
      // El límite se calcula para el VISO completo, no solo para el centro:
      // así no se puede arrastrar la cámara hasta mostrar territorio exterior.
      // Área de desplazamiento cuadrada de aproximadamente 2 km por lado alrededor del punto inicial.
      const mapCenter: [number, number] = [Number("-0.10229998737249646"), Number("38.57998426262741")];
      const allowedBounds: [[number, number], [number, number]] = [[mapCenter[0] - 0.0114, mapCenter[1] - 0.009], [mapCenter[0] + 0.0114, mapCenter[1] + 0.009]];
      const mapWidth = Math.max(1, el.current.clientWidth);
      const mapHeight = Math.max(1, el.current.clientHeight);
      const centerLat = (allowedBounds[0][1] + allowedBounds[1][1]) / 2;
      const latSpan = allowedBounds[1][1] - allowedBounds[0][1];
      const lngSpan = allowedBounds[1][0] - allowedBounds[0][0];
      // MapLibre usa tiles de 512 px. Este zoom mínimo hace que el área
      // geográfica visible quepa dentro de los límites incluso en escritorio.
      const requiredZoom = Math.log2(Math.max(
        (360 * mapWidth) / (512 * lngSpan),
        (360 * Math.cos(centerLat * Math.PI / 180) * mapHeight) / (512 * latSpan),
      ));
      const cameraMinZoom = Math.max(14.8, Math.ceil((requiredZoom + 0.12) * 10) / 10);
      const metersPerPixel = 156543.03392 * Math.cos(centerLat * Math.PI / 180) / Math.pow(2, cameraMinZoom);
      const halfLng = (mapWidth / 2) * metersPerPixel / (111320 * Math.cos(centerLat * Math.PI / 180));
      const halfLat = (mapHeight / 2) * metersPerPixel / 110540;
      const cameraBounds: [[number, number], [number, number]] = [
        [allowedBounds[0][0] + halfLng, allowedBounds[0][1] + halfLat],
        [allowedBounds[1][0] - halfLng, allowedBounds[1][1] - halfLat],
      ];
      const instance = new api.Map({
        container: el.current,
        style: "https://tiles.openfreemap.org/styles/positron",
        // Centro de referencia de la zona festera: Plaça Major, junto a la iglesia de Sant Josep.
        center: mapCenter,
        zoom: Math.max(cameraMinZoom, initialZoom ?? (window.matchMedia("(max-width: 639px)").matches ? 14.7 : 15.0)),
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        minZoom: cameraMinZoom,
        maxZoom: 19,
        maxBounds: cameraBounds,
        maxBoundsViscosity: 1,
        trackResize: false,
        renderWorldCopies: false,
        antialias: window.innerWidth > 700 && (window.devicePixelRatio || 1) <= 1.5,
        attributionControl: { compact: true },
        canvasContextAttributes: { antialias: window.innerWidth > 700 && (window.devicePixelRatio || 1) <= 1.5 },
      });
      map.current = instance;
      // Actualiza los puntos solo cuando termina el movimiento de cámara.
      instance.on("moveend", () => setViewportVersion((version) => version + 1));
      instance.on("zoomend", () => setViewportVersion((version) => version + 1));
      instance.addControl(new api.NavigationControl({ visualizePitch: false }), "top-right");
      instance.on("load", () => {
        if (cancelled || !map.current) return;
        // La creación de marcadores no puede depender de que una capa decorativa
        // o una tesela vectorial externa esté disponible. Si falla una mejora
        // cartográfica, el mapa y todos sus puntos deben seguir apareciendo.
        // Fijar también el centro al terminar la carga: evita que un estado
        // inicial anterior o una cámara restaurada deje la vista en l’Albir.
        instance.jumpTo({ center: mapCenter, zoom: Math.max(cameraMinZoom, initialZoom ?? (window.matchMedia("(max-width: 639px)").matches ? 14.7 : 15.0)) });
        setMapReady(true);
        try { applyFestAlfasCartography(instance); }
        catch (error) { console.warn("No se pudieron aplicar algunos estilos del mapa; se mantienen los marcadores.", error); }
        try { addOfficialCv05Layers(instance); }
        catch (error) { console.warn("No se pudieron cargar algunas capas cartográficas locales.", error); }
        try { addOfficialStreetLabels(instance); }
        catch (error) { console.warn("No se pudieron cargar las etiquetas de calles.", error); }
      });
      instance.on("click", (event: any) => {
        // En modo edición, los clics sobre marcadores o cubiertas son
        // interacciones con esos elementos, nunca una nueva orden de ubicación.
        const target = event.originalEvent?.target as HTMLElement | null;
        if (target?.closest(".maplibregl-marker")) return;
        const overlayLayers = [
          "penyera-carpa-shadow-soft",
          "penyera-carpa-shadow",
          "penyera-carpa-walls",
          "penyera-carpa-roofs",
          "penyera-carpa-ridge",
          "penyera-carpa-murcia-shadow",
          "penyera-carpa-murcia-walls",
          "penyera-carpa-murcia-roof",
          "penyera-carpa-murcia-ridge",
        ].filter((id) => instance.getLayer(id));
        if (overlayLayers.length) {
          const hits = instance.queryRenderedFeatures(event.point, { layers: overlayLayers });
          if (hits.length) return;
        }
        pickRef.current?.(event.lngLat.lat, event.lngLat.lng);
      });
      resizeObserver = new ResizeObserver(() => {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = 0;
          if (!map.current || !el.current) return;
          const width = Math.max(1, el.current.clientWidth);
          const height = Math.max(1, el.current.clientHeight);
          const required = Math.log2(Math.max(
            (360 * width) / (512 * lngSpan),
            (360 * Math.cos(centerLat * Math.PI / 180) * height) / (512 * latSpan),
          ));
          const min = Math.max(14.8, Math.ceil((required + 0.12) * 10) / 10);
          const mpp = 156543.03392 * Math.cos(centerLat * Math.PI / 180) / Math.pow(2, min);
          const insetLng = (width / 2) * mpp / (111320 * Math.cos(centerLat * Math.PI / 180));
          const insetLat = (height / 2) * mpp / 110540;
          map.current.resize();
          map.current.setMinZoom(min);
          map.current.setMaxBounds([
            [allowedBounds[0][0] + insetLng, allowedBounds[0][1] + insetLat],
            [allowedBounds[1][0] - insetLng, allowedBounds[1][1] - insetLat],
          ]);
          if (map.current.getZoom() < min) map.current.setZoom(min);
        });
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
        const popup = new api.Popup({ offset: 18, closeButton: true, maxWidth: "310px", className: "fest-map-object-popup" }).setHTML(popupHtml);
        marker.setPopup(popup);
        popup.on("open", () => {
          const root = popup.getElement() as HTMLElement | null;
          const popupContent = root?.querySelector(".maplibregl-popup-content") as HTMLElement | null;
          if (popupContent) {
            popupContent.style.setProperty("padding", "0", "important");
            popupContent.style.setProperty("border-radius", "23px", "important");
            popupContent.style.setProperty("background", "transparent", "important");
            popupContent.style.setProperty("overflow", "visible", "important");
            popupContent.style.setProperty("box-shadow", "0 16px 44px rgba(20,45,54,.24), 0 3px 10px rgba(20,45,54,.10)", "important");
            popupContent.style.setProperty("border", "1px solid rgba(220,229,225,.95)", "important");
          }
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
    const layerIds = ["penyera-carpa-shadow-soft", "penyera-carpa-shadow", "penyera-carpa-walls", "penyera-carpa-roofs", "penyera-carpa-ridge"];
    if (!carpaEnabled && !carpaEditMode) {
      layerIds.forEach((id) => { if (instance.getLayer(id)) instance.removeLayer(id); });
      if (instance.getSource(sourceId)) instance.removeSource(sourceId);
      return;
    }

    // La instalación se construye en metros alrededor de un centro geográfico.
    // La geometría queda anclada al terreno y las capas se añaden al final del
    // estilo para quedar por encima de calles, edificios, etiquetas y parques.
    const centerLat = Number.isFinite(Number(carpaConfig?.lat)) ? Number(carpaConfig?.lat) : 38.580445;
    const centerLng = Number.isFinite(Number(carpaConfig?.lng)) ? Number(carpaConfig?.lng) : -0.102545;
    const rotation = (Number(carpaConfig?.rotation) || 0) * Math.PI / 180;
    const mainWidth = Math.max(8, Math.min(35, Number(carpaConfig?.width) || 20));
    const mainLength = Math.max(15, Math.min(75, Number(carpaConfig?.length) || 50));
    // Proporciones revisadas según la indicación: la nave principal es
    // claramente la mayor; el anexo lateral tiene más anchura y superficie
    // que el módulo cuadrado de entrada, que queda como pieza más pequeña.
    const sideWidth = Math.max(6, mainWidth * 0.46);
    const sideLength = Math.max(10, mainLength * 0.58);
    const entranceWidth = Math.max(6, mainWidth * 0.38);
    const entranceLength = entranceWidth;
    const cosLat = Math.cos(centerLat * Math.PI / 180);
    const geo = ([x, y]: number[]) => {
      const rx = x * Math.cos(rotation) - y * Math.sin(rotation);
      const ry = x * Math.sin(rotation) + y * Math.cos(rotation);
      return [centerLng + rx / (111320 * cosLat), centerLat + ry / 110540];
    };
    const closeRing = (points: number[][]) => [...points, points[0]!];
    const rect = (cx: number, cy: number, width: number, length: number) => [
      [cx-width/2,cy-length/2],[cx+width/2,cy-length/2],
      [cx+width/2,cy+length/2],[cx-width/2,cy+length/2],
    ];
    const sideCenterX = -(mainWidth/2 + sideWidth/2);
    // El anexo queda adosado al lateral izquierdo, hacia la mitad superior.
    const sideCenterY = mainLength * 0.22;
    const entranceCenterY = -(mainLength/2 + entranceLength/2);
    const main = rect(0,0,mainWidth,mainLength);
    const side = rect(sideCenterX,sideCenterY,sideWidth,sideLength);
    const entrance = rect(0,entranceCenterY,entranceWidth,entranceLength);
    const polygon = (kind:string, points:number[][]) => ({
      type:"Feature", properties:{kind},
      geometry:{type:"Polygon",coordinates:[closeRing(points.map(geo))]},
    });
    const line = (kind:string, points:number[][]) => ({
      type:"Feature", properties:{kind},
      geometry:{type:"LineString",coordinates:points.map(geo)},
    });
    const roofFaces = (ring:number[][], prefix:string) => {
      const west=ring[0]![0], east=ring[1]![0], south=ring[0]![1], north=ring[2]![1], mid=(west+east)/2;
      return [
        polygon(prefix+"-left",[[west,south],[mid,south],[mid,north],[west,north]]),
        polygon(prefix+"-right",[[mid,south],[east,south],[east,north],[mid,north]]),
      ];
    };
    const roofCenter:[number,number] = [0,entranceCenterY];
    const entranceRoof = [
      polygon("entrance-front",[[entrance[0]![0],entrance[0]![1]],[entrance[1]![0],entrance[1]![1]],roofCenter]),
      polygon("entrance-right",[[entrance[1]![0],entrance[1]![1]],[entrance[2]![0],entrance[2]![1]],roofCenter]),
      polygon("entrance-back",[[entrance[2]![0],entrance[2]![1]],[entrance[3]![0],entrance[3]![1]],roofCenter]),
      polygon("entrance-left",[[entrance[3]![0],entrance[3]![1]],[entrance[0]![0],entrance[0]![1]],roofCenter]),
    ];
    const wall = (kind:string, a:number[], b:number[], dx:number, dy:number) =>
      polygon(kind,[a,b,[b[0]+dx,b[1]+dy],[a[0]+dx,a[1]+dy]]);
    const shadow = (ring:number[][],kind:string,dx:number,dy:number) => polygon(kind,ring.map(([x,y])=>[x+dx,y+dy]));
    const features = [
      // Dos capas desplazadas dan una sombra más suave y una sombra de contacto.
      shadow(main,"shadow-soft",2.3,-3.0),shadow(side,"shadow-soft",2.3,-3.0),shadow(entrance,"shadow-soft",2.3,-3.0),
      shadow(main,"shadow",1.0,-1.5),shadow(side,"shadow",1.0,-1.5),shadow(entrance,"shadow",1.0,-1.5),
      wall("wall-main",main[1]!,main[2]!,1.0,-1.4),
      wall("wall-side",side[1]!,side[2]!,0.8,-1.0),
      wall("wall-entrance",entrance[1]!,entrance[2]!,0.8,-1.0),
      ...roofFaces(main,"main"),...roofFaces(side,"side"),...entranceRoof,
      line("ridge-main",[[0,-mainLength/2],[0,mainLength/2]]),
      line("ridge-side",[[sideCenterX,sideCenterY-sideLength/2],[sideCenterX,sideCenterY+sideLength/2]]),
      // Las cuatro limatesas del pequeño tejado de acceso forman la X del croquis.
      line("ridge-entrance",[[entrance[0]![0],entrance[0]![1]],roofCenter]),
      line("ridge-entrance",[[entrance[1]![0],entrance[1]![1]],roofCenter]),
      line("ridge-entrance",[[entrance[2]![0],entrance[2]![1]],roofCenter]),
      line("ridge-entrance",[[entrance[3]![0],entrance[3]![1]],roofCenter]),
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
    const add=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
    add({id:layerIds[0],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow-soft"],paint:{"fill-color":"#655b50","fill-opacity":0.18}});
    add({id:layerIds[1],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#655b50","fill-opacity":0.30}});
    add({id:layerIds[2],type:"fill",source:sourceId,filter:["in",["get","kind"],["literal",["wall-main","wall-side","wall-entrance"]]],paint:{"fill-color":"#e5e1da","fill-opacity":1,"fill-outline-color":"#c9c3ba"}});
    add({id:layerIds[3],type:"fill",source:sourceId,filter:["in",["get","kind"],["literal",["main-left","main-right","side-left","side-right","entrance-front","entrance-right","entrance-back","entrance-left"]]],paint:{"fill-color":["match",["get","kind"],"main-left","#fffefa","main-right","#f1eee8","side-left","#fffefa","side-right","#f1eee8","entrance-front","#fffefa","entrance-right","#f3f0e9","entrance-back","#faf8f3","entrance-left","#eeeae3","#fffefa"],"fill-outline-color":"#d4d0c8","fill-opacity":1}});
    add({id:layerIds[4],type:"line",source:sourceId,filter:["in",["get","kind"],["literal",["ridge-main","ridge-side","ridge-entrance"]]],paint:{"line-color":"#c3beb5","line-width":1.6,"line-opacity":0.95}});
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
        const html=`<div style="width:100%;font-family:inherit;color:#173f52;">
          <div style="position:relative;overflow:hidden;padding:18px 17px 15px;border-radius:19px;background:linear-gradient(125deg,#173f52 0%,#285d68 62%,#c6a24b 150%);color:white;">
            <div style="font-size:9px;font-weight:850;letter-spacing:.18em;text-transform:uppercase;color:#ffffffb8;">Recinto festero</div>
            <div style="margin-top:4px;font-size:21px;font-weight:900;letter-spacing:-.04em;line-height:1.05;">Carpa municipal</div>
            <div style="margin-top:5px;font-size:10px;font-weight:650;color:#ffffffd9;">Punto de encuentro de las fiestas</div>
            <div aria-hidden="true" style="position:absolute;right:13px;top:10px;font-size:34px;opacity:.22;">⌂</div>
          </div>
          <div style="padding:13px 5px 5px;">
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
            content.style.padding="8px";
            content.style.borderRadius="25px";
            content.style.background="#ffffff";
            content.style.overflow="hidden";
            content.style.boxShadow="0 14px 42px rgba(20,45,54,.22),0 3px 10px rgba(20,45,54,.10)";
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
            close.style.border="1px solid rgba(255,255,255,.55)";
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
    // Asegura que la carpa quede encima de todas las capas vectoriales del estilo.
    layerIds.forEach((id) => { if (instance.getLayer(id)) instance.moveLayer(id); });
    };
    drawCarpa();
    return () => { instance.off("idle", drawCarpa); };
  }, [carpaEnabled, carpaEditMode, carpaConfig?.lat, carpaConfig?.lng, carpaConfig?.rotation, carpaConfig?.width, carpaConfig?.length, mapReady]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    const sourceId = "penyera-carpa-murcia";
    const layerIds = ["penyera-carpa-murcia-shadow", "penyera-carpa-murcia-walls", "penyera-carpa-murcia-roof", "penyera-carpa-murcia-ridge"];
    const draw = () => {
      if (!instance.isStyleLoaded()) { instance.once("idle", draw); return; }
      carpaMurciaControlMarkers.current.forEach((marker) => marker.remove());
      carpaMurciaControlMarkers.current = [];
      const config = carpaMurciaConfig || {};
      const hasCenter = Number.isFinite(Number(config.lat)) && Number.isFinite(Number(config.lng));
      if ((!carpaMurciaEnabled && !carpaMurciaEditMode) || !hasCenter) {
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
      const close = (pts:number[][]) => [...pts,pts[0]!];
      const feature = (kind:string,pts:number[][]) => ({type:"Feature",properties:{kind},geometry:{type:"Polygon",coordinates:[close(pts.map(([x,y])=>geo(x,y)))]}});
      const line = (kind:string,pts:number[][]) => ({type:"Feature",properties:{kind},geometry:{type:"LineString",coordinates:pts.map(([x,y])=>geo(x,y))}});
      const half = width/2;
      const features = [
        feature("shadow",ring.map(([x,y])=>[x+1.6,y-2.2])),
        feature("wall",[[half,-length/2],[half,length/2],[half+0.8,length/2],[half+0.8,-length/2]]),
        feature("left",[[-half,-length/2],[0,-length/2],[0,length/2],[-half,length/2]]),
        feature("right",[[0,-length/2],[half,-length/2],[half,length/2],[0,length/2]]),
        line("ridge",[[0,-length/2],[0,length/2]]),
      ];
      const murciaCollection={type:"FeatureCollection",features};
      const existingMurciaSource=instance.getSource(sourceId);
      if(existingMurciaSource)existingMurciaSource.setData(murciaCollection);
      else instance.addSource(sourceId,{type:"geojson",data:murciaCollection});
      const addMurciaLayer=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
      addMurciaLayer({id:layerIds[0],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#655b50","fill-opacity":0.28}});
      addMurciaLayer({id:layerIds[1],type:"fill",source:sourceId,filter:["==",["get","kind"],"wall"],paint:{"fill-color":"#e5e1da","fill-outline-color":"#c9c3ba"}});
      addMurciaLayer({id:layerIds[2],type:"fill",source:sourceId,filter:["in",["get","kind"],["literal",["left","right"]]],paint:{"fill-color":["match",["get","kind"],"left","#fffefa","#f1eee8"],"fill-outline-color":"#d4d0c8"}});
      addMurciaLayer({id:layerIds[3],type:"line",source:sourceId,filter:["==",["get","kind"],"ridge"],paint:{"line-color":"#c3beb5","line-width":1.6}});
      if (carpaMurciaEditMode && onCarpaMurciaConfigChange) {
        const make = (label:string,symbol:string,color:string) => { const node=document.createElement("button");node.type="button";node.title=label;node.setAttribute("aria-label",label);node.textContent=symbol;node.style.cssText="width:34px;height:34px;border:2px solid white;border-radius:50%;background:"+color+";color:white;font-size:19px;font-weight:800;box-shadow:0 2px 9px #0006;cursor:grab;display:flex;align-items:center;justify-content:center;touch-action:none;";return node; };
        const center=new api.Marker({element:make("Arrastrar para mover la carpa de calle Murcia","✥","#176b91"),draggable:true,anchor:"center"}).setLngLat([lng,lat]).addTo(instance);
        center.on("dragstart",()=>instance.dragPan.disable());center.on("dragend",()=>{const p=center.getLngLat();instance.dragPan.enable();onCarpaMurciaConfigChange({lat:p.lat,lng:p.lng,rotation:Number(config.rotation)||0});});carpaMurciaControlMarkers.current.push(center);
        const dist=length/2+7, handleLng=lng+(-Math.sin(angle)*dist)/(111320*cosLat),handleLat=lat+(Math.cos(angle)*dist)/110540;
        const rotate=new api.Marker({element:make("Arrastrar para girar la carpa de calle Murcia","↻","#b36b25"),draggable:true,anchor:"center"}).setLngLat([handleLng,handleLat]).addTo(instance);
        rotate.on("dragstart",()=>instance.dragPan.disable());rotate.on("dragend",()=>{const p=rotate.getLngLat(),dx=(p.lng-lng)*111320*cosLat,dy=(p.lat-lat)*110540,rotation=(Math.atan2(-dx,dy)*180/Math.PI+360)%360;instance.dragPan.enable();onCarpaMurciaConfigChange({lat,lng,rotation:Math.round(rotation*10)/10});});carpaMurciaControlMarkers.current.push(rotate);
      }
      if (!(instance as any).__penyeraMurciaPopup) { (instance as any).__penyeraMurciaPopup=true; instance.on("click",layerIds[2],(event:any)=>{event.preventDefault?.();const popup=new api.Popup({closeButton:true,offset:14,maxWidth:"300px",className:"fest-carpa-popup"}).setLngLat(event.lngLat).setHTML(`<div style="font-family:inherit;color:#173f52;"><div style="padding:18px;border-radius:18px;background:linear-gradient(125deg,#173f52,#285d68);color:white;"><small style="font-weight:850;letter-spacing:.15em;text-transform:uppercase;opacity:.75;">Recinto temporal</small><div style="margin-top:5px;font-size:21px;font-weight:900;">Carpa de la calle Murcia</div></div><p style="padding:12px 5px 4px;font-size:12px;line-height:1.5;color:#52666b;">Instalación temporal de fiestas con cubierta blanca a dos aguas.</p></div>`).addTo(instance);popup.on("open",()=>{const root=popup.getElement() as HTMLElement|null;const content=root?.querySelector(".maplibregl-popup-content") as HTMLElement|null;if(content){content.style.padding="9px";content.style.borderRadius="24px";content.style.background="#fff";content.style.overflow="hidden";content.style.boxShadow="0 14px 42px rgba(20,45,54,.22),0 3px 10px rgba(20,45,54,.10)";content.style.border="1px solid rgba(220,229,225,.9)";}const close=root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement|null;if(close){close.style.top="7px";close.style.right="7px";close.style.width="27px";close.style.height="27px";close.style.padding="0";close.style.border="1px solid rgba(255,255,255,.55)";close.style.borderRadius="50%";close.style.background="rgba(255,255,255,.22)";close.style.color="#fff";close.style.fontSize="19px";close.style.lineHeight="24px";close.style.backdropFilter="blur(7px)";}});}); }
      layerIds.forEach((id)=>{if(instance.getLayer(id))instance.moveLayer(id);});
    };
    draw();
    return () => { instance.off("idle",draw); };
  }, [carpaMurciaEnabled,carpaMurciaEditMode,carpaMurciaConfig?.lat,carpaMurciaConfig?.lng,carpaMurciaConfig?.rotation,carpaMurciaConfig?.width,carpaMurciaConfig?.length,mapReady]);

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
