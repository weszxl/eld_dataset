# Aplicação Web — Ciclovias POA

Mapa interativo dos hexágonos de Porto Alegre. A interface reutiliza o GeoJSON
gerado pelo pipeline em `data/4_gold` e permite explorar métricas e filtros
enquanto o arquivo final do modelo de ML ainda não está disponível.

## Executar localmente

Na raiz do repositório, inicie um servidor HTTP:

```bash
python3 -m http.server 8000 --directory web
```

Abra <http://localhost:8000>. Para parar o servidor, volte ao terminal e use
`Ctrl+C`.

Não abra `index.html` diretamente com `file://`: o navegador bloqueia o
carregamento do GeoJSON por segurança. O mapa-base e a biblioteca Leaflet
também precisam de conexão com a internet.

## O que já funciona

- Mapa navegável com os hexágonos e seleção de zona para ver indicadores.
- Ao passar o mouse, o hexágono sob o cursor e até seis vizinhos se elevam
  com uma sombra suave.
- Navegação limitada à área de Porto Alegre, com zoom mínimo para manter a
  cidade em tamanho legível.
- Coloração por métricas disponíveis no GeoJSON; o seletor só mostra as
  métricas que existem no arquivo carregado.
- Filtros por bairro, zonas sem ciclovia, zonas rurais e áreas inviáveis.
- Filtro por nível de prioridade e score ML quando o GeoJSON final estiver
  disponível.
- Indicadores resumidos e lista das 20 zonas viáveis com maiores valores da
  métrica selecionada.
- Painel de gráficos em `graficos.html`, com comparação por bairro, distribuição
  dos indicadores e relação entre métricas; os filtros atualizam todas as
  visualizações e a página também pode ser aberta pelo menu do mapa.

Antes do resultado final de ML, a lista é um destaque pela métrica escolhida
(por padrão, gravidade de acidentes), não uma previsão do modelo. A interface
exibe um aviso quando está usando o Dataset Gold sem score final.

## Dados utilizados

O aplicativo tenta carregar os arquivos nesta ordem:

1. `public/data/mapa_prioridade_poa.geojson` — saída final da etapa de ML.
2. `public/data/tabela_mestra_zonas_poa.geojson` — Dataset Gold, disponível
   antes da conclusão do ML.

Para atualizar o Dataset Gold copiado para o site, execute na raiz:

```bash
cp data/4_gold/tabela_mestra_zonas_poa.geojson web/public/data/tabela_mestra_zonas_poa.geojson
```

Quando a Dupla de ML gerar o GeoJSON final, copie-o para
`web/public/data/mapa_prioridade_poa.geojson`. O aplicativo passará a preferir
automaticamente esse arquivo.

## Estrutura

- `index.html` — estrutura da página.
- `styles.css` — aparência e comportamento responsivo.
- `app.js` — carregamento dos dados, filtros, mapa e detalhes.
- `graficos.html`, `charts.css` e `charts.js` — painel interativo com gráficos e filtros.
- `public/data/` — GeoJSONs consumidos pelo site.
