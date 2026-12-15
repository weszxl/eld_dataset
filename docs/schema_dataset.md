# Contrato Oficial do Dataset — Priorização de Ciclovias em Porto Alegre

Este documento define o **schema oficial exato**, a **unidade espacial**, as **regras de agregação por tipo de geometria** e os **arquivos de entrega (handoff)** entre as três duplas do projeto:

- **Dupla 1 (Engenharia de Dados):** gera a malha hexagonal e o dataset Gold (`Grupos A + B`) em `src/pipeline/`.
- **Dupla 2 (Machine Learning):** executa KDE/DBSCAN, Clusterização, Random Forest e tracking de assertividade no MLflow (`Grupo C`) em `src/ml/`.
- **Dupla 3 (Aplicação Web):** consome o GeoJSON final em `web/`.

---

## 1. Unidade Espacial e Sistema de Coordenadas (CRS)

| Parâmetro | Definição Oficial (Travada) |
| :--- | :--- |
| **Unidade de análise (`id_zona`)** | Grade hexagonal regular (flat-top) de **250 m de raio** (circunraio), largura `500 m`, área cheia `0,16238 km²` |
| **Total de zonas geradas** | **`3.166` hexágonos terrestres** (`POA_0001` a `POA_3166`, ordenados Norte → Sul, Oeste → Leste) |
| **Zonas viáveis para ML (`viavel_ml`)** | **`2.249` hexágonos** (`876` sem malha viária + `41` inviáveis por declividade `> 8%`) |
| **Recorte territorial** | Apenas **território terrestre** de Porto Alegre (`CD_MUN == "4314902"` e `CD_SIT != "9"`, `0,0 km²` sobre o Guaíba, `476,68 km²` cobertos, `94/94` bairros) |
| **Filtro de borda** | Fragmentos recortados com área `< 5%` de um hexágono cheio (`< 0,0081 km²`) descartados (`92` fragmentos = `0,25 km²`) |
| **CRS de processamento (métrico)** | **`EPSG:31982`** (SIRGAS 2000 / UTM zone 22S) — obrigatório para áreas, extensões, buffers e distâncias |
| **CRS de exportação para Web** | **`EPSG:4326`** (WGS84) — padrão GeoJSON para Leaflet/Mapbox |

---

## 2. Inventário de Fontes, Geometrias e Regras de Agregação

Todas as camadas espaciais são reprojetadas para **`EPSG:31982`** antes de qualquer operação geométrica. A malha hexagonal é sempre a tabela base (`left join` em `id_zona`).

| Pilar | Arquivo Fonte | Geometria | CRS Original | Regra de Agregação no Hexágono |
| :--- | :--- | :--- | :--- | :--- |
| Base | `data/1_raw/RS_setores_CD2022.gpkg` *(fallback: `setores_poa_limpo.gpkg`)* | Polígono | `EPSG:4674` | União com `CD_SIT != "9"` para recorte terrestre, `bairro_referencia` (maior sobreposição) e `is_rural` (`> 50%` área rural) |
| Pilar 1 | `data/3_done/limpo_03_geolocalizacao_acidentes.geojson` | Ponto (`1.549`) | `EPSG:4326` | Contagem `within` (`qtd_acidentes_ciclistas`) e soma exata de `indice_gravidade`, `feridos` e `fatais` já alinhados no GeoJSON |
| Pilar 1 | `data/3_done/limpo_04_cruzamentos.geojson` | Linha (`88.347`) | `EPSG:4326` | Extração de nós únicos (`u`, `v`) com grau `>= 3` (`28.424` interseções reais) → contagem e densidade por `km²` |
| Pilar 1/6 | `data/3_done/limpo_05_ciclovias_existentes.geojson` | Linha (`396`) | `EPSG:4326` | `overlay(intersection)` para somar `km` dentro do hexágono (`63,5 km`) + distância da célula à ciclovia mais próxima (`km`) |
| Pilar 1 | `data/3_done/limpo_06_velocidade_maxima.geojson` | Linha (`88.347`) | `EPSG:4326` | `overlay(intersection)` + média de `velocidade_max_kmh` **ponderada pelo comprimento** do trecho |
| Pilar 1 | `data/3_done/limpo_07_proxy_volume_trafego.geojson` | Linha (`88.347`) | `EPSG:4326` | `overlay(intersection)` + `extensao_viaria_metros` + média ponderada de pesos hierárquicos (`trunk: 4`, `primary: 3`, `secondary/tertiary/busway: 2`, demais motorizadas: `1`) |
| Pilar 2 | `data/3_done/setores_poa_limpo.gpkg` | Polígono (`2.730`) | `EPSG:4674` | **Interpolação areal:** `v0001` proporcional à área (`1.329.874` hab); `V06006` e `pct_idosos` por média ponderada pela população alocada; `pct_area_fcu` por proporção de área |
| Pilar 2 | `data/3_done/cnes_poa_limpo.gpkg` | Ponto (`183`) | `EPSG:4674` | Contagem `within` (`qtd_saude_sus`) + distâncias contínuas (`dist_ubs_m`, `dist_hosp_urg_m`) a partir do centroide |
| Pilar 2 | `data/3_done/escolas_poa_limpo.gpkg` | Ponto (`809`) | `EPSG:4674` | Contagem `within` (`qtd_escolas`) + `n_esc_pub_2km` (raio 2 km) + `dist_esc_pub_m` (`313` escolas públicas) |
| Pilar 2 | `data/3_done/assistencia_poa_limpo.gpkg` | Ponto (`35`) | `EPSG:4674` | Contagem `within` (`qtd_assistencia`) + distância contínua (`dist_assist_m`) |
| Pilar 3 | `data/3_done/pilar3_paradas.csv` | Ponto (`5.871`) | `EPSG:4326` (`lat/lon`) | Contagem `within` (`qtd_paradas_terminais_tp` = todas as paradas; `qtd_terminais_tp` = subconjunto com flag `terminal`) |
| Pilar 4 | `data/1_raw/todas_areas_verdes_poa.csv` | Polígono (`1.674`) + Ponto (`5`) | `EPSG:4326` (WKT) | Dissolver (`unary_union`) polígonos para eliminar sobreposições → `pct_area_verde` (`0–100`) |
| Pilar 4/5 | `data/1_raw/inclinacao_por_rua_poa_limpo.csv` | Tabela (`4.835` ruas) | Via malha `limpo_06` | Cruzamento por nome normalizado (incluindo nomes compostos por vírgula) contra `limpo_06` + média ponderada por comprimento (`declividade_media_pct`) |
| Pilar 5/6 | `data/1_raw/pontos_interesse_classificados.csv` | Ponto (`918`) | **`EPSG:31982`** (WKT) | Filtrar **somente `Lazer` (`749`) e `Comércio` (`83`)** (não duplicar Saúde/Educação) → `qtd_lazer_comercio` |
| Pilar 5/6 | `data/1_raw/total_por_bairro.csv` | Tabela (`97` linhas) | N/A | De-para para `94/94` bairros oficiais + divisão pela área terrestre do bairro → `comercios_por_km2_bairro` |

---

## 3. Schema Oficial Exato (44 Colunas do Dataset Gold + 7 Colunas do Grupo C)

### Grupo A — Identificação, Geometria e Filtros Rígidos (15 colunas, já geradas)

| # | Coluna | Tipo | Nulos (`viavel_ml`) | Descrição e Uso |
| :-: | :--- | :--- | :---: | :--- |
| 1 | `id_zona` | `str` | `0%` | Chave primária única (`POA_0001` a `POA_3166`). |
| 2 | `bairro_referencia` | `str` | `0%` | Bairro predominante por área na célula (`94` bairros, título do tooltip). |
| 3 | `area_km2` | `float` | `0%` | Área terrestre real da célula recortada em km² (`0,00815` a `0,16238`). |
| 4 | `area_hex_pct` | `float` | `0%` | Fração preservada em relação a um hexágono cheio (`0,05` a `1,00`). |
| 5 | `is_rural` | `bool` | `0%` | `True` se `> 50%` da célula está em setores rurais (`361` células no extremo sul). |
| 6 | `declividade_media_pct` | `float` | `16,4%` (`368`) | Inclinação média medida ponderada pelo comprimento das vias (%). `NaN` onde só há vias sem nome no OSM. |
| 7 | `declividade_media_pct_imputada` | `float` | **`0%`** | Declividade pronta para ML: preserva `declividade_media_pct` medida e imputa ausentes com vias via **IDW espacial (`k=6`, `1.000 m` em `EPSG:31982`)** + fallback mediana do bairro (`NaN` apenas onde `extensao_viaria_metros == 0`). |
| 8 | `declividade_origem` | `str` | `0%` | Rastreabilidade da declividade: `original`, `idw`, `mediana_bairro`, `mediana_global` ou `sem_vias`. |
| 9 | `inviavel_relevo` | `bool` | `0%` | **Filtro rígido:** `True` quando `declividade_media_pct > 8.0` (`41` células — baseado apenas em declividade medida). |
| 10 | `extensao_viaria_metros` | `float` | `0%` | Extensão total de vias (`limpo_07`) na célula (`0.0` em `876` células sem ruas). |
| 11 | `viavel_ml` | `bool` | `0%` | **Filtro oficial do ML:** `True` quando `extensao_viaria_metros > 0` e `not inviavel_relevo` (`2.249` células). |
| 12 | `km_ciclovias_existentes` | `float` | `0%` | Extensão (km) de ciclovias/ciclofaixas já existentes na célula (`0.0` = déficit total). |
| 13 | `centroide_lat` | `float` | `0%` | Latitude do centroide em `EPSG:4326` (centralização/zoom no mapa Web). |
| 14 | `centroide_lon` | `float` | `0%` | Longitude do centroide em `EPSG:4326` (centralização/zoom no mapa Web). |
| 15 | `geometry` | `MultiPolygon` | `0%` | Geometria terrestre (`EPSG:31982` no GPKG; `EPSG:4326` no GeoJSON Web). |

### Grupo B — Variáveis de Entrada do Modelo / Features (29 colunas, já geradas)

| # | Coluna | Tipo | Pilar | Nulos (`viavel_ml`) | Descrição |
| :-: | :--- | :--- | :---: | :---: | :--- |
| 16 | `qtd_acidentes_ciclistas` | `int` | 1 | `0%` | Contagem de sinistros envolvendo ciclistas (`limpo_03`, soma `1.549`). |
| 17 | `indice_gravidade_total` | `int` | 1 | `0%` | Soma de `feridos * 1 + fatais * 5` na zona (soma `1.640`). |
| 18 | `qtd_feridos_ciclistas` | `int` | 1 | `0%` | Total de feridos nos sinistros da zona (soma `1.500`). |
| 19 | `qtd_fatais_ciclistas` | `int` | 1 | `0%` | Total de vítimas fatais na zona (soma `28`). |
| 20 | `velocidade_media_vias_kmh` | `float` | 1 | `0%` | Média ponderada pelo comprimento da velocidade máxima (`limpo_06`). |
| 21 | `qtd_cruzamentos` | `int` | 1 | `0%` | Contagem de interseções viárias únicas (`u/v` grau `>= 3`, soma `28.424`). |
| 22 | `densidade_cruzamentos_km2` | `float` | 1 | `0%` | `qtd_cruzamentos / area_km2`. |
| 23 | `score_fluxo_motorizado` | `float` | 1 | `2,9%` (`66`) | Média ponderada (`1–4`) da hierarquia das vias motorizadas (`NaN` se só caminhos de pedestre/ciclovia). |
| 24 | `qtd_paradas_terminais_tp` | `int` | 3 | `0%` | Total de paradas de transporte público na célula (`5.845` alocadas, já inclui os terminais). |
| 25 | `qtd_terminais_tp` | `int` | 3 | `0%` | Subconjunto de paradas marcadas como terminal (`TB`/`TC`/`TN`, soma `219`). |
| 26 | `distancia_ciclovia_km` | `float` | 6 | `0%` | Distância euclidiana (km) até a ciclovia existente mais próxima (`0.0` se já contém). |
| 27 | `populacao_total` | `float` | 2 | `0%` | População residente estimada por interpolação areal (IBGE 2022, soma `1.329.874`). |
| 28 | `densidade_hab_km2` | `float` | 2 | `0%` | `populacao_total / area_km2` (aplicar `log1p()` no ML por assimetria extrema). |
| 29 | `renda_mediana_resp` | `float` | 2 | `0,2%` (`5`) | Média ponderada de `V06006` (rendimento mediano mensal dos responsáveis **com rendimento positivo**). |
| 30 | `pct_area_fcu` | `float` | 2 | `0%` | Percentual (`0–100`) da célula sobreposta a Favelas e Comunidades Urbanas (`is_fcu`). |
| 31 | `pct_idosos` | `float` | 2 | `1,1%` (`25`) | Percentual (`0–100`) de moradores 60+. **Mantido separado da renda** (em POA, idosos concentram-se em bairros mais ricos). |
| 32 | `indice_vulnerabilidade_social` | `float` | 2 | `0,2%` (`5`) | Índice (`0–1`): `0.7 * percentil_invertido(renda_mediana_resp) + 0.3 * (pct_area_fcu / 100)`. *(Sem PcD por ausência na base agregada IBGE.)* |
| 33 | `qtd_escolas` | `int` | 2 | `0%` | Escolas georreferenciadas na célula (`808` alocadas; `33` públicas sem GPS ficaram fora). |
| 34 | `qtd_saude_sus` | `int` | 2 | `0%` | Unidades de saúde SUS/públicas ativas (CNES, `183/183`). |
| 35 | `qtd_assistencia` | `int` | 2 | `0%` | Equipamentos de assistência social: CRAS, CREAS, Centro POP (`35/35`). |
| 36 | `qtd_lazer_comercio` | `int` | 5 | `0%` | POIs de `Lazer` e `Comércio` (`832/832`, sem duplicar Saúde/Educação). |
| 37 | `qtd_polos_geradores` | `int` | 2/5 | `0%` | Soma exata: `qtd_escolas + qtd_saude_sus + qtd_assistencia + qtd_lazer_comercio` (`1.858`). |
| 38 | `dist_ubs_m` | `float` | 2 | `0%` | Distância (m) do centroide até a UBS mais próxima (`TP_UNIDADE == '2'`). |
| 39 | `dist_hosp_urg_m` | `float` | 2 | `0%` | Distância (m) até o Hospital/UPA/Pronto-Socorro SUS mais próximo. |
| 40 | `dist_esc_pub_m` | `float` | 2 | `0%` | Distância (m) até a escola pública georreferenciada mais próxima. |
| 41 | `n_esc_pub_2km` | `int` | 2 | `0%` | Contagem de escolas públicas em raio ciclável de `2 km` do centroide. |
| 42 | `dist_assist_m` | `float` | 2 | `0%` | Distância (m) até o CRAS/CREAS/Centro POP mais próximo. |
| 43 | `comercios_por_km2_bairro` | `float` | 5 | `0%` | Densidade comercial do bairro (`total_por_bairro.csv / area_bairro_km2`, `94/94` bairros). |
| 44 | `pct_area_verde` | `float` | 4 | `0%` | Percentual (`0–100`) de cobertura de áreas verdes dissolvidas (`todas_areas_verdes_poa.csv`). |

> **Nota sobre `score_demanda_ciclista` (Pilar 7):** fora do contrato v1 por inexistência de base aberta direta (Strava Metro é restrito a prefeituras; não há pesquisa OD nem 156 georreferenciado no projeto).

### Grupo C — Colunas Geradas pelo Modelo de ML (7 colunas, Dupla 2 → Dupla 3 Web)

| Coluna | Tipo | Origem | Descrição e Uso na Plataforma Web |
| :--- | :--- | :--- | :--- |
| `is_hotspot_acidentes` | `bool` | KDE / DBSCAN (`clustering.py`) | `True` se a célula está em foco quente histórico de sinistros (KDE/DBSCAN sobre centroides ponderados por `qtd_acidentes_ciclistas`). |
| `cluster_id` | `int` | Clusterização (`clustering.py`) | ID do perfil descoberto integrando todos os pilares (`-1` para zonas `viavel_ml == False`). |
| `perfil_zona` | `str` | Clusterização (`clustering.py`) | Rótulo legível do perfil (ex.: *"Crítica: Alta Vulnerabilidade + Déficit"*, *"Inviável - Relevo"*, *"Sem Malha Viária"*). |
| `prob_cluster_critico_rf` | `float` | Random Forest (`train_mlflow.py`) | Probabilidade (`0–1`) prevista pelo Random Forest de pertencer aos clusters prioritários (`0.0` se inviável). |
| `score_prioridade` | `float` | ML (`predict.py`) | Nota final (`0–100`) que define a cor do mapa de calor e o ranking (`0.0` ou `null` se inviável). |
| `nivel_prioridade` | `str` | ML (`predict.py`) | Faixa fixa para filtros no site: `Crítica`, `Alta`, `Média`, `Baixa`, `Inviável - Relevo`, `Sem Malha Viária`. |
| `principais_motivos` | `str` | RF / SHAP (`predict.py`) | Texto curto com os top 3 fatores que mais pesaram naquela célula (exibido no tooltip). |

---

## 4. Linhagem Oficial dos Datasets (Handoff entre Duplas)

| # | Dataset | Script Gerador | Caminho | CRS | Status | Quem Consome |
| :-: | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | Malha Base | `src/pipeline/build_grid.py` | `data/2_processing/malha_hex_250m_poa.gpkg` | `EPSG:31982` | ✅ Pronto | `aggregate_pillars.py` |
| 2 | **Dataset Gold v2 (Entrada Não Supervisionado)** | `src/pipeline/aggregate_pillars.py` | `data/4_gold/dataset_zonas_poa.gpkg` / `.csv` | `EPSG:31982` | ✅ Pronto (v2) | Dupla 2 (`clustering.py`, `eval_assertividade.py` + EDA) |
| 2b | GeoJSON Gold v2 Web (Grupos A+B) | `src/pipeline/aggregate_pillars.py` | `data/4_gold/tabela_mestra_zonas_poa.geojson` *(sincronizado em `web/public/data/`)* | `EPSG:4326` | ✅ Pronto (v2) | Dupla 3 (`web/`) |
| 3 | **Dataset Clusterizado (Entrada Supervisionado)** | `src/ml/clustering.py` | `data/4_gold/zonas_clusterizadas.csv` *(sincronizado em `web/public/data/`)* | Tabular (`id_zona`) | ✅ Pronto (v2, `k=5`) | Dupla 2 (`train_mlflow.py`) + Dupla 3 (`regioes.html`) |
| 4 | **Mapa Final Web (Grupos A+B+C)** | `src/ml/predict.py` | `data/4_gold/mapa_prioridade_poa.geojson` *(sincronizado em `web/public/data/`)* | `EPSG:4326` | ✅ Pronto (v2) | Dupla 3 (`web/`) |
