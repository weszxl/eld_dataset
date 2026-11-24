import os
import osmnx as ox
import geopandas as gpd

place_name = "Porto Alegre, Rio Grande do Sul, Brazil"

# --- RUAS ---
if os.path.exists("ruas_poa.gpkg"):
    print("Carregando ruas do computador...")
    edges = gpd.read_file("ruas_poa.gpkg")
else:
    print("Baixando ruas do OpenStreetMap...")
    graph = ox.graph_from_place(place_name, network_type='drive')
    nodes, edges = ox.graph_to_gdfs(graph)
    edges.to_file("ruas_poa.gpkg", driver="GPKG")

# --- PONTOS DE INTERESSE (POIs) ---
if os.path.exists("pois_poa.gpkg"):
    print("Carregando POIs do computador...")
    pois = gpd.read_file("pois_poa.gpkg")
else:
    print("Baixando POIs do OpenStreetMap...")
    tags = {
        'amenity': ['hospital', 'school', 'university'],
        'public_transport': ['station', 'stop_position']
    }
    pois = ox.features_from_place(place_name, tags=tags)
    pois.to_file("pois_poa.gpkg", driver="GPKG")

print(f"Pronto! Ruas: {len(edges)} | POIs: {len(pois)}")

tags_verdes = {'leisure': ['park', 'garden'], 'landuse': ['forest', 'grass']}
areas_verdes = ox.features_from_place("Porto Alegre, Rio Grande do Sul, Brazil", tags=tags_verdes)
areas_verdes.to_csv("areas_verdes_poa.csv")