# Guia Mestre do Projeto — Priorização de Ciclovias Alimentadoras em Porto Alegre (Grupo 5 | RIA Challenge 01)

> [!TIP]
> **Para que serve este documento:** é o guia completo de ponta a ponta do nosso projeto para **todo o Grupo 5 estudar**, **alinhar os slides ao tema central de Sustentabilidade** e **responder com segurança às perguntas da banca** na sexta-feira. Todos os números aqui foram auditados diretamente no código oficial da `main` (versão **v2**).

---

## 1. Enquadramento CBL e o Tripé da Sustentabilidade (Nosso Fio Condutor!)

### Equipe (Grupo 5 — 3 duplas em paralelo)
- **Dupla 1 — Engenharia de Dados & EDA:** Wesley Stark Ferreira, Lorenzo Marques Conceição
- **Dupla 2 — Machine Learning & MLflow:** Gabrielli Borba de Oliveira (Clusterização), Mariana Isabela Torres (Validação Externa, Random Forest, SHAP e Exportação)
- **Dupla 3 — Aplicação Web:** Miguel Rusch Rodrigues, Eduardo Henrique Leite Calvani

### Enquadramento CBL Oficial
- **Grande Ideia (Big Idea):** **Sustentabilidade** *(setor: Mobilidade Urbana Sustentável)*
- **Pergunta Essencial:** *"Como podemos tornar os deslocamentos diários na cidade de Porto Alegre mais sustentáveis para a população?"*
- **Desafio (Challenge):** *"Identificar e priorizar, com base em dados reais e nas características de cada região, os locais mais adequados para a implantação de ciclovias alimentadoras em Porto Alegre — integrando segurança viária, inclusão social, transporte público, relevo/áreas verdes, polos geradores e conectividade — para ampliar a mobilidade urbana sustentável e reduzir emissões de CO₂."*

### Por que este projeto é sobre Sustentabilidade (e NÃO "só sobre acidentes")
O ponto mais importante da nossa narrativa: **segurança viária é apenas 1 dos 6 pilares do modelo**. Ela existe porque ninguém troca o carro pela bicicleta se o trajeto não for seguro — mas o objetivo maior é **viabilizar a mobilidade sustentável completa** sobre os **3 pilares do Tripé da Sustentabilidade (*Triple Bottom Line*)**:

| Eixo da Sustentabilidade | Como o nosso projeto resolve na prática | Evidências concretas nos dados e resultados |
| :--- | :--- | :--- |
| **🌿 Ambiental** *(descarbonização e respeito ao território)* | Prioriza **ciclovias alimentadoras ("solução de última milha")** conectando bairros residenciais às paradas e terminais de ônibus para substituir viagens curtas de carro por transporte ativo + coletivo, respeitando a topografia e integrando áreas verdes. | • Integra **`5.845` paradas e `219` terminais** da EPTC + **`1.674` polígonos de áreas verdes** (SMAMUS).<br>• Filtra automaticamente **`41` zonas de morros íngremes (`> 8%`)** e trata **`368` nulos de relevo com IDW espacial** (sem achatar morros).<br>• Estimativa de impacto do grupo (CBL): um único corredor cicloviário de bairro evita cerca de **`50,6 t CO₂/ano`** — equivalente a **`350–400` árvores adultas**. |
| **🤝 Social** *(equidade territorial, segurança e transparência)* | Evita que a infraestrutura cicloviária fique concentrada apenas no Centro/bairros de maior renda, cruzando vulnerabilidade social, acesso a serviços públicos essenciais e segurança viária com explicabilidade aberta à população. | • Cruza **IBGE Censo 2022 (`1,33 milhão` de hab., renda e FCUs)** + **`808` escolas** + **`183` unidades SUS** + **`35` CRAS/CREAS**.<br>• O Cluster **`1: Crítica`** (`419` zonas, `1.116` hab/hex, `0%` rural) dá protagonismo a periferias densas e vulneráveis (**Restinga, Lomba do Pinheiro, Mário Quintana, Santa Rosa de Lima**), equilibrando com o Cluster **`2: Alto Risco Viário`** (`603` zonas, eixos centrais).<br>• **SHAP local** explica em português os 3 motivos de cada nota — zero "caixa-preta" para audiências públicas. |
| **💰 Econômico** *(eficiência do orçamento público e economia urbana)* | Recursos públicos são finitos: o modelo funciona como **triagem técnica objetiva** para investir onde o retorno social, viário e de demanda é maior, além de estimular o comércio de bairro e reduzir custos individuais e hospitalares. | • **Eficiência comprovada sem *leakage* (Exp. 2):** focar nos **Top 20% das zonas já captura `66,5%` (~2/3) dos pontos críticos reais** da cidade (`Recall@Top20%`), com `ROC-AUC = 0,8948`.<br>• **Zero desperdício em áreas vazias ou inviáveis:** guarda anti-rural automatizada (`0` alertas) impede obras em áreas rurais desabitadas (`37–62` hab/hex), e o filtro `viavel_ml` exclui `876` zonas sem ruas e `41` morros.<br>• Integra **`comercios_por_km2_bairro` (`94/94` bairros)** e **`1.858` polos geradores**, além de reduzir gasto familiar com deslocamento e custos públicos de saúde com sinistros (`1.500` feridos e `28` fatais). |

### Base Legal Estruturante: Lei Complementar nº 951/2022 (PMU de Porto Alegre)
Para que a escolha das variáveis não fosse arbitrária, ancoramos o projeto na **Lei Complementar nº 951/2022** (Plano de Mobilidade Urbana de Porto Alegre, alinhado à Lei Federal nº 12.587/2012, ao PDDUA LC nº 434/1999, ao PDCI LC nº 626/2009, ao CTB Lei nº 9.503/1997 e à Agenda 2030 / ODS 11 da ONU). Derivamos **7 pilares** — dos quais **6 entraram diretamente no dataset** e o **7º orientou a transparência da interface e os próximos passos**:

| # | Pilar (baseado na LC nº 951/2022) | Artigos | Status na Entrega Final (Gold v2 + ML) |
| :-: | :--- | :--- | :--- |
| **1** | **Segurança Viária** | Art. 10 | ✅ **Implementado** (acidentes/gravidade EPTC, cruzamentos, velocidade OSM+CTB, proxy de fluxo motorizado). |
| **2** | **Acessibilidade e Inclusão** | Art. 6º | ✅ **Implementado** (IBGE 2022: densidade, renda/FCU, idosos; escolas, saúde SUS, CRAS/CREAS). *(Sem PcD/largura de calçadas por ausência de base aberta.)* |
| **3** | **Integração com Outros Modais** | Arts. 2º e 7º | ✅ **Implementado** (`5.845` paradas e `219` terminais EPTC). *(Sem contagem de passageiros/bicicletários.)* |
| **4** | **Sustentabilidade Ambiental e Relevo** | Arts. 1º, 12 e 13 | ✅ **Implementado** (declividade por rua + IDW espacial e `1.674` áreas verdes). *(Sem sensores de ar/calor por trecho.)* |
| **5** | **Qualificação do Espaço Urbano** | Art. 12 | 🟡 **Parcial** (`1.858` polos geradores, comércio em `94/94` bairros e relevo; **sem largura de pista, nº de faixas ou pavimentação**). |
| **6** | **Planejamento e Continuidade da Rede** | Art. 16, inc. II | 🟡 **No nível de zona** (`63,5 km` de ciclovias OSM e distância contínua até a rede; **sem roteamento em grafos rua a rua**). |
| **7** | **Participação Social e Monitoramento** | Arts. 14, 23–26 | 🟡 **Transparência na Web / fora do dataset** (sem Strava Metro, Pesquisa OD ou 156 abertos; a interface com SHAP apoia consultas públicas). |

### Evolução Honesta do Escopo: Proposta Inicial (CBL/Dossiê) → Entrega Final
> [!NOTE]
> Os mentores avaliam explicitamente **o processo de desenvolvimento, as decisões tomadas e os aprendizados**. Explicar com clareza por que evoluímos do planejamento inicial para a solução final demonstra rigor científico.

| Tema | Proposta Inicial (CBL / Dossiê) | O que descobrimos na prática | Decisão adotada na entrega final |
| :--- | :--- | :--- | :--- |
| **Granularidade (ruas/grafos vs. hexágonos)** | Recomendar **quais ruas exatas** receberiam ciclovias e avaliar continuidade de rotas conectadas. | **1)** Não existe base aberta com a **largura das ruas** (sem saber se a pista comporta ciclovia, sugerir rua exata seria tecnicamente irresponsável). **2)** Otimização de rotas contínuas em grafos foge ao prazo de 6 semanas do Challenge. | Pivotamos para **triagem estratégica em malha hexagonal uniforme (`R = 250 m`, `3.166` zonas)** apontando *onde* priorizar e *por quê*, deixando o traçado rua a rua para vistoria de engenharia e grafos para uma v3. |
| **Variável-alvo do ML** | Coluna booleana simples `"é viável?"`. | Viabilidade física (ter rua + declividade `<= 8%`) é uma **regra determinística** (`viavel_ml`), não um problema de ML; já prioridade urbana combina 6 pilares sem rótulo pronto. | Arquitetura em **3 experimentos MLflow**: `K-Means k=5` (perfis urbanos) + **validação externa sem *leakage*** contra acidentes reais + `RandomForestClassifier` com **SHAP** gerando `score_prioridade` (`0–100`) e `principais_motivos`. |
| **Dados previstos sem base aberta** | Strava Heatmap ("Temos"), largura das vias ("A confirmar"), custo de obra, iluminação pública, PcD. | O mapa visual do Strava é público, mas os dados brutos (*Strava Metro*) são restritos a prefeituras; largura, iluminação, custo por trecho e PcD por setor não estão abertos. | Retirados com 100% de transparência (zero dados sintéticos/inventados) e documentados como limitações no Model Card e próximos passos (v3). |
| **Extensão de ciclovias existentes** | Dossiê citava **`95,33 km`** (número institucional da prefeitura somando diferentes tipologias). | A base vetorial georreferenciada do OpenStreetMap (`396` trechos) soma **`63,5 km`** mapeados. | Usamos **`63,5 km` mapeados na camada vetorial OSM** nas métricas do sistema, registrando a diferença para o número institucional (`95,33 km`) por defasagem de cadastro colaborativo. |

---

## 2. Arquitetura da Solução e Estrutura do Repositório

```mermaid
flowchart TD
    A["Fontes Públicas Oficiais (EPTC, IBGE Censo 2022, OSM, CNES, INEP, CRAS, SMAMUS)"] --> B["src/pipeline/build_grid.py (EPSG:31982)"]
    B --> C["Malha Base: 3.166 hexágonos terrestres (R = 250 m | 0 km² de água)"]
    C --> D["src/pipeline/aggregate_pillars.py (6 pilares + imputação IDW de declividade)"]
    D --> E["Dataset Gold v2: dataset_zonas_poa.gpkg / .csv (3.166 zonas x 44 cols | 2.249 viavel_ml)"]
    E --> F["EDA Gold v2: 01_eda_gold.ipynb (Spearman 27 -> 18 features + PCA)"]
    E --> G["Exp. 2 MLflow: eval_assertividade.py (Validação externa sem leakage por bairro)"]
    F --> H["Exp. 1 MLflow: clustering.py (KDE/DBSCAN + K-Means k=5 nas 18 features)"]
    H --> I["data/4_gold/zonas_clusterizadas.csv (2.249 zonas + 5 perfis urbanos)"]
    I --> J["Exp. 3 MLflow: train_mlflow.py (Tuning RF 12 configs + SHAP global + Model Registry)"]
    J --> K["src/ml/predict.py (Score 0-100 + SHAP local + reinserção das 917 zonas inviáveis)"]
    K --> L["mapa_prioridade_poa.geojson (EPSG:4326 | 3.166 zonas | 50 propriedades)"]
    L --> M["Aplicação Web (web/): Mapa Interativo, Gráficos e Regiões (Leaflet)"]
```

### Mapa do Repositório (`eld_dataset`)
Organizado por **responsabilidade técnica** (monorepo, nunca por nome de integrante):
- **`src/pipeline/`** *(Dupla 1)*: `build_grid.py`, `aggregate_pillars.py`, `preview_map.py`.
- **`src/ml/`** *(Dupla 2)*: `clustering.py`, `eval_assertividade.py`, `train_mlflow.py`, `predict.py`.
- **`web/`** *(Dupla 3)*: `index.html`, `graficos.html`, `regioes.html`, `modelos.html`, `data-config.js`, `public/data/`.
- **`data/4_gold/`** *(Versionada no Git — `data/1_raw`, `2_processing` e `3_done` ficam no `.gitignore` por passarem de `640 MB`)*: `dataset_zonas_poa.gpkg/.csv`, `tabela_mestra_zonas_poa.geojson`, `zonas_clusterizadas.csv`, `mapa_prioridade_poa.geojson`.
- **`notebooks/`**: `eda/` (limpeza por pilar) e `ml_experiments/` (`01_eda_gold.ipynb` + `02_rf_clusters_e_priorizacao.ipynb`).
- **`reports/clusterizacao/`**: CSVs de todas as tentativas (`baseline` até `v2_final_k5`) + `relatorio_clusterizacao.html`.
- **`docs/` + `MODEL_CARD.md`**: `arquitetura_e_fluxo.md`, `schema_dataset.md`, `estrategia_ml_mlflow.md`, `guia_ml_testes.md`, `archive_eda/` e o `MODEL_CARD.md` na raiz.
- **`tests/` + `.github/workflows/ci.yml`**: **`32` testes automatizados** (`27` rodam direto após `git pull` / no CI + `5` em `test_grid.py` quando a malha intermediária local existe) + linter `ruff`.

---

## 3. Dados, Coleta, Limpeza e Análise Exploratória (EDA)

### Por que hexágonos de 250 m em vez de bairros?
Bairros e setores censitários têm tamanhos muito desiguais (um bairro enorme acumula mais ocorrências apenas por ser maior). A **grade hexagonal regular (`R = 250 m`, área cheia `0,16238 km²`)** elimina esse viés de área, oferece vizinhança equidistante em 6 direções e casa com a escala de deslocamento ciclável local (`500 m` de largura):
- **`3.166` hexágonos terrestres** (`POA_0001` a `POA_3166`), cobrindo **`476,68 km²`**, **`94/94` bairros** e **`0,0 km²` sobre o Guaíba** (`92` lascas de borda `< 5%` descartadas).
- **CRS:** todos os cálculos métricos em **`EPSG:31982`** (SIRGAS 2000 / UTM 22S); exportação Web em **`EPSG:4326`** (WGS84).

### Os 6 Pilares Integrados e Limpezas Críticas

| Pilar | Fontes Oficiais | Dados Consolidados & Limpezas Críticas |
| :--- | :--- | :--- |
| **1. Segurança Viária** | DataPOA / EPTC + OpenStreetMap (`88.347` trechos) | De `1.627` sinistros com ciclistas, `1.458` tinham GPS + `91` recuperados por esquina/endereço exato = **`1.549` pontos (`95,2%`, `1.500` feridos, `28` fatais, `1.640` pts de gravidade)**. `78` sem esquina exata excluídos para evitar viés de centroide. Velocidade faltante em `70,2%` imputada pelo **Art. 61 do CTB** (`80/60/40/30 km/h`). **`28.424` cruzamentos únicos** (grau `>= 3`). `score_fluxo_motorizado` (`1–4`) via hierarquia viária (radares EPTC são pontuais). |
| **2. Acesso e Inclusão Social** | IBGE Censo 2022 (`2.744` setores), CNES (`183` SUS), INEP (`809` escolas limpas / `808` alocadas), Assistência (`35` CRAS/CREAS/Centro POP) | **Bug evitado no IBGE:** `4` setores tinham 2 polígonos cada (duplicariam `+1.067` hab.) — corrigido com `dissolve(by="CD_SETOR", aggfunc="first")`. Excluídos `14` setores sem demanda ativa (`6` massa d'água, `7` institucionais/prisionais `CD_TIPO=6`, `1` vazio `CD_TIPO=2`). Sigilo `"X"` → `NaN` (nunca `0`). Interpolação areal conservou **`1.329.874` hab (`99,99%`)**. **`pct_idosos` separado** de `indice_vulnerabilidade_social` (em POA idosos correlacionam com renda alta). No CNES, `17` unidades não abertas ao público geral (prisionais/militares/fora do limite) foram excluídas. |
| **3. Integração Modal** | EPTC | **`5.845` paradas alocadas**, sendo **`219` terminais** (`TB`/`TC`/`TN`). |
| **4. Relevo e Meio Ambiente** | Declividade por rua (`4.835` vias) + SMAMUS (`1.674` áreas verdes) | Áreas verdes dissolvidas (`unary_union`) para evitar dupla contagem (`0–100%`). **Correção Gold v2 (IDW):** `368` zonas viáveis tinham `declividade_media_pct` nula por vias sem nome no OSM. Em vez de preencher com `0` (achatando morros), aplicamos **IDW espacial (`k=6`, `1.000 m`, `EPSG:31982`)** em `328` zonas + mediana do bairro em `40` → **`declividade_media_pct_imputada` com `0` nulos em `viavel_ml`**, mantendo o filtro rígido `inviavel_relevo` (`> 8%`, `41` zonas) só nas medições reais. |
| **5. Polos Geradores e Comércio** | POIs classificados + Comércio por bairro | **`1.858` polos geradores** (`808` escolas + `183` saúde SUS + `35` assistência + `832` lazer/comércio sem duplicar saúde/educação) + densidade comercial em **`94/94` bairros**. |
| **6. Conectividade Cicloviária** | OpenStreetMap / ObservaMOB | **`63,5 km` de ciclovias existentes** recortadas por hexágono + distância euclidiana contínua até a ciclovia mais próxima (`distancia_ciclovia_km`). |

### Filtro Oficial de Viabilidade (`viavel_ml`)
- **`2.249` zonas (`71,0%`)** → `viavel_ml == True` (entram no treino e na clusterização).
- **`876` zonas (`27,7%`)** → `extensao_viaria_metros == 0` (`"Sem Malha Viária"`, inclui `376/377` hexágonos do Arquipélago sem ligação ciclável na ponte da BR-290).
- **`41` zonas (`1,3%`)** → `declividade_media_pct > 8%` (`"Inviável - Relevo"`).
- **Regra de ouro:** as `917` zonas inviáveis ficam **fora do treino**, mas **voltam no GeoJSON final** com `score_prioridade = 0.0` e `cluster_id = -1`, mantendo o mapa completo sem buracos.

### Principais Achados da EDA Gold v2 (`01_eda_gold.ipynb`)
1. **Assimetria forte:** `13` das `18` variáveis têm `|skew| > 1,0` (cauda longa) → aplicamos `log1p()` antes de padronizar (`StandardScaler`).
2. **Corte de Colinearidade por Spearman (`27 → 18` `SELECTED_FEATURES`, max `|ρ| = 0,82`):** eliminamos dupla/tripla contagem de acidentes (mantendo `indice_gravidade_total`), de vulnerabilidade (mantendo `indice_vulnerabilidade_social`), de população (mantendo `densidade_hab_km2`), de terminais (subconjunto de paradas) e de distância a escolas (mantendo `n_esc_pub_2km`).
3. **PCA:** **`8` componentes explicam `82,8%` da variância** (`PC1 = 39,0%` Centralidade/Intensidade Urbana; `PC2 = 12,6%` Infraestrutura Viária & Relevo; `PC3 = 7,8%` Vulnerabilidade Social vs. Áreas Verdes/Idosos).

---

## 4. Modelos, Experimentos no MLflow e Aprendizados (v1 → v2)

Sem um rótulo pronto da prefeitura ("esta zona vale nota 88"), construímos **3 experimentos complementares no MLflow** (`sqlite:///mlflow.db`) com zero *data leakage* nem circularidade:

### Experimento 1 — `01_clusterizacao_pilares` (`src/ml/clustering.py`)
- Comparou `K-Means` (`k=3..6`), `GMM` (`k=3..6`) e `HDBSCAN` nas `18` features (`log1p` + `StandardScaler` + `clip(-3, 3)`).
- **`HDBSCAN` descartado:** maior `Silhouette` (`0,1918`), mas marcou **`67,2%` da cidade como ruído (`-1`)** — inutilizável para ranquear 100% das zonas viáveis.
- **`GMM` descartado:** perdeu do `K-Means` em todas as métricas (`Silhouette 0,080–0,130` vs. `0,150–0,188`).
- **Vencedor — `K-Means k=5` (`Silhouette = 0,1504`, `Davies-Bouldin = 1,8890`, `Calinski-Harabasz = 489,55`, `0%` ruído):** preferido ao `k=4` (`Silhouette = 0,1718`) após auditoria geográfica por bairros — com `k=4`, dois grupos eram gastos no Extremo Sul rural e a periferia crítica ficava misturada com áreas moderadas; com **`k=5`**, os perfis urbanos se separaram nitidamente:

| `cluster_id` | Perfil Urbano (`perfil_zona`) | Zonas | % Rural | Pop. média/hex | Gravidade média | Vuln. média | Dist. ciclovia | Bairros típicos |
| :-: | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :--- |
| **`1`** | **Crítica: Alta Vulnerabilidade + Déficit** *(Prioritário)* | `419` | `0%` | `1.116` | `0,76` | `0,39` | `1,30 km` | Lomba do Pinheiro, Restinga, Mário Quintana, Santa Rosa de Lima |
| **`2`** | **Alto Risco Viário** *(Prioritário)* | `603` | `0%` | `1.127` | `2,06` | `0,11` | `0,52 km` | Partenon, Sarandi, Petrópolis, Cristal |
| `0` | Moderada | `621` | `0%` | `195` | `0,04` | `0,36` | `1,60 km` | Lomba do Pinheiro (bordas), Agronomia, Vila Nova |
| `3` | Baixa / Baixa Demanda | `234` | `25,2%` | `62` | `0,17` | `0,39` | `5,25 km` | Lami, Extrema, Lageado |
| `4` | Baixa / Atendida | `372` | `34,4%` | `37` | `0,03` | `0,42` | `6,27 km` | Lageado, Boa Vista do Sul, Lami |

### Experimento 2 — `02_assertividade_externa_risco` (`src/ml/eval_assertividade.py`)
- **"Prova cega de realidade" (sem *data leakage*):** remove **100% das colunas de acidentes de `X`** e testa em **bairros inteiros inéditos** (`StratifiedGroupKFold(5)` por `bairro_referencia`) se a estrutura urbana dos 6 pilares prevê onde ocorrem sinistros graves (`indice_gravidade_total >= 2`, taxa base `13,9%`).
- **Resultados medidos na Gold v2:**

| Modelo | Tarefa | Métrica Principal | Outros Destaques |
| :--- | :--- | :--- | :--- |
| **`RandomForestClassifier`** *(Vencedor)* | Classificação | **`ROC-AUC = 0,8948 ± 0,0151`** | **`PR-AUC = 0,5807`** (`4,2×` acaso), **`Recall@Top20% = 66,5%`** (~2/3 dos pontos críticos reais!), `F1 = 0,5530` |
| `GradientBoostingClassifier` | Classificação | `ROC-AUC = 0,8867 ± 0,0170` | `PR-AUC = 0,5652`, `Recall@Top20% = 65,8%` |
| `LogisticRegression` | Classificação | `ROC-AUC = 0,8854 ± 0,0164` | `PR-AUC = 0,5403`, `Recall@Top20% = 64,2%` |
| `RandomForestRegressor` | Regressão (`log1p(gravidade)`) | `R² = 0,4467` | `Spearman = 0,5956`, `RMSE = 0,4318` *(descartado em favor da classificação)* |

- **Insight de negócio:** alertas em zonas sem acidente registrado ainda apontam **zonas de risco latente** (alta velocidade, fluxo e cruzamentos sem ciclovia). Todos os 6 pilares apareceram no Top 12 de importância.

### Experimento 3 — `03_rf_explicativo_clusters` (`src/ml/train_mlflow.py`)
- `RandomForestClassifier` (`300` árvores, grid de `12` hiperparâmetros em `StratifiedKFold(5)`) prevendo `y = cluster_id` nas `18` `SELECTED_FEATURES`, gerando probabilidades calibradas (`predict_proba`) e explicabilidade global/local via **SHAP (`TreeExplainer`)**.
- **Evolução v1 → v2 (vencedor `rf_d14_leaf3_cw-none`):**

| Versão | Clusters / Features | `f1_macro` | `balanced_accuracy` | `roc_auc_ovr` | `overfit_gap` | Alertas Auditoria Rural |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **v1** | `k=4` (22 features no cluster) | `0,9171` | `0,9132` | `0,9902` | `0,0651` | `1` aviso (Cluster rural como `"Moderada"`) |
| **v2 (Final)** | **`k=5` (18 features ortogonais)** | **`0,9238`** | **`0,9203`** | **`0,9937`** | **`0,0681`** | **`0` alertas!** |

> Mesmo subindo a dificuldade de `4` para `5` classes, **todas as métricas de validação melhoraram na v2**, provando que cortar colinearidade e ponderar demanda tornou os perfis urbanos muito mais consistentes.

### Score Contínuo (`0–100`) e Explicabilidade SHAP Local (`src/ml/predict.py`)
- **Fórmula transparente de `score_prioridade`:**
  - **`55%`** probabilidade prevista pelo RF de pertencer aos clusters prioritários `[1, 2]` (`prob_cluster_critico_rf`)
  - **`25%`** risco viário real normalizado (`log1p(indice_gravidade_total)`)
  - **`20%`** déficit cicloviário ponderado pela densidade populacional (distância saturada em `2,0 km`, impedindo áreas rurais vazias de furarem a fila).
- **Distribuição final nas `3.166` zonas:** `343` **Crítica** (Top 15% viáveis), `560` **Alta**, `677` **Média**, `669` **Baixa**, `876` **Sem Malha Viária** (`0.0`), `41` **Inviável - Relevo** (`0.0`).
- **Top 5 do ranking v2 (100% urbano, equilibrando periferia e centro):** `POA_0471` (Santa Rosa de Lima, `100.0`), `POA_0688` (Cristo Redentor, `95.3`), `POA_0494` (Santa Rosa de Lima, `94.8`), `POA_1911` (Ipanema, `94.5`), `POA_0895` (Independência, `93.1`).
- **SHAP Local (`principais_motivos`):** para cada hexágono, identifica os **3 maiores impulsionadores positivos** e traduz em português claro no tooltip do site.

### 4 Aprendizados Concretos da Iteração v1 → v2 *(destaque para os mentores!)*
1. **Nulos de declividade (`368` zonas):** substituímos risco de achatar morros por **IDW espacial (`k=6`, `1.000 m`)** + mediana de bairro.
2. **Colinearidade entre features:** Spearman cortou `27 → 18` variáveis ortogonais, melhorando a nitidez dos clusters e subindo o `F1-macro`.
3. **Bug rural no `nomear_perfis()`:** ponderar déficit cicloviário pela demanda real rebaixou o Extremo Sul vazio (`37–62` hab/hex) e colocou Restinga/Lomba do Pinheiro/Mário Quintana (`1.116` hab/hex) na prioridade crítica — blindado por teste automatizado.
4. **Corte fixo vs. quantil no score:** trocar corte fixo `>= 75` (`41%` da cidade como "Crítica") por quantil Top 15% (`343` zonas) tornou o plano acionável para um orçamento municipal real.

---

## 5. Qualidade, Testes Automatizados e Protótipo Web

- **CI/CD no GitHub Actions (`.github/workflows/ci.yml`):** roda `ruff` e **`32` testes automatizados** (`27` rodam direto após `git pull` / no CI + `5` em `test_grid.py` quando a malha intermediária existe), cobrindo bloqueio de *data leakage*, guarda anti-rural, contrato GeoJSON RFC 8259 e alinhamento dos `5` clusters v2 no site.
- **Aplicação Web (`web/`, `python -m http.server 8000 --directory web`):**
  - **Mapa (`index.html`):** ruas coloridas ↔ hexágonos, Satélite ↔ Rua, ciclovias existentes OSM, filtros por bairro/prioridade/cluster/sem ciclovia/rural, Top 20 e painel lateral com **score e os 3 motivos do SHAP**.
  - **Gráficos (`graficos.html`):** indicadores reais por bairro + gráfico customizável.
  - **Regiões (`regioes.html`):** os **5 perfis oficiais v2** conectados ao `mapa_prioridade_poa.geojson` e `region_clusters.json`.

### Roteiro sugerido para o Vídeo Demo (`45–60s` dentro dos 7 minutos)
1. Abrir `http://localhost:8000` (pular rápido a splash screen).
2. Mostrar o mapa geral, alternar **Ruas ↔ Hexágonos** e ligar **Ciclovias existentes**.
3. Filtrar **Prioridade = `Crítica`** + **"Somente zonas sem ciclovia"** → mostrar KPIs e Top 20 atualizando.
4. Clicar em 1 periferia crítica (**Santa Rosa de Lima `POA_0471`**) e 1 eixo central (**Independência `POA_0895`**) para mostrar o **score `0–100` e os 3 motivos do SHAP**.
5. Passar brevemente nas abas **Regiões (`k=5`)** e **Gráficos**.

---

## 6. Model Card Completo — Challenge 01 | RIA *(Pronto para `MODEL_CARD.md`)*

### 1. Para que o modelo foi desenvolvido
Apoiar o planejamento urbano sustentável e a priorização técnica de **novas ciclovias alimentadoras em Porto Alegre (RS)**. Integrando os 3 eixos da sustentabilidade — **ambiental** (substituição de viagens curtas de carro via integração com transporte público e respeito ao relevo/áreas verdes), **social** (inclusão de periferias vulneráveis, acesso a escolas/saúde e segurança viária) e **econômico** (eficiência do gasto público, foco em áreas de alta demanda/comércio e redução de custos de sinistros) — o sistema classifica as zonas terrestres da cidade em perfis urbanos homogêneos, atribui um **score contínuo de prioridade (`0` a `100`)** e gera **justificativas explicáveis por hexágono (SHAP)**.

### 2. Quais dados foram utilizados
Bases públicas oficiais georreferenciadas integradas em grade hexagonal terrestre regular de **`3.166` zonas (`R = 250 m`, `EPSG:31982`)**, das quais **`2.249` zonas viáveis (`viavel_ml == True`)** entram na modelagem:
- **Segurança Viária:** sinistros com ciclistas DataPOA/EPTC (`1.549` ocorrências georreferenciadas), malha viária (`88.347` trechos), cruzamentos (`28.424`) e velocidades OSM complementadas pelo Art. 61 do CTB.
- **Acesso e Inclusão Social:** IBGE Censo 2022 (`2.730` setores limpos após dissolve e exclusão de massa d'água/institucionais, `1.329.874` habitantes, renda mediana, FCUs e 60+), CNES (`183` unidades SUS), INEP (`808` escolas georreferenciadas) e Assistência Social (`35` CRAS/CREAS/Centro POP).
- **Transporte Público:** EPTC (`5.845` paradas e `219` terminais).
- **Relevo e Meio Ambiente:** declividade por logradouro (`4.835` ruas + IDW espacial em `328` zonas e mediana de bairro em `40`) e áreas verdes SMAMUS (`1.674` polígonos).
- **Polos Geradores e Conectividade:** `1.858` polos geradores, densidade comercial em `94/94` bairros e `63,5 km` de ciclovias existentes (OSM/ObservaMOB).

### 3. Como foi treinado e avaliado
Pipeline em **3 experimentos rastreados no MLflow** (`sqlite:///mlflow.db`) sobre `18` variáveis ortogonais (`|Spearman ρ| <= 0,82`), com pré-processamento dentro do `Pipeline` (`log1p` nas `13` colunas assimétricas + `SimpleImputer` + `StandardScaler`, evitando vazamento entre folds):
1. **Clusterização (`01_clusterizacao_pilares`):** `K-Means` (`k=3..6`), `GMM` (`k=3..6`) e `HDBSCAN`, selecionando `K-Means (k=5)` combinando métricas internas e auditoria demográfica por bairros.
2. **Validação Externa sem *Data Leakage* (`02_assertividade_externa_risco`):** comparação de `RandomForestClassifier`, `GradientBoostingClassifier`, `LogisticRegression` e `RandomForestRegressor` prevendo sinistros reais (`indice_gravidade_total >= 2`) **sem nenhuma coluna de acidentes em `X`**, avaliada via **`StratifiedGroupKFold(5)` agrupado por `bairro_referencia`**.
3. **Modelo Supervisionado Explicativo (`03_rf_explicativo_clusters`):** `RandomForestClassifier` (`300` árvores, `12` configurações em `StratifiedKFold(5)`) sobre `y = cluster_id` + explicabilidade global e local com **`shap.TreeExplainer`**.

### 4. Qual é o seu desempenho
- **Validação Externa de Risco (Exp. 2 — bairros inéditos, sem acidentes em `X`):**
  - Vencedor `RandomForestClassifier`: **`ROC-AUC = 0,8948 ± 0,0151`**, **`PR-AUC = 0,5807`** (`4,2×` acima da taxa base `0,139`), **`Recall@Top20% = 66,5%`** (`0,6645`), `F1 = 0,5530`.
- **Clusterização v2 (Exp. 1 — `K-Means k=5`, `18` features):**
  - `Silhouette = 0,1504`, `Davies-Bouldin = 1,8890`, `Calinski-Harabasz = 489,55`, **`0%` ruído** e **`0` alertas** na auditoria rural.
- **Modelo Explicativo v2 (Exp. 3 — `rf_d14_leaf3_cw-none`, `k=5`):**
  - **`F1-macro = 0,9238`**, **`Balanced Accuracy = 0,9203`**, **`ROC-AUC OvR = 0,9937`**, `Log-loss = 0,2746`, **`overfit_gap = 0,0681`** (`< 0,10`, sem sobreajuste).

### 5. Quais são suas limitações, vieses e riscos
- **Não recomenda rua exata nem rotas contínuas em grafos:** realiza **triagem espacial em hexágonos de `250 m`**, pois não há base aberta com a largura das pistas nem escopo de tempo para otimização em grafos no Challenge.
- **Subnotificação de sinistros (viés histórico):** registros EPTC captam apenas sinistros notificados; regiões onde ninguém pedala hoje por insegurança têm `0` registros ("demanda reprimida"). Mitigação parcial: integração dos outros 5 pilares e identificação de risco latente no Exp. 2.
- **Ausência de demanda ciclista direta (Pilar 7):** Strava Metro é restrito a governos/prefeituras; não há Pesquisa Origem-Destino nem 156 georreferenciados abertos.
- **Ausência de custo de obra, pavimentação, iluminação pública e PcD por setor:** indisponíveis em bases abertas utilizáveis (documentados como evolução v3).
- **Recorte do Arquipélago:** `376/377` hexágonos das ilhas sem malha ciclável conectada pela ausência de travessia cicloviária na ponte da BR-290 (`6.414` moradores).
- **Proxies, cobertura cadastral e estaticidade:** velocidade em `70,2%` dos trechos OSM imputada via CTB; fluxo aproximado por hierarquia viária; camada OSM soma `63,5 km` (vs. `95,33 km` institucionais); `33` escolas públicas sem GPS e `78` sinistros sem esquina exata ficaram fora da camada espacial; dados estáticos (sem série temporal).
- **Risco de uso indevido:** o score indica prioridade relativa de triagem territorial, nunca substitui projeto executivo de engenharia viária.

### 6. Quais cuidados foram considerados em relação à ética, privacidade e LGPD
- **Zero dados pessoais identificáveis (LGPD):** 100% bases públicas oficiais e agregadas/anonimizadas (sem nomes, CPFs, placas ou trajetos individuais).
- **Respeito ao sigilo estatístico oficial:** células `"X"` do IBGE foram mantidas como `NaN` e nunca inferidas individualmente.
- **Equidade territorial e transparência:** inclusão explícita de vulnerabilidade social (`renda` + `FCU`) para não privilegiar só o Centro; separação de `pct_idosos` (evitando viés socioeconômico típico de POA); explicabilidade local por hexágono (SHAP) e guarda automatizada anti-rural.

### 7. Em quais situações o modelo pode ou não ser utilizado
- **✅ Pode ser utilizado para:** triagem e priorização estratégica de bairros/corredores candidatos a ciclovias alimentadoras em Porto Alegre; apoio a audiências públicas e transparência de critérios; detecção de zonas de risco latente e vazios de acesso a escolas, UBS e transporte público.
- **❌ NÃO deve ser utilizado para:** aprovação direta de obras sem vistoria em campo, estudo de largura de pista, orçamento e consulta comunitária; decisões individuais sobre pessoas, seguros ou precificação imobiliária; extrapolação direta para outras cidades sem reprocessar bases e recalibrar perfis locais; decisões em tempo real ou avaliação de trechos isolados menores que `250 m`.

---

## 7. Checklist Final dos Entregáveis dos Mentores *(Prazo: Quinta 17/12 de manhã)*

- [ ] **Apresentação Final (Slides)** no Drive `2_First Challenge > Grupos > Grupo 5 > "Apresentação Final"` (Wesley finalizando com foco no Tripé da Sustentabilidade).
- [ ] **Vídeo demonstrando o modelo em funcionamento (`45–60s`)** embutido nos slides.
- [ ] **Documentação CBL + Dossiê atualizados** encaminhados junto no Drive (textos prontos no artefato `atualizacao_cbl_e_dossie.md`).
- [ ] **Compartilhar GitHub com os 4 mentores:** `@eduardo-riboli`, `@elsner2002`, `@skiereszdiego`, `@scale-richard`.
- [ ] **Publicar `MODEL_CARD.md` + diagrama Mermaid + atualização de métricas no `README.md`** via PR na `main`.
- [x] `README.md`, Notebook de EDA, Documentação dos dados, Pipeline de ML, MLflow e Protótipo Web funcional já presentes na `main`.

---

## 8. Banco de Perguntas da Banca *(7 Minutos de Discussão)*

| Pergunta Provável dos Mentores | Quem Responde Melhor | Resposta Direta e Segura |
| :--- | :---: | :--- |
| **"Como o projeto resolve Sustentabilidade além de reduzir acidentes?"** | Qualquer dupla | Segurança viária é só 1 dos 6 pilares — ela destrava a mudança de modal. O projeto fecha o **tripé completo**: **Ambiental** (ciclovias alimentadoras ligando `5.845` paradas/terminais para tirar carros de trajetos curtos, ~`50,6 t CO₂/ano` por corredor, respeitando relevo e áreas verdes), **Social** (vulnerabilidade IBGE/FCU, escolas, SUS e transparência SHAP levando infraestrutura às periferias) e **Econômico** (eficiência do gasto público — Top 20% captura `66,5%` dos pontos críticos, guarda anti-rural evita desperdício e integra comércio local). |
| **"No Dossiê vocês falaram em ruas exatas, largura de vias e Strava. Por que priorizaram hexágonos?"** | Pessoa 3 ou 4 | Porque não há base aberta de largura das pistas (sem isso, recomendar rua exata é irresponsável), o *Strava Metro* é restrito a prefeituras e grafos exigiriam escopo fora das 6 semanas. Pivotamos para **triagem em hexágonos de `250 m`** com 6 pilares da LC nº 951/2022, deixando o traçado viário para campo e grafos para uma v3. |
| **"Treinar Random Forest sobre o K-Means não é circular / *data leakage*?"** | Dupla 2 (ML) | **Não**, porque a prova real de assertividade é o **Exp. 2** (`eval_assertividade.py`), que prevê acidentes reais **sem colunas de acidentes em `X`** e em bairros inéditos (`ROC-AUC = 0,895`). O **Exp. 3** (RF sobre K-Means) gera probabilidade contínua (`predict_proba`) e explicabilidade local via **SHAP**. |
| **"Por que escolheram `k=5` se `k=4` e `HDBSCAN` tinham `Silhouette` maior?"** | Dupla 2 (ML) | `HDBSCAN` jogou fora **`67,2%` da cidade como ruído**. Entre `k=4` (`0,172`) e `k=5` (`0,150`), a diferença foi mínima (`0,02`), mas `k=4` gastava 2 grupos no Extremo Sul rural e misturava periferia crítica com moderada. `k=5` isolou o rural e separou nitidamente `Crítica` (`1.116` hab/hex) de `Moderada` (`195` hab/hex). |
| **"Como trataram os nulos de declividade sem distorcer morros?"** | Dupla 1 (Dados) | Nos `368` hexágonos com vias sem nome no OSM, não imputamos `0`. Aplicamos **IDW espacial (`k=6`, `1.000 m`)** em `328` zonas + mediana do bairro em `40`, mantendo o filtro `inviavel_relevo > 8%` apenas sobre medições reais. |
| **"Quais cuidados de LGPD e viés vocês tiveram?"** | Dupla 1 ou 2 | 100% dados públicos agregados/anonimizados, respeito ao sigilo `"X"` do IBGE, inclusão de vulnerabilidade social (evitando privilegiar só o Centro), separação de `pct_idosos`, explicabilidade SHAP e guarda anti-rural em testes automatizados. |
| **"O que fariam numa v3 (melhorias futuras)?"** | Qualquer dupla | (1) Integrar contagem real de ciclistas / Pesquisa OD / Strava Metro; (2) série temporal de sinistros; (3) largura de vias, pavimentação e iluminação pública; (4) otimização de **corredores contínuos em grafos** conectando os hexágonos críticos. |
