# Textos Prontos para Atualizar a Documentação CBL e o Dossiê da Proposta

> [!TIP]
> **Como usar este documento:** aqui estão os textos exatos para atualizar os dois documentos do Google Docs que vocês anexaram (**Documentação CBL** e **Dossiê da Proposta**), preenchendo o que ficou em branco e registrando com transparência a evolução da proposta inicial até a entrega final (**v2**). É só revisar, copiar e colar nas tabelas correspondentes antes de subir na pasta `"Apresentação Final"` amanhã de manhã!

---

## PARTE A — Atualizações para a Documentação CBL

### 1. Tabela "Desafio (Challenge)" *(Pág. 1 — substituindo o trecho destacado em rosa)*
> **Desafio (Challenge) — Versão Atualizada:**
> Identificar e priorizar, com base em dados públicos reais e em 6 pilares urbanos fundamentados na Lei Complementar nº 951/2022 (segurança viária, acesso e inclusão social, integração com transporte público, relevo e áreas verdes, polos geradores/comércio e conectividade cicloviária), as zonas mais adequadas para a implantação de ciclovias alimentadoras em Porto Alegre, promovendo a mobilidade urbana sustentável nos eixos ambiental, social e econômico e reduzindo emissões de CO₂.

### 2. Perguntas-Guia em branco ou desatualizadas *(Págs. 3 e 4)*

Copie e cole cada resposta diretamente na coluna **"Resposta"** da tabela de perguntas-guia:

| Pergunta Guia (já existe no CBL) | Texto Pronto para Colar na Coluna "Resposta" |
| :--- | :--- |
| **O que foi planejado de ciclovias em POA é só uma previsão ou está confirmado que vai existir?** *(estava em branco!)* | Porto Alegre possui previsão legal de expansão da rede cicloviária pelo Plano Diretor Cicloviário Integrado (PDCI — LC nº 626/2009) e pelo Plano de Mobilidade Urbana (PMU — LC nº 951/2022), mas a execução ocorre de forma gradual e depende de disponibilidade orçamentária, revisão técnica e projetos executivos. Justamente porque a expansão não acontece de uma vez só, uma ferramenta de priorização baseada em dados é essencial para definir por onde começar com maior impacto sustentável. |
| **Qual a nossa variável alvo?** *(estava `"A coluna 'é viável?' sendo booleano"`)* | Na evolução do projeto, descobrimos que a viabilidade física (`viavel_ml`: possuir malha viária e declividade `<= 8%`) é uma **regra determinística**, não um problema de aprendizado. Por isso, estruturamos a modelagem em **3 camadas sem *data leakage***: (1) **Clusterização não supervisionada (`K-Means k=5`)** para descobrir os perfis urbanos das `2.249` zonas viáveis; (2) **Validação externa supervisionada**, usando como alvo real a ocorrência de sinistros graves (`indice_gravidade_total >= 2`, removendo 100% das colunas de acidentes da entrada); e (3) **`RandomForestClassifier` explicativo (`y = cluster_id`) + SHAP**, que gera a probabilidade de prioridade (`prob_cluster_critico_rf`) e o ranking final contínuo `score_prioridade` (`0` a `100`). |
| **Quais são os requisitos mínimos?** *(estava em rascunho citando largura da via)* | **Unidade espacial uniforme:** hexágonos terrestres de `250 m` (`3.166` zonas, `0 km²` de água, `EPSG:31982`). **Filtros rígidos de viabilidade (`viavel_ml`):** possuir malha viária (`extensao_viaria_metros > 0`) e relevo ciclável (`declividade_media_pct <= 8%`), resultando em `2.249` zonas viáveis. **Variáveis de entrada:** `18` features ortogonais (`|Spearman ρ| <= 0,82`) cobrindo os 6 pilares da LC nº 951/2022, com imputação espacial IDW para declividade ausente e guarda anti-rural para evitar priorizar áreas desabitadas. *(Largura das vias e continuidade em grafos foram reclassificadas para evolução futura v3 por ausência de base aberta e escopo de prazo.)* |
| **Quais são as colunas de score?** *(estava só 4 polos)* | O ranking final (`score_prioridade`, de `0` a `100`) combina `18` variáveis ortogonais dos 6 pilares via: **`55%`** probabilidade prevista pelo Random Forest de pertencer aos clusters prioritários (`1: Crítica — Alta Vulnerabilidade + Déficit` e `2: Alto Risco Viário`), **`25%`** risco viário real normalizado (`log1p(indice_gravidade_total)`) e **`20%`** déficit cicloviário ponderado pela densidade populacional (distância até ciclovia saturada em `2 km`). Cada zona recebe ainda os **3 principais fatores determinantes (`principais_motivos`)** via SHAP. |
| **Quais tipos de ML iremos utilizar?** *(estava em branco!)* | Utilizamos uma arquitetura híbrida rastreada no **MLflow** em 3 experimentos: **(1) Não supervisionado:** `KDE/DBSCAN` (focos históricos de sinistros) e comparação entre `K-Means` (`k=3..6`), `GMM` e `HDBSCAN` — vencedor **`K-Means (k=5)`** (`0%` ruído, `0` alertas rurais); **(2) Validação externa supervisionada sem vazamento** (`StratifiedGroupKFold` por bairro inédito): `RandomForestClassifier` (vencedor: `ROC-AUC = 0,8948`, `PR-AUC = 0,5807`, `Recall@Top20% = 66,5%`) comparado a `GradientBoosting`, `LogisticRegression` e `RandomForestRegressor` (`R² = 0,4467`); **(3) Supervisionado explicativo:** `RandomForestClassifier` (`F1-macro = 0,9238`, `overfit_gap = 0,0681`) com **`SHAP TreeExplainer`** para explicabilidade global e local. |

### 3. Seção Final do CBL *(Pág. 4 — substituindo o lembrete `"Relatar soluções!!!..."`)*

> **Relato de Soluções Avaliadas e Solução Escolhida (Fase Investigate → Act):**
>
> Ao longo do desenvolvimento, avaliamos diferentes abordagens antes de consolidar a arquitetura final:
> 1. **Análise por bairro/rua isolada + otimização em grafos (descartada para v1):** descartada após validarmos as bases públicas — planejar por bairro gera forte viés de área, não existe base aberta municipal com a largura das pistas para recomendar ruas exatas com segurança, e modelagem de rotas contínuas em grafos excederia o prazo de 6 semanas do Challenge.
> 2. **Classificação binária simples (`"é viável?"`) ou regressão direta de gravidade (descartadas):** viabilidade física é regra determinística, e a regressão (`RandomForestRegressor`) obteve `R² = 0,4467` devido ao alto número de zonas com zero registros.
> 3. **Clusterização por densidade (`HDBSCAN`) e `GMM` (descartadas no MLflow):** o `HDBSCAN` classificou `67,2%` das zonas viáveis como ruído (`-1`), inviabilizando o ranqueamento completo da cidade, e o `GMM` teve desempenho inferior ao `K-Means` em todas as métricas internas.
> 4. **Solução escolhida e implementada no Act (v2):** grade hexagonal uniforme de `250 m` (`3.166` zonas terrestres; `2.249` viáveis) integrando `6` pilares da LC nº 951/2022 (`18` features sem colinearidade + IDW espacial de declividade), combinando **`K-Means (k=5)`** + **validação externa sem *data leakage*** (`RandomForestClassifier`, `ROC-AUC = 0,8948`) + **`RandomForestClassifier` explicativo com SHAP** (`F1-macro = 0,9238`) exportado para uma **plataforma web interativa** (Mapa, Gráficos e Regiões) coberta por `32` testes automatizados e `Model Card`.

---

## PARTE B — Atualizações para o Dossiê da Proposta

### 1. Nota de Evolução do Escopo *(adicionar no topo ou ao final do Dossiê)*
> **Evolução do Escopo (Proposta Inicial → Entrega Final v2):**
> Durante o desenvolvimento do MVP em 6 semanas, validamos todas as fontes públicas reais e realizamos três ajustes técnicos documentados no `MODEL_CARD.md`:
> 1. **Granularidade espacial:** pivotamos de *recomendação de segmentos de rua* para **triagem estratégica em malha hexagonal uniforme (`R = 250 m`, `3.166` zonas)**, pela inexistência de base aberta com a largura das vias e pelo escopo de prazo para otimização em grafos.
> 2. **Fontes de dados reais:** removemos **Strava Heatmap** (dados brutos do *Strava Metro* são restritos a governos), **largura das vias** e **custo de obra** (sem base aberta), e incorporamos integralmente **IBGE Censo 2022**, **EPTC (sinistros, paradas e terminais)**, **CNES (saúde SUS)**, **INEP (escolas)**, **CRAS/CREAS**, **SMAMUS (áreas verdes)**, **declividade por logradouro (com IDW espacial)** e **OpenStreetMap (`63,5 km` de ciclovias mapeadas na camada vetorial, frente aos `95,33 km` institucionais divulgados)**.
> 3. **Alinhamento ao Tripé da Sustentabilidade:** a solução final equilibra os eixos **Ambiental** (integração de última milha com `5.845` paradas/terminais para reduzir carros/CO₂, respeito ao relevo e áreas verdes), **Social** (vulnerabilidade social, acesso a escolas/saúde, segurança viária e transparência via SHAP) e **Econômico** (eficiência do gasto público — Top 20% captura `66,5%` dos pontos críticos reais, guarda anti-rural evita desperdício e integra comércio local em `94/94` bairros).

### 2. Ajustes rápidos nos campos do Dossiê (se forem editar a tabela direto)
- **Seção 3 (Objetivo) e Seção 4 (Aplicação):** trocar *"vias urbanas / trechos prioritários avaliando largura"* por **"zonas hexagonais uniformes (`250 m`) integrando os 6 pilares da LC nº 951/2022"**; na última frase da pág. 2, ajustar *"bastando apenas alimentar o sistema"* para **"reprocessando a malha e recalibrando os perfis locais de cada município"**.
- **Seção 5 (KPIs):** atualizar *"Ainda não existe um ranking atual"* para **"Ranking contínuo `0–100` entregue e validado (`ROC-AUC = 0,8948`, `Recall@Top20% = 66,5%`, `F1-macro = 0,9238`, `343` zonas `Crítica`)"**; e trocar *"softwares como o QGIS"* por **"pipeline geoespacial automatizado em Python/GeoPandas (`EPSG:31982`)"**.
- **Seção 6 (Dados necessários):**
  - Atualizar **Largura das vias** → *"Indisponível em base aberta (reclassificado para v3)"*.
  - Atualizar **Heatmap Strava** → *"Restrito a governos — Strava Metro (reclassificado para v3)"*.
  - Acrescentar as bases oficiais efetivamente integradas: **Sinistros EPTC (`1.549`)**, **Paradas/Terminais EPTC (`5.845` / `219`)**, **Saúde SUS CNES (`183`)**, **Escolas INEP (`808`)**, **Assistência Social (`35`)**, **Áreas Verdes SMAMUS (`1.674`)** e **Comércio por bairro (`94/94`)**.
- **Seção 9 (Riscos e mitigações):** acrescentar que todas as mitigações já foram implementadas no código (vulnerabilidade social + guarda anti-rural contra viés, filtro `> 8%` + IDW para relevo inviável, e explicabilidade SHAP + MLflow + Model Card contra questionamento do ranking).
- **Seção 10 (Referências):** corrigir *"PeopleFroBikes"* → *"PeopleForBikes"* (ou remover se não usada no dataset final), retirar *Strava* como fonte de dados aplicada e incluir **LC nº 951/2022 (PMU POA)**, **CNES/DataSUS**, **INEP**, **SMAMUS/DataPOA** e **OpenStreetMap**.
