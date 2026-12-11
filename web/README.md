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

- Logo oficial em PNG transparente e identidade visual em azul-marinho alinhadas à marca em todas as páginas.
- Splash screen em vídeo na abertura do site com controle de som, botão para pular (`Esc`) e opção para rever no rodapé.
- Mapa navegável que colore somente os trechos de rua, sem preencher os
  hexágonos.
- Botão no mapa para alternar entre ruas coloridas e hexágonos preenchidos.
- Botão para alternar o mapa-base entre imagens de satélite e mapa de ruas.
- Clique em uma rua ou na região do hexágono para consultar seus indicadores.
- Ao passar o mouse sobre a região de um hexágono, mesmo fora das ruas, os
  trechos daquele hexágono e de até seis vizinhos se elevam sem mudar de cor.
- Navegação limitada à área de Porto Alegre, com zoom mínimo para manter a
  cidade em tamanho legível.
- Coloração por métricas disponíveis no GeoJSON; o seletor só mostra as
  métricas que existem no arquivo carregado.
- Filtros por bairro, zonas sem ciclovia, zonas rurais e áreas inviáveis.
- Filtro por nível de prioridade e score ML quando o GeoJSON final estiver
  disponível.
- Indicadores resumidos e lista das 20 zonas viáveis com maiores valores da
  métrica selecionada.
- Painel de gráficos em `graficos.html`, com filtros e visualizações interativas
  alimentadas por uma amostra fictícia. Os resultados reais serão conectados
  quando a etapa de ML estiver pronta.
- Painel de regiões em `regioes.html`, com uma prévia estática e fictícia do
  ranking e da legenda. A página não calcula agrupamentos nem scores; essas
  informações deverão vir dos resultados da etapa de ML. O mapa mostra somente
  os contornos das zonas, sem atribuir regiões.

As telas de gráficos e regiões identificam explicitamente os dados de
demonstração, que não representam medições nem resultados do modelo.

## Dados utilizados

O mapa principal usa os dados das zonas nesta ordem:

1. `public/data/mapa_prioridade_poa.geojson` — saída final da etapa de ML.
2. `public/data/tabela_mestra_zonas_poa.geojson` — Dataset Gold, disponível
   antes da conclusão do ML.

Além disso, precisa de `public/data/ruas_por_hexagono_poa.geojson`, com os
trechos recortados pelos hexágonos e associados à respectiva zona.

Para atualizar o Dataset Gold copiado para o site, execute na raiz:

```bash
cp data/4_gold/tabela_mestra_zonas_poa.geojson web/public/data/tabela_mestra_zonas_poa.geojson
```

Para gerar ou atualizar a camada de ruas recortada pelas zonas, execute na raiz:

```bash
python -m src.pipeline.export_web_roads
```

Quando a etapa de ML gerar o GeoJSON final, copie-o para
`web/public/data/mapa_prioridade_poa.geojson`. O mapa principal passará a
preferir automaticamente esse arquivo. As páginas de gráficos e regiões usam
dados de demonstração independentes até que sejam conectadas às saídas finais
da ML.

## Estrutura

- `index.html` — estrutura da página principal.
- `styles.css` — sistema visual compartilhado, aparência e comportamento responsivo.
- `splash.css` e `splash.js` — splash screen de abertura em vídeo com controles de som e atalho para pular.
- `app.js` — carregamento dos dados, filtros, mapa de ruas e detalhes.
- `../src/pipeline/export_web_roads.py` — recorte das ruas pelos hexágonos e
  exportação do GeoJSON usado pela aplicação.
- `graficos.html`, `charts.css` e `charts.js` — painel interativo com dados fictícios.
- `regioes.html`, `regions.css` e `regions.js` — prévia fictícia do ranking e do mapa de regiões.
- `modelos.html`, `modelos.css` e `modelos.js` — painel de experimentos de clusterização e explicabilidade.
- `public/images/` e `public/videos/` — logo oficial e vídeo de abertura da splash screen.
- `public/data/` — GeoJSONs e resumos consumidos pelo site.
