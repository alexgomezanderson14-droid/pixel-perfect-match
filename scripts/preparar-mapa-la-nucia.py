#!/usr/bin/env python3
"""Build an editable QGIS package for the compact urban core of La Nucia."""
import json, os, time, urllib.parse, urllib.request, zipfile
from pathlib import Path
from shapely.geometry import Polygon, LineString, shape, mapping
from shapely.ops import unary_union

OUT = Path("build-la-nucia")
LAYERS = OUT / "capas"
LAYERS.mkdir(parents=True, exist_ok=True)

# Delimitacion de trabajo: casco urbano continuo de La Nucia.
# Excluye la Ciutat Esportiva Camilo Cano y urbanizaciones dispersas.
CORE = Polygon([
    (-0.1395,38.6110), (-0.1360,38.6085), (-0.1240,38.6078),
    (-0.1140,38.6110), (-0.1085,38.6155), (-0.1080,38.6225),
    (-0.1140,38.6275), (-0.1285,38.6280), (-0.1385,38.6235),
    (-0.1395,38.6110)
])
WEST, SOUTH, EAST, NORTH = -0.145, 38.604, -0.103, 38.632
BBOX = f"{SOUTH},{WEST},{NORTH},{EAST}"

QUERY = f"""[out:json][timeout:180];
(
  way["building"]({BBOX});
  way["highway"]({BBOX});
  way["landuse"~"^(grass|forest|meadow|orchard|vineyard|farmland|allotments|recreation_ground|village_green)$"]({BBOX});
  way["leisure"~"^(park|garden|pitch|playground|sports_centre)$"]({BBOX});
  way["natural"~"^(wood|scrub|grassland|water)$"]({BBOX});
  way["water"]({BBOX});
);
out body geom;"""

def get_osm():
    data = urllib.parse.urlencode({"data": QUERY}).encode()
    endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.nchc.org.tw/api/interpreter"
    ]
    errors=[]
    for endpoint in endpoints:
        try:
            req=urllib.request.Request(endpoint, data=data, headers={"User-Agent":"PENYERA-LaNucia-map/1.0"})
            with urllib.request.urlopen(req, timeout=220) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            errors.append(f"{endpoint}: {exc}")
    raise RuntimeError("No se pudo consultar Overpass: " + " | ".join(errors))

def tags_for(element):
    return element.get("tags", {})

def geom_for(element):
    coords=[(p["lon"],p["lat"]) for p in element.get("geometry",[]) if "lon" in p and "lat" in p]
    if len(coords)<2: return None
    if coords[0]==coords[-1] and len(coords)>=4:
        try: return Polygon(coords)
        except Exception: return None
    return LineString(coords)

def clipped(geom):
    if geom is None or geom.is_empty: return None
    try:
        if not geom.is_valid: geom=geom.buffer(0)
        result=geom.intersection(CORE)
        if result.is_empty: return None
        return result
    except Exception:
        return None

def feature(osm_id, tags, geom, props):
    return {"type":"Feature","id":int(osm_id),"properties":props,"geometry":mapping(geom)}

def write_layer(name, features):
    doc={"type":"FeatureCollection","name":name,"features":features}
    (LAYERS/f"{name}.geojson").write_text(json.dumps(doc,ensure_ascii=False,separators=(",",":")),encoding="utf-8")

osm=get_osm()
buildings=[]; roads=[]; green=[]; sports=[]; water=[]; cultivated=[]
for element in osm.get("elements",[]):
    if element.get("type")!="way": continue
    tags=tags_for(element); geom=clipped(geom_for(element))
    if geom is None: continue
    name=tags.get("name") or tags.get("name:ca") or tags.get("ref")
    if "building" in tags and geom.geom_type in ("Polygon","MultiPolygon"):
        area=float(geom.area)
        buildings.append(feature(element["id"],tags,geom,{
          "source":"OpenStreetMap","kind":"building","name":name,
          "height_m":float(tags.get("height",6)) if str(tags.get("height","")).replace(".","",1).isdigit() else 6,
          "min_height_m":0,"height_estimated":not bool(tags.get("height")),
          "footprint_m2":round(area*8.8e9,1),"height_method":"osm-tag-or-default"
        }))
    if "highway" in tags and geom.geom_type in ("LineString","MultiLineString"):
        hw=tags["highway"]
        if hw in ("motorway","trunk","primary","secondary","tertiary","primary_link","secondary_link","tertiary_link"):
            clase="Carretera convencional" if hw not in ("motorway","trunk") else "Carretera principal"
            tipo="Carretera"
        elif hw in ("track","path","footway","bridleway","steps","cycleway"):
            clase="Camino"; tipo="Vial camino"
        else:
            clase="Urbano"; tipo="Calle"
        roads.append(feature(element["id"],tags,geom,{
          "source":"OpenStreetMap","name":name,"ref":tags.get("ref"),
          "highway":hw,"clase_cas":clase,"dtipo_vial":tipo
        }))
    land=tags.get("landuse","")
    leisure=tags.get("leisure","")
    natural=tags.get("natural","")
    if land in ("grass","forest","meadow","allotments","recreation_ground","village_green") or leisure in ("park","garden","playground") or natural in ("wood","scrub","grassland"):
        green.append(feature(element["id"],tags,geom,{
          "source":"OpenStreetMap","name":name,"ficha":"VEG06",
          "landuse":land or None,"leisure":leisure or None,"natural":natural or None
        }))
    if leisure in ("pitch","sports_centre"):
        sports.append(feature(element["id"],tags,geom,{
          "source":"OpenStreetMap","name":name,"kind":"sports_centre" if leisure=="sports_centre" else tags.get("sport","court"),
          "sport":tags.get("sport")
        }))
    if natural=="water" or "water" in tags or land in ("reservoir","basin"):
        water.append(feature(element["id"],tags,geom,{
          "source":"OpenStreetMap","name":name,"water":tags.get("water") or natural or land
        }))
    if land in ("orchard","vineyard","farmland"):
        cultivated.append(feature(element["id"],tags,geom,{
          "source":"OpenStreetMap","name":name,"landuse":land
        }))

write_layer("la-nucia-buildings",buildings)
write_layer("la-nucia-roads",roads)
write_layer("la-nucia-green-areas",green)
write_layer("la-nucia-sports-facilities",sports)
write_layer("la-nucia-water-areas",water)
write_layer("la-nucia-cultivated",cultivated)
(OUT/"limite-casco-urbano.geojson").write_text(json.dumps({"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"Casco urbano de La Nucia","note":"Delimitacion de trabajo; revisar en ortofoto antes de publicar"},"geometry":mapping(CORE)}]},ensure_ascii=False),encoding="utf-8")

readme="""PENYERA - CARTOGRAFIA EDITABLE DE LA NUCIA
==========================================

Capas incluidas (GeoJSON, EPSG:4326):
- la-nucia-buildings.geojson: huellas de edificios
- la-nucia-roads.geojson: calles y carreteras
- la-nucia-green-areas.geojson: zonas verdes
- la-nucia-sports-facilities.geojson: instalaciones deportivas dentro del casco
- la-nucia-water-areas.geojson: agua
- la-nucia-cultivated.geojson: terrenos de cultivo
- ../limite-casco-urbano.geojson: poligono de recorte usado

ABRIR EN QGIS
1. Extrae el ZIP.
2. Arrastra los GeoJSON de la carpeta capas al lienzo de QGIS.
3. Activa la edicion de la capa que quieras corregir, modifica y guarda.
4. No sobrescribas las capas de Alfàs: estas son exclusivamente de La Nucia.

FUENTE Y REVISION
Datos de OpenStreetMap (consulta de diciembre de 2026), licencia ODbL.
La delimitacion corresponde al casco urbano compacto y excluye la Ciutat Esportiva.
La base es preliminar: revisar edificios, nombres y geometrías con ortofoto antes
de incorporarla a la web. No se han inventado ubicaciones de WC ni servicios.
"""
(OUT/"LEEME.txt").write_text(readme,encoding="utf-8")
counts={"edificios":len(buildings),"calles":len(roads),"zonas_verdes":len(green),"deportes":len(sports),"agua":len(water),"cultivo":len(cultivated)}
(OUT/"resumen.json").write_text(json.dumps(counts,ensure_ascii=False,indent=2),encoding="utf-8")
with zipfile.ZipFile("PENYERA-La-Nucia-mapa-editable.zip","w",zipfile.ZIP_DEFLATED) as z:
    for p in OUT.rglob("*"):
        if p.is_file(): z.write(p,p.relative_to(OUT))
print(json.dumps(counts,ensure_ascii=False))
