# Contrato Oficial do Dataset — Priorização de Ciclovias em Porto Alegre

Este documento define o **schema oficial**, a **unidade espacial**, as **regras de agregação por tipo de geometria** e os **arquivos de entrega (handoff)** entre as três duplas do projeto:

- **Dupla 1 (Engenharia de Dados):** gera a malha hexagonal e o dataset consolidado (`Grupos A + B`) em `src/pipeline/`.
- **Dupla 2 (Machine Learning):** executa KDE/DBSCAN + Clusterização + Random Forest explicativo (`Grupo C`) em `src/ml/`.
- **Dupla 3 (Aplicação Web):** consome o GeoJSON final em `web/`.

---

## 1. Unidade Espacial e Sistema de Coordenadas (CRS)

| Parâmetro | Definição Oficial |
| :--- | :--- |
| **Unidade de análise (`id_zona`)** | Grade hexagonal regular de **250 m de raio** (circunraio), largura ~500 m, área cheia $\approx 0{,}1624\text{ km}^2$ |
| **Formato do identificador** | `POA_0001`, `POA_0002`, ... (ordenado de Norte → Sul, Oeste → Leste) |
| **Recorte territorial** | Apenas **território terrestre** de Porto Alegre (`CD_MUN == "4314902"` e `CD_SIT != "9"`, excluindo massa d'água do Guaíba) |
| **Filtro de borda** | Fragmentos recortados com área $< 5\%$ de um hexágono cheio ($< 0{,}0081\text{ km}^2$) são descartados para evitar distorção em densidades |
| **CRS de processamento (métrico)** | `EPSG:31982` (SIRGAS 2000 / UTM zone 22S) — obrigatório para áreas, comprimentos, buffers e distâncias |
| **CRS de exportação para Web** | `EPSG:4326` (WGS84) — padrão GeoJSON para Leaflet/Mapbox |

---

## 2. Inventário de Fontes, Geometrias e Regras de Agregação

Todas as camadas espaciais são reprojetadas para **`EPSG:31982`** antes de qualquer operação geométrica. A malha hexagonal é sempre a tabela base (`left join` em `id_zona`).

| Pilar | Arquivo Fonte | Geometria | CRS Original | Regra de Agregação no Hexágono |
| :--- | :--- | :--- | :--- | :--- |
| Base | `data/1_raw/RS_setores_CD2022.gpkg` *(fallback: `setores_poa_limpo.gpkg`)* | Polígono | `EPSG:4674` | União com `CD_SIT != "9"` para recorte terrestre e atribuição de `bairro_referencia` (maior sobreposição) |
| Pilar 1 | `data/3_done/limpo_03_geolocalizacao_acidentes.geojson` | Ponto (`1.549`) | `EPSG:4326` | Contagem `within` no hexágono (`qtd_acidentes_ciclistas`) |
| Pilar 1 | `data/3_done/limpo_02_gravidade_acidentes.csv` | Tabela (`1.627`) | N/A | **Pendente:** aguardando reexportação de `limpo_03` com gravidade/ID único para cruzar sem ambiguidade |
| Pilar 1 | `data/3_done/limpo_04_cruzamentos.geojson` | Linha (`88.347`) | `EPSG:4326` | Extrair nós únicos (`u`, `v`) ou densidade de interseções únicas por `km²` (evitar dupla contagem por aresta) |
| Pilar 1/6 | `data/3_done/limpo_05_ciclovias_existentes.geojson` *(padrão v1; substituível por `pilar3_ciclovias.geojson` EPTC)* | Linha (`396`) | `EPSG:4326` | `overlay(intersection)` para somar `km` dentro do hexágono + distância euclidiana até a ciclovia mais próxima (`km`) |
| Pilar 1 | `data/3_done/limpo_06_velocidade_maxima.geojson` | Linha (`88.347`) | `EPSG:4326` | `overlay(intersection)` + média de `velocidade_max_kmh` **ponderada pelo comprimento** do trecho |
| Pilar 1 | `data/3_done/limpo_07_proxy_volume_trafego.geojson` | Linha (`88.347`) | `EPSG:4326` | `overlay(intersection)` + proporção de extensão de vias arteriais/coletoras (`trunk`, `primary`, `secondary`, `tertiary`) |
| Pilar 2 | `data/3_done/setores_poa_limpo.gpkg` | Polígono (`2.730`) | `EPSG:4674` | **Interpolação areal:** `v0001` dividido proporcionalmente à área; `V06006` e `pct_idosos` por média ponderada pela população alocada; `pct_area_fcu` e `is_rural` por proporção de área |
| Pilar 2 | `data/3_done/cnes_poa_limpo.gpkg` | Ponto (`183`) | `EPSG:4674` | Contagem no hexágono + distâncias contínuas (`dist_ubs_m`, `dist_hosp_urg_m`) do centroide do hexágono |
| Pilar 2 | `data/3_done/escolas_poa_limpo.gpkg` | Ponto (`809`) | `EPSG:4674` | Contagem no hexágono + `n_esc_pub_2km` (buffer 2 km) + `dist_esc_pub_m` |
| Pilar 2 | `data/3_done/assistencia_poa_limpo.gpkg` | Ponto (`35`) | `EPSG:4674` | Contagem no hexágono + distância contínua (`dist_assist_m`) |
| Pilar 3 | `data/3_done/pilar3_paradas.csv` | Ponto (`5.871`) | `EPSG:4326` (`lat/lon`) | Contagem `within` (`qtd_paradas_tp` e `qtd_terminais_tp` via coluna `terminal`); plug-in futuro para Trensurb/Catamarã |
| Pilar 4 | `data/1_raw/todas_areas_verdes_poa.csv` | Polígono (`1.674`) + Ponto (`5`) | `EPSG:4326` (WKT) | Dissolver (`union_all`) os polígonos para eliminar sobreposições e calcular `pct_area_verde` sobre `area_km2` |
| Pilar 4/5 | *(À tarde)* Declividade média (DEM/SRTM) | Raster ou Polígono | A confirmar | Média de inclinação (%) por hexágono (`declividade_media_pct`) — plug-in por `id_zona` |
| Pilar 5/6 | `data/1_raw/pontos_interesse_classificados.csv` | Ponto (`918`) | **`EPSG:31982`** (WKT) | Filtrar **somente `Lazer` (`749`) e `Comércio` (`83`)** (não duplicar Saúde/Educação) → contagem no hexágono |
| Pilar 5/6 | `data/1_raw/total_por_bairro.csv` | Tabela (`97`) | N/A | Normalizar nomes abreviados (ex.: `CENTRO HISTORIC` → `Centro Histórico`), dividir pela área do bairro (`comercios_por_km2_bairro`) e fazer merge por `bairro_referencia` |

---

## 3. Schema Oficial de Colunas

### Grupo A — Identificação, Geometria e Filtros Rígidos (Dupla 1)

| Coluna | Tipo | Nulos | Descrição e Uso no Sistema |
| :--- | :--- | :---: | :--- |
| `id_zona` | `str` | Não | Chave primária única do hexágono (`POA_0001`, ...). |
| `bairro_referencia` | `str` | Não | Nome do bairro predominante por área na célula (exibido no título do tooltip). |
| `area_km2` | `float` | Não | Área terrestre real da célula recortada em km² (`<= 0,1624`). |
| `area_hex_pct` | `float` | Não | Fração preservada em relação a um hexágono completo (`0,05` a `1,00`). |
| `is_rural` | `bool` | Não | `True` se > 50% da célula intersecta setores rurais (`CD_SIT` em `5, 7, 8`); filtro analítico/visual. |
| `declividade_media_pct` | `float` | Sim *(até plug-in)* | Inclinação média do terreno (%). **Filtro rígido:** zonas com `> 8%` a `10%` são marcadas como inviáveis. |
| `inviavel_relevo` | `bool` | Não | Flag derivada de `declividade_media_pct > 8.0` (`False` enquanto o dado de relevo não entra). |
| `km_ciclovias_existentes` | `float` | Não | Extensão (km) de infraestrutura cicloviária já existente dentro da zona (`0.0` = déficit máximo). |
| `geometry` | `Polygon` / `MultiPolygon` | Não | Geometria terrestre da célula (`EPSG:31982` no GPKG de modelagem; `EPSG:4326` no GeoJSON Web). |

### Grupo B — Variáveis de Entrada do Modelo (Features dos Pilares 1 a 6)

| Coluna | Tipo | Pilar | Descrição |
| :--- | :--- | :---: | :--- |
| `qtd_acidentes_ciclistas` | `int` | Pilar 1 | Contagem de sinistros envolvendo ciclistas (`limpo_03`) na zona. |
| `indice_gravidade_total` | `float` | Pilar 1 | Soma ponderada de feridos e fatais (`limpo_02 + 03`). *Plug-in após reexportação com chave única.* |
| `velocidade_media_vias_kmh` | `float` | Pilar 1 | Média ponderada pelo comprimento da velocidade máxima (`limpo_06`). `NaN` se sem vias. |
| `densidade_cruzamentos_km2` | `float` | Pilar 1 | Interseções viárias únicas por km² (`limpo_04`). |
| `score_fluxo_motorizado` | `float` | Pilar 1 | Proporção (`0–1`) de extensão de vias arteriais/coletoras (`limpo_07`). |
| `qtd_paradas_terminais_tp` | `int` | Pilar 3 | Total de paradas e terminais de transporte público na zona (`pilar3_paradas.csv` + Trensurb/Catamarã). |
| `distancia_ciclovia_km` | `float` | Pilar 6 | Distância (km) da borda/centroide da zona até a ciclovia existente mais próxima (`0.0` se já contém). |
| `populacao_total` | `float` | Pilar 2 | População residente estimada por interpolação areal (`v0001` IBGE 2022). |
| `densidade_hab_km2` | `float` | Pilar 2 | `populacao_total / area_km2` (aplicar `log1p()` no ML por assimetria extrema). |
| `renda_mediana_resp` | `float` | Pilar 2 | Média ponderada de `V06006` (rendimento mediano mensal dos responsáveis com renda). |
| `pct_area_fcu` | `float` | Pilar 2 | Percentual (`0–100`) da área da zona sobreposta a Favelas e Comunidades Urbanas (`is_fcu`). |
| `pct_idosos` | `float` | Pilar 2 | Percentual (`0–100`) de moradores 60+ (mantido separado da vulnerabilidade de renda). |
| `indice_vulnerabilidade_social` | `float` | Pilar 2 | Índice composto normalizado (`0–1`) combinando baixa renda (`V06006` invertida) e `pct_area_fcu`. *(Nota: sem PcD por ausência na tabela agregada IBGE.)* |
| `qtd_polos_geradores` | `int` | Pilar 2/5 | Soma de escolas (`escolas_poa_limpo`), saúde SUS (`cnes_poa_limpo`), assistência (`assistencia_poa_limpo`) e lazer/comércio (`pontos_interesse_classificados`, sem duplicar saúde/educação). |
| `dist_ubs_m` | `float` | Pilar 2 | Distância (m) até a UBS/Posto de Saúde mais próximo (evita efeito piso de zeros). |
| `dist_hosp_urg_m` | `float` | Pilar 2 | Distância (m) até o Hospital/UPA/Pronto-Socorro SUS mais próximo. |
| `dist_esc_pub_m` | `float` | Pilar 2 | Distância (m) até a escola pública georreferenciada mais próxima. |
| `dist_assist_m` | `float` | Pilar 2 | Distância (m) até o CRAS/CREAS/Centro POP mais próximo. |
| `comercios_por_km2_bairro` | `float` | Pilar 5 | Densidade de comércios no bairro de referência (`total_por_bairro.csv / area_bairro_km2`). |
| `pct_area_verde` | `float` | Pilar 4 | Percentual (`0–100`) de cobertura de áreas verdes na zona (`todas_areas_verdes_poa.csv`). |

> **Nota sobre `score_demanda_ciclista` (Pilar 7):** removida do contrato v1 por inexistência de base aberta direta (Strava Metro é restrito a prefeituras; não há pesquisa OD nem 156 georreferenciado no repositório). Caso o grupo adicione estações BikePOA/bicicletários da EPTC, a coluna pode ser incluída na v2.

### Grupo C — Colunas Geradas pelo Modelo de ML (Dupla 2 → Dupla 3 Web)

A modelagem integra todos os pilares via **aprendizado não supervisionado** (KDE/DBSCAN + Clusterização) seguido de **Random Forest supervisionado (`y = cluster_id`)** para explicabilidade (`Feature Importance`/SHAP) e ranqueamento contínuo:

| Coluna | Tipo | Descrição e Uso na Plataforma Web |
| :--- | :--- | :--- |
| `is_hotspot_acidentes` | `bool` | Indica se a célula está em foco quente espacial de acidentes (KDE/DBSCAN). |
| `cluster_id` | `int` | ID numérico do perfil atribuído pela clusterização (`-1` se inviável por relevo). |
| `perfil_zona` | `str` | Rótulo legível do cluster (ex.: *"Crítica: Alta Vulnerabilidade + Déficit Cicloviário"*). |
| `prob_cluster_critico_rf` | `float` | Probabilidade (`0–1`) prevista pelo Random Forest de pertencer aos clusters prioritários. |
| `score_prioridade` | `float` | Nota final padronizada (`0–100`) usada na cor do mapa de calor e no ranking. |
| `nivel_prioridade` | `str` | Faixa categórica para filtros no site: `Crítica`, `Alta`, `Média`, `Baixa`, `Inviável - Relevo`. |
| `principais_motivos` | `str` | Top 3 fatores que mais pesaram na célula (via SHAP / z-score) para o tooltip. |

---

## 4. Arquivos de Handoff (Contratos entre Duplas)

| Etapa | Script | Arquivo Gerado | CRS | Consumidor |
| :--- | :--- | :--- | :--- | :--- |
| 1. Malha base | `src/pipeline/build_grid.py` | `data/2_processing/malha_hex_250m_poa.gpkg` | `EPSG:31982` | `aggregate_pillars.py` |
| 2. Dataset ML | `src/pipeline/aggregate_pillars.py` | `data/4_gold/dataset_zonas_poa.gpkg` (e `.parquet`) | `EPSG:31982` | Dupla 2 (`src/ml/`) |
| 3. Mapa Web | `src/ml/predict.py` | `data/4_gold/mapa_prioridade_poa.geojson` | `EPSG:4326` | Dupla 3 (`web/`) |
