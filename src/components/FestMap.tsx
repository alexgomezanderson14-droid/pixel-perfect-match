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
}


export default function FestMap({
  lugares,
  focusId,
  onPick,
  pick,
  onPenyaClick,
  onItemClick,
  carpaEnabled = false,
}: {
  lugares: Lugar[];
  focusId?: string | null;
  onPick?: (lat: number, lng: number) => void;
  pick?: { lat: number; lng: number } | null;
  onPenyaClick?: (id: string) => void;
  onItemClick?: (id: string) => void;
  carpaEnabled?: boolean;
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
    const startMap = () => loadMapLibre().then((api) => {
      if (cancelled || !el.current || map.current) return;
      mapApi.current = api;
      const instance = new api.Map({
        container: el.current,
        // Cartografía base completa: calles, nombres, agua, parques y elementos
        // que no están incluidos en el extracto CV05. Sin clave API.
        // Estilo vectorial sin API key: permite colocar los edificios debajo
        // de nombres, plazas, colegios, paradas y puntos de interés.
        style: "https://tiles.openfreemap.org/styles/positron",
        center: [-0.103, 38.580],
        zoom: window.matchMedia("(max-width: 639px)").matches ? 14.7 : 15.0,
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        minZoom: 13.6,
        maxZoom: 19,
        maxBounds: [[-0.138, 38.536], [-0.024, 38.616]],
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
        addOfficialCv05Layers(instance);
        addOfficialStreetLabels(instance);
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
    if (!mapReady || !instance || !instance.isStyleLoaded()) return;
    const sourceId = "penyera-carpa-temporal";
    const layerIds = ["penyera-carpa-shadow", "penyera-carpa-walls", "penyera-carpa-roofs", "penyera-carpa-ridge"];
    if (!carpaEnabled) {
      layerIds.forEach((id) => { if (instance.getLayer(id)) instance.removeLayer(id); });
      if (instance.getSource(sourceId)) instance.removeSource(sourceId);
      return;
    }
    // Huellas aproximadas tomadas del croquis del usuario. La orientación sigue
    // el muro de Exèrcits Espanyols; las tres piezas se dibujan como geometría,
    // no como un pin, y permanecen ancladas al terreno al mover/zoom del mapa.
    const main = [[-0.10272,38.58016],[-0.10237,38.58016],[-0.10237,38.58073],[-0.10272,38.58073],[-0.10272,38.58016]];
    const side = [[-0.10288,38.58031],[-0.10273,38.58031],[-0.10273,38.58061],[-0.10288,38.58061],[-0.10288,38.58031]];
    const entrance = [[-0.10264,38.58004],[-0.10245,38.58004],[-0.10245,38.58015],[-0.102545,38.58021],[-0.10264,38.58015],[-0.10264,38.58004]];
    const ridge = (ring: number[][]) => {
      const west = Math.min(...ring.slice(0,-1).map(p=>p[0]));
      const east = Math.max(...ring.slice(0,-1).map(p=>p[0]));
      const south = Math.min(...ring.slice(0,-1).map(p=>p[1]));
      const north = Math.max(...ring.slice(0,-1).map(p=>p[1]));
      return [[(west+east)/2,south],[(west+east)/2,north]];
    };
    const roofPolygons = (ring: number[][], prefix: string) => {
      const west=Math.min(...ring.slice(0,-1).map(p=>p[0])), east=Math.max(...ring.slice(0,-1).map(p=>p[0]));
      const south=Math.min(...ring.slice(0,-1).map(p=>p[1])), north=Math.max(...ring.slice(0,-1).map(p=>p[1]));
      const mid=(west+east)/2;
      return [
        {type:"Feature",properties:{kind:prefix+"-left"},geometry:{type:"Polygon",coordinates:[[[west,south],[mid,south],[mid,north],[west,north],[west,south]]]}},
        {type:"Feature",properties:{kind:prefix+"-right"},geometry:{type:"Polygon",coordinates:[[[mid,south],[east,south],[east,north],[mid,north],[mid,south]]]}}
      ];
    };
    const all=[...roofPolygons(main,"main"),...roofPolygons(side,"side"),
      {type:"Feature",properties:{kind:"entrance"},geometry:{type:"Polygon",coordinates:[entrance]}}];
    const walls=[main,side].map((ring,index)=>({type:"Feature",properties:{kind:index?"side":"main"},geometry:{type:"Polygon",coordinates:[[[ring[1][0],ring[1][1]],[ring[1][0]+0.000025,ring[1][1]],[ring[2][0]+0.000025,ring[2][1]],[ring[2][0],ring[2][1]],[ring[1][0],ring[1][1]]]]}}));
    const shadows=[main,side,entrance].map((ring)=>({type:"Feature",properties:{kind:"shadow"},geometry:{type:"Polygon",coordinates:[ring.map(([lng,lat])=>[lng+0.000025,lat-0.000018])]}}));
    const ridges=[main,side].map((ring)=>({type:"Feature",properties:{kind:"ridge"},geometry:{type:"LineString",coordinates:ridge(ring)}}));
    const collection={type:"FeatureCollection",features:[...shadows,...walls,...all,...ridges]};
    if (!instance.getSource(sourceId)) instance.addSource(sourceId,{type:"geojson",data:collection});
    else (instance.getSource(sourceId) as any).setData(collection);
    const add=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
    add({id:layerIds[0],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#786b5d","fill-opacity":0.32}});
    add({id:layerIds[1],type:"fill",source:sourceId,filter:["in",["get","kind"],["literal",["main","side"]]],paint:{"fill-color":"#d4c7b5","fill-opacity":0.98,"fill-outline-color":"#a99a88"}});
    add({id:layerIds[2],type:"fill",source:sourceId,filter:["in",["get","kind"],["literal",["main-left","main-right","side-left","side-right","entrance"]]],paint:{"fill-color":["match",["get","kind"],"main-left","#fffdf7","main-right","#f4eee5","side-left","#fffdf7","side-right","#f4eee5","entrance","#eee5d8","#fffdf7"],"fill-outline-color":"#d4c8b9","fill-opacity":1}});
    add({id:layerIds[3],type:"line",source:sourceId,filter:["==",["get","kind"],"ridge"],paint:{"line-color":"#c7b9a8","line-width":2,"line-opacity":0.95}});
    if (!instance.getLayer("penyera-carpa-roofs") || (instance as any).__penyeraCarpaEvents) return;
    (instance as any).__penyeraCarpaEvents = true;
    instance.on("click","penyera-carpa-roofs",(event:any)=>{event.preventDefault?.();new (mapApi.current as any).Popup({closeButton:true,offset:8,maxWidth:"230px"}).setLngLat(event.lngLat).setHTML("<strong>Carpa municipal</strong><br/><span>Instalación temporal de fiestas · Parking La Bolleta</span>").addTo(instance);});
    instance.on("mouseenter","penyera-carpa-roofs",()=>{instance.getCanvas().style.cursor="pointer";});
    instance.on("mouseleave","penyera-carpa-roofs",()=>{instance.getCanvas().style.cursor="";});
  }, [carpaEnabled, mapReady]);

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
