import os

import geopandas as gpd
import osmnx as ox

place_name = "Porto Alegre, Rio Grande do Sul, Brazil"

if os.path.exists("areas_verdes_poa.gpkg"):
    print("Carregando áreas verdes do computador...")
    areas_verdes = gpd.read_file("areas_verdes_poa.gpkg")
else:
    print("Baixando parques e áreas verdes do OpenStreetMap...")
    tags = {
        'leisure': ['park', 'garden', 'nature_reserve'],
        'landuse': ['forest', 'grass', 'recreation_ground']
    }
    areas_verdes = ox.features_from_place(place_name, tags=tags)
    areas_verdes.to_file("areas_verdes_poa.gpkg", driver="GPKG")
    areas_verdes.to_csv("areas_verdes_poa.csv")

print(f"Pronto! Total de áreas verdes encontradas: {len(areas_verdes)}")
