# Aplicação Web — Ciclovias POA

Mapa interativo das ruas de Porto Alegre, coloridas pela métrica do hexágono
que cobre cada trecho. A interface reutiliza os GeoJSONs gerados pelo pipeline
e permite explorar métricas e filtros enquanto o arquivo final do modelo de ML
ainda não está disponível.

## Executar localmente

Na raiz do repositório, inicie um servidor HTTP:

```bash
python3 -m http.server 8000 --directory web
```

Abra <http://localhost:8000>. Para parar o servidor, volte ao terminal e use
`Ctrl+C`.

Não abra `index.html` diretamente com `file://`: o navegador bloqueia o
carregamento do GeoJSON por segurança. As imagens de satélite do mapa-base e a
biblioteca Leaflet também precisam de conexão com a internet.

## O que já funciona

- Identidade visual em azul-marinho com cabeçalho tipográfico limpo e consistente em todas as páginas.
- Splash screen em vídeo acelerado na abertura do site com controle de som e botão para pular (`Esc`).
- Mapa navegável que colore somente os trechos de rua, sem preencher os
  hexágonos.
- Botão no mapa para alternar entre ruas coloridas e hexágonos preenchidos.
- Botão único que indica o mapa-base ativo (satélite ou rua) e alterna o modo.
- Clique em uma rua ou na região do hexágono para consultar seus indicadores.
- Ao passar o mouse sobre a região de um hexágono, mesmo fora das ruas, os
  trechos daquele hexágono e de até seis vizinhos se elevam sem mudar de cor.
- Navegação limitada à área de Porto Alegre, com zoom mínimo para manter a
  cidade em tamanho legível.
- Coloração por métricas disponíveis no GeoJSON; o seletor só mostra as
  métricas que existem no arquivo carregado.
- Filtros por bairro, prioridade, cluster, zonas sem ciclovia, zonas rurais e
  áreas inviáveis. A camada de ciclovias existentes pode ser ligada ou desligada
  independentemente dos trechos de rua.
- Filtro por nível de prioridade e score ML quando o GeoJSON final estiver
  disponível.
- Indicadores resumidos e lista das 20 zonas viáveis com maiores valores da
  métrica selecionada.
- Painel de gráficos em `graficos.html`, alimentado pelos GeoJSONs do projeto,
  com indicadores de ciclovias, população, acidentes, viabilidade, declividade
  e comparações por bairro. Um histograma por vez pode ser escolhido entre as
  variáveis numéricas disponíveis. Os filtros de bairro, nível de prioridade
  e cluster atualizam os indicadores e gráficos; as opções de cluster são
  identificadas dinamicamente no GeoJSON.
  O gráfico de score recomendado compara a média do score das zonas viáveis
  entre bairros.
  A seção de gráfico personalizado permite escolher os eixos X/Y e o tipo
  (dispersão, linhas ou barras por faixa). Os dados disponíveis são agregados
  por zona e não formam uma série temporal.
- Painel de regiões em `regioes.html`, que pinta as zonas com os rótulos oficiais de
  `public/data/zonas_clusterizadas.csv` (clusterização v2, `k=5`, `2.249` zonas viáveis). As contagens são calculadas a partir
  do CSV e as médias dos indicadores do GeoJSON de prioridade. Cores distintas
  identificam os cinco grupos; a legenda associa cada cor ao ID. A seleção
  destaca o perfil no mapa e mostra seus principais indicadores. O filtro
  “Ocultar zonas sem cluster” funciona nos modos de ruas e hexágonos. A legenda
  fica na lateral e os modos são exclusivos: ruas não aparecem junto dos polígonos.
- Painel de modelos em `modelos.html`, que lê primeiro o resumo exportado em
  `public/data/modelos.json` e usa `public/data/demo/modelos.json` como fallback.
  O link está oculto temporariamente e pode ser reativado em `site-config.js`.

Os textos da interface e os nomes das métricas ficam centralizados em
`web/ui-copy.js`. A página de regiões usa o GeoJSON final do modelo; o catálogo
de `web/public/data/region_clusters.json` associa cada ID a uma cor.

Para adicionar um gráfico à página web, inclua uma definição em
`CHART_CATALOG`, no começo de `web/charts.js`, e cadastre seus textos em
`web/ui-copy.js`. Os tipos reutilizáveis são `ranked-bar` (soma de uma métrica
por bairro), `ranked-average-bar` (média de uma métrica por bairro),
`stacked-bar` (séries somadas por bairro), `binned-bar` (contagens
por faixas numéricas) e `summary-table` (tabela ordenada por métrica). A página
cria o cartão e renderiza a definição automaticamente; por exemplo, um novo
`ranked-bar` precisa apenas de `id`, `title`, `description`, `metric`, `unit`,
`digits`, `color` e `limit`. Use campos que existam no GeoJSON Gold e evite
gráficos temporais enquanto os dados não tiverem datas.

## Dados utilizados

O mapa principal e o painel de gráficos usam os dados das zonas nesta ordem:

1. `public/data/mapa_prioridade_poa.geojson` — saída final da etapa de ML.
2. `public/data/tabela_mestra_zonas_poa.geojson` — Dataset Gold, disponível
   antes da conclusão do ML.

Além disso, precisa de `public/data/ruas_por_hexagono_poa.geojson`, com os
trechos recortados pelos hexágonos e associados à respectiva zona.
O mapa principal também carrega `public/data/ciclovias_existentes_osm.geojson`,
com os trechos existentes do OpenStreetMap; a atribuição ODbL é exibida no mapa.
O mapa principal também carrega `public/data/ciclovias_existentes_osm.geojson`,
com os trechos existentes do OpenStreetMap; a atribuição ODbL é exibida no mapa.

Os caminhos consumidos pelas páginas de mapa ficam centralizados em
`web/data-config.js`. `dataset_zonas_poa.csv` é a tabela sem geometria; os mapas
consomem `tabela_mestra_zonas_poa.geojson`, gerado junto com o CSV e o GPKG pelo
pipeline de agregação. A legenda de clusters fica na lateral da página de
regiões.

Para atualizar o Dataset Gold copiado para o site, execute na raiz:

```bash
cp data/4_gold/tabela_mestra_zonas_poa.geojson web/public/data/tabela_mestra_zonas_poa.geojson
```

Para gerar ou atualizar a camada de ruas recortada pelas zonas, execute na raiz:

```bash
python -m src.pipeline.export_web_roads
```

Quando mudar a malha ou os dados limpos, regenere e publique nesta ordem:

```bash
python -m src.pipeline.build_grid
python -m src.pipeline.aggregate_pillars
cp data/4_gold/tabela_mestra_zonas_poa.geojson web/public/data/tabela_mestra_zonas_poa.geojson
python -m src.pipeline.export_web_roads
```

Se a clusterização oficial mudar, sincronize o CSV copiando `data/4_gold/zonas_clusterizadas.csv`
para `web/public/data/zonas_clusterizadas.csv` (com colunas `id_zona` e `cluster_id`).
Os candidatos de GeoJSON e demais arquivos de entrada do mapa são configurados
em um só lugar, `web/data-config.js`. A página de regiões usa o CSV oficial de
clusters e requer `public/data/mapa_prioridade_poa.geojson` com os indicadores do
modelo, incluindo `score_prioridade` e `nivel_prioridade`.

Quando a etapa de ML gerar o GeoJSON final, copie-o para
`web/public/data/mapa_prioridade_poa.geojson`. O mapa principal passará a
preferir automaticamente esse arquivo.

### Regiões, modelos e dados demonstrativos

- `web/public/data/zonas_clusterizadas.csv` contém os rótulos oficiais por `id_zona`
  usados no mapa de regiões (espelho de `data/4_gold/zonas_clusterizadas.csv`). Zonas ausentes no CSV aparecem sem cluster.
- `web/public/data/mapa_prioridade_poa.geojson` contém as prioridades e indicadores usados nos cartões do mapa de regiões.
- `web/public/data/region_clusters.json` guarda os nomes oficiais de perfil e cores associadas aos IDs de
  cluster (`k=5`).
- `web/ui-copy.js` centraliza textos de interface e rótulos das métricas.
- `web/public/data/demo/modelos.json` preserva os runs e perfis fictícios como
  fallback; não substitui um resumo real exportado.
- `data/daods-mocados/mlflow_cicloviaria.db` é o banco local de tracking. Ele
  fica fora de `web/` para não ser servido como arquivo público.

Para atualizar os dados da página de modelos a partir desse banco, execute na
raiz do repositório:

```bash
python -m src.ml.export_mlflow_summary \
  --tracking-uri sqlite:///data/daods-mocados/mlflow_cicloviaria.db
```

O exportador grava somente os experimentos, parâmetros e métricas suportados
em `web/public/data/modelos.json`. O browser não acessa o banco SQLite. Para
voltar à demonstração, remova o resumo gerado; a página então carrega a fixture
em `public/data/demo/modelos.json`.

## Estrutura

- `index.html` — estrutura da página principal.
- `styles.css` — sistema visual compartilhado, aparência e comportamento responsivo.
- `splash.css` e `splash.js` — splash screen de abertura em vídeo com controles de som e atalho para pular.
- `app.js` — carregamento dos dados, filtros, mapa de ruas e detalhes.
- `data-config.js` — caminhos compartilhados das zonas, ruas e clusters.
- `site-config.js` — flags de visibilidade das páginas; `showModelsPage` pode ser ativada novamente.
- `../src/pipeline/export_web_roads.py` — recorte das ruas pelos hexágonos e
  exportação do GeoJSON usado pela aplicação.
- `graficos.html`, `charts.css` e `charts.js` — painel interativo alimentado pelos GeoJSONs.
- `regioes.html`, `regions.css` e `regions.js` — mapa de clusters com rótulos CSV e catálogo de cores.
- `modelos.html`, `modelos.css` e `modelos.js` — painel de experimentos de clusterização e explicabilidade.
- `public/videos/` — vídeo de abertura da splash screen.
- `public/data/` — GeoJSONs, resumo do MLflow e fixtures demonstrativas consumidas pelo site.
