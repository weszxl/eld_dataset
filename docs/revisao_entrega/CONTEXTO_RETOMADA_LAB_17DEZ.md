# Contexto de Retomada para o Laboratório — Quinta-feira, 17/12/2026 (Manhã)

> [!WARNING]
> **ATENÇÃO — BRANCH DE REVISÃO (NÃO MERGEADA NA `main`):**
> Tudo o que está na branch **`docs/entregaveis-finais`** foi subido como **RASCUNHO PARA REVISÃO** na manhã de quinta-feira (17/12) no notebook do laboratório.
> **ANTES de abrir/mergear o PR na `main`:** revisar todos os arquivos abaixo, comparar `docs/revisao_entrega/guia_mestre_revisado.md` com o Guia Mestre original que está no notebook do laboratório, decidir o que fica na versão oficial e **remover a pasta temporária `docs/revisao_entrega/`** (mantendo no repositório apenas os documentos finais aprovados!).

---

## 1. Prompt Pronto para Colar no Antigravity do Notebook do Laboratório Amanhã

```text
Oi! Eu sou a Mariana (Pessoa 4 — Dupla 2 de ML & MLflow) do Grupo 5 no projeto `eld_dataset` (Priorização de Ciclovias Alimentadoras em Porto Alegre — RIA Challenge 01). Estou retomando no notebook do laboratório hoje (quinta-feira 17/12 de manhã), onde vence o prazo de entrega da apresentação e do repositório para os mentores (até o final da manhã).

Regras importantes de como trabalho com você:
1. Estou aprendendo Ciência de Dados/ML/Git na prática e vou apresentar na sexta-feira junto com a Gabrielli (Pessoa 3). Sempre me explique cada conceito, métrica, gráfico e decisão em linguagem simples e didática.
2. NUNCA edite/apague arquivos nem rode comandos que alterem o Git (checkout, commit, push, merge, delete) sem antes me explicar em português claro o que vai fazer e pedir minha autorização explícita.

Primeiro, faça uma checagem somente leitura:
1. Leia `docs/revisao_entrega/CONTEXTO_RETOMADA_LAB_17DEZ.md` na íntegra (na branch `docs/entregaveis-finais`). Se eu ainda estiver na `main`, me peça autorização para rodar `git fetch origin` e `git checkout docs/entregaveis-finais`.
2. Localize o Guia Mestre original que geramos ontem aqui neste notebook do laboratório e faça um comparativo objetivo (o que foi adicionado, o que mudou, se algo importante do original ficou de fora) entre ele e `docs/revisao_entrega/guia_mestre_revisado.md`.

Nossa agenda de hoje de manhã (17/12) em ordem:
1. Auditar e validar os rascunhos da branch `docs/entregaveis-finais`:
   - Comparar o Guia Mestre revisado com o original do laboratório (foco no novo eixo do **Tripé da Sustentabilidade: Ambiental, Social e Econômico**, porque queremos que o projeto e os slides não pareçam "só sobre acidentes");
   - Revisar `MODEL_CARD.md`, `README.md` (diagrama Mermaid + Sustentabilidade + métricas v2) e ajustes em `docs/` e `web/README.md`;
   - Revisar os dois documentos completos do CBL e Dossiê em `docs/revisao_entrega/` (`Dossie_da_Proposta_Grupo5_Atualizado.html` e `Documentacao_CBL_Grupo5_Atualizada.html`), ajustar o que precisar (ex.: remover selos verdes `Atualizado v2` se eu preferir) e exportar em PDF / Google Docs para entregar no Drive.
2. Limpar a pasta temporária `docs/revisao_entrega/` da branch (salvando o Guia Mestre oficial em `docs/` apenas se eu aprovar), rodar `ruff` + `unittest`, atualizar o commit/push e abrir o PR final na `main`.
3. Quando o Wesley subir os slides atualizados (alinhados à Sustentabilidade), auditar a apresentação contra os números oficiais v2 e gerar o **roteiro cronometrado de 7 minutos** (Pessoa 3 + Pessoa 4) + gravar o vídeo demo (`45–60s`) rodando `web/`.
4. (Mais tarde, para treinar para sexta) Completar os **Passos 3, 4 e 5** no MLflow UI.

Comece verificando o estado do Git aqui no laboratório (somente leitura) e me diga o primeiro passo!
```

---

## 2. Fotografia Exata do Git e do Trabalho Feito em Casa *(16/12 à noite)*

### Estado das Branches no GitHub
- **`main` (`645eae3f`):** 100% **INTACTA** (nada foi mergeado ainda).
- **`origin/docs/entregaveis-finais` (branch de revisão criada em 16/12):** contém os rascunhos abaixo para revisão no laboratório amanhã de manhã.

### O que foi verificado e concluído em casa (16/12)
1. **Ambiente Python em casa (Windows):** instalado Python `3.12.10` via `py` (lado a lado com o `3.14.6`), criada `.venv`, instalado `requirements.txt` (`mlflow 2.22.5`, `shap 0.54.1`, `geopandas 1.2.1`, `ruff`).
2. **Qualidade confirmada:** `ruff check src/pipeline/ src/ml/ tests/` (`All checks passed!`) e `unittest` (`27/27` testes verdes em `1,2s`; `skipped=1` apenas `test_grid.py` que tem 5 testes da malha local → total real da suíte = **`32` testes**).
3. **Métricas oficiais da v2 reconfirmadas no `mlflow.db` local (com Gold v2 IDW):**
   - **Experimento 1 (`01_clusterizacao_pilares`):** `K-Means k=5` (`18` features, `Silhouette = 0,1504`, `Davies-Bouldin = 1,8890`, `Calinski-Harabasz = 489,55`, `0,0%` ruído). `HDBSCAN` descartado (`67,2%` ruído). `GMM` inferior em todas as métricas.
   - **Experimento 2 (`02_assertividade_externa_risco` — validação cega por bairro inédito, sem acidentes em `X`):**
     - **Vencedor `RandomForestClassifier`:** **`ROC-AUC = 0,8948 ± 0,0151`**, **`PR-AUC = 0,5807`** *(corrigindo `0,5819` da v1 que ainda estava no README!)*, **`Recall@Top20% = 66,5%`** (`0,6645` — ~2/3 dos pontos críticos reais!), `F1 = 0,5530`.
     - `GradientBoostingClassifier`: `ROC-AUC = 0,8867 ± 0,0170`, `PR-AUC = 0,5652`, `Recall@Top20% = 65,8%`.
     - `LogisticRegression`: `ROC-AUC = 0,8854 ± 0,0164`, `PR-AUC = 0,5403`, `Recall@Top20% = 64,2%`.
     - `RandomForestRegressor`: `R² = 0,4467`, `Spearman = 0,5956`, `RMSE = 0,4318`.
   - **Experimento 3 (`03_rf_explicativo_clusters` — `k=5`, `18` features):**
     - **Vencedor `rf_d14_leaf3_cw-none`:** **`F1-macro = 0,9238`**, **`Balanced Accuracy = 0,9203`**, **`ROC-AUC OvR = 0,9937`**, **`Log-loss = 0,2747`**, **`overfit_gap = 0,0682`** (`< 0,10`), **`0` alertas** na auditoria rural.

### Direcionamento Estratégico Definido pela Mariana (MUITO IMPORTANTE!)
- O protótipo inicial de slides (que o Wesley está refazendo/ajustando) estava focando **demais em acidentes**, fazendo o projeto parecer apenas sobre segurança viária.
- **Correção de narrativa obrigatória para documentação, slides e fala:** o tema central do Challenge é **Sustentabilidade** nos seus **3 eixos (Ambiental, Social e Econômico)** — segurança viária é apenas **1 dos 6 pilares** (o pilar que destrava as pessoas a trocarem o carro pela bicicleta com segurança):
  - **Ambiental:** ciclovias alimentadoras ("última milha") conectadas às `5.845` paradas e `219` terminais de ônibus reduzindo carros e CO₂ (~`50,6 t CO₂/ano` por corredor = `350–400` árvores adultas), respeitando morros (`> 8%` + IDW) e integrando `1.674` áreas verdes.
  - **Social:** equidade territorial com vulnerabilidade social (IBGE 2022 + FCUs), `808` escolas, `183` unidades SUS, `35` CRAS/CREAS e segurança viária levando infraestrutura às periferias densas (Cluster `1: Crítica`, `419` zonas, `1.116` hab/hex) com transparência total via **SHAP**.
  - **Econômico:** eficiência do orçamento público finito — Top 20% captura `66,5%` dos pontos críticos sem *leakage*, guarda anti-rural evita desperdício em áreas vazias, filtro de morros evita obras inviáveis, e o modelo integra densidade comercial (`94/94` bairros) e `1.858` polos geradores.

---

## 3. Inventário dos Arquivos na Branch `docs/entregaveis-finais` *(PARA REVISÃO)*

### A) Arquivos candidatos ao PR final na `main` (revisar antes do merge)
1. **`MODEL_CARD.md`** *(novo na raiz)* — Estruturado exatamente nos **7 tópicos** exigidos pelos mentores, já integrando o Tripé da Sustentabilidade e as métricas v2 conferidas.
2. **`README.md`** *(editado)* — Adicionado bloco do Tripé da Sustentabilidade, **diagrama de arquitetura visual em Mermaid**, link para `MODEL_CARD.md`, métricas v2 conferidas (`PR-AUC = 0,5807`, `Recall@Top20% = 66,5%`, `overfit_gap = 0,0682`) e contagem real de `32` testes (`27` no CI + `5` em `test_grid.py`).
3. **`docs/arquitetura_e_fluxo.md`** *(editado)* — Contagem de `32` testes + `MODEL_CARD.md` na estrutura.
4. **`docs/estrategia_ml_mlflow.md`** *(editado)* — Métricas Exp. 2 v2 (`PR-AUC = 0,5807`, `Recall@Top20% = 66,5%`) + `32` testes.
5. **`docs/guia_ml_testes.md`** *(editado)* — Comentário atualizado para `32` testes (`27` após `git pull` + `5` de malha).
6. **`web/README.md`** *(editado)* — Removida frase desatualizada (*"enquanto o arquivo final do modelo de ML ainda não está disponível"*) e linha duplicada sobre `ciclovias_existentes_osm.geojson`.

### B) Pasta temporária `docs/revisao_entrega/` *(USAR NA REVISÃO E LIMPAR ANTES DO MERGE NA `main`!)*
1. **`docs/revisao_entrega/guia_mestre_revisado.md`** — Nova versão do Guia Mestre já com o Tripé da Sustentabilidade e números conferidos. **Tarefa no lab:** comparar com o Guia Mestre original salvo no notebook do laboratório para auditar se nada importante ficou de fora (e depois decidir se salva a versão final aprovada em `docs/guia_mestre_projeto.md`).
2. **`docs/revisao_entrega/Dossie_da_Proposta_Grupo5_Atualizado.html`** — Versão integral atualizada do Dossiê da Proposta (4 páginas), pronta para abrir no navegador e imprimir em PDF (`Ctrl+P`) ou importar no Google Docs.
3. **`docs/revisao_entrega/Documentacao_CBL_Grupo5_Atualizada.html`** — Versão integral atualizada da Documentação CBL com **todas as perguntas que estavam em branco preenchidas** (PDCI/PMU, tipos de ML, variável-alvo real v2, requisitos mínimos, colunas de score e o relato final *Investigate → Act* no rodapé!). *Obs.: tem selos verdes `Atualizado v2` / `Preenchido v2` para facilitar revisão — remover antes de exportar o PDF final se preferir!*
4. **`docs/revisao_entrega/atualizacao_cbl_e_dossie.md`** — Versão em Markdown (copiar e colar) dos ajustes do CBL e Dossiê, caso prefiram editar direto no Google Docs original do grupo.
5. **`docs/revisao_entrega/CONTEXTO_RETOMADA_LAB_17DEZ.md`** — Este arquivo de passagem de bastão.

---

## 4. Enunciado Oficial dos Mentores *(Referência Exata para Auditoria Amanhã)*

- **Prazo de entrega da apresentação + materiais:** **Quinta-feira (17/12), até o final da manhã**, em `2_First Challenge > Grupos > Grupo 5 > "Apresentação Final"`.
- **Dinâmica (Sexta-feira):** **7 min** de apresentação + **7 min** de feedback/discussão com os mentores.
- **4 blocos obrigatórios da apresentação:**
  1. *Problema e solução* (qual problema, como chegaram à definição, resolveu/mitigou?)
  2. *Dados e preparação* (coleta, limpeza/preparação e principais resultados da EDA)
  3. *Modelos e experimentação* (modelos testados, estratégias de treino, limitações e melhorias futuras)
  4. *Demonstração* (vídeo demonstrando o modelo em funcionamento e resultados obtidos)
- **8 entregáveis obrigatórios no GitHub** (compartilhar com **`@eduardo-riboli`**, **`@elsner2002`**, **`@skiereszdiego`**, **`@scale-richard`**):
  1. `README.md` ✅ *(atualizado na branch)*
  2. Notebook de EDA ✅ (`notebooks/ml_experiments/01_eda_gold.ipynb` + `notebooks/eda/`)
  3. Documentação dos dados ✅ (`docs/schema_dataset.md` + `docs/archive_eda/`)
  4. Pipeline de Machine Learning ✅ (`src/ml/*` + `02_rf_clusters_e_priorizacao.ipynb`)
  5. Registro de experimentos (MLflow) ✅ (`src/ml/*` + `docs/guia_ml_testes.md` + `reports/clusterizacao/relatorio_clusterizacao.html`)
  6. Model Card ⚠️ *(pronto para revisão em `MODEL_CARD.md` na branch `docs/entregaveis-finais`!)*
  7. Diagrama de arquitetura ⚠️ *(adicionado em Mermaid no `README.md` na branch `docs/entregaveis-finais`!)*
  8. Protótipo ou solução funcional ✅ (`web/`)
- **Documentação CBL atualizada:** enviar junto no Drive (`Dossie_da_Proposta_Grupo5_Atualizado` + `Documentacao_CBL_Grupo5_Atualizada`).
- **7 tópicos obrigatórios do Model Card:**
  1. Para que o modelo foi desenvolvido
  2. Quais dados foram utilizados
  3. Como foi treinado e avaliado
  4. Qual é o seu desempenho
  5. Quais são suas limitações, vieses e riscos
  6. Quais cuidados foram considerados em relação à ética, privacidade e LGPD
  7. Em quais situações o modelo pode ou não ser utilizado

---

## 5. Checklist de Execução Amanhã no Laboratório *(17/12)*

### Manhã *(antes do prazo final de entrega!)*
1. [ ] No notebook do lab: `git fetch origin` → `git checkout docs/entregaveis-finais`.
2. [ ] Comparar `docs/revisao_entrega/guia_mestre_revisado.md` com o Guia Mestre original do lab e fechar a versão definitiva do guia para o grupo.
3. [ ] Revisar `MODEL_CARD.md`, `README.md` e os ajustes em `docs/` + `web/README.md`.
4. [ ] Revisar e gerar os PDFs/Google Docs finais do **Dossiê** e da **Documentação CBL** (a partir dos `.html` ou `.md` em `docs/revisao_entrega/`).
5. [ ] Remover a pasta temporária `docs/revisao_entrega/` da branch (movendo o Guia Mestre aprovado para `docs/` se decidirem versioná-lo), rodar `ruff` + `unittest`, fazer `commit`/`push` e **mergear o PR na `main`**.
6. [ ] Conferir se os 4 mentores (`@eduardo-riboli`, `@elsner2002`, `@skiereszdiego`, `@scale-richard`) têm acesso ao repositório no GitHub.
7. [ ] Gravar o vídeo de demonstração (`45–60s`) em `http://localhost:8000` (`python -m http.server 8000 --directory web`) e embutir nos slides do Wesley.
8. [ ] Auditar os slides finais do Wesley (checando Tripé da Sustentabilidade + números oficiais v2 + zero menções antigas a Strava/largura/grafos/22 features/`k=4`).
9. [ ] Subir Slides + Vídeo + Documentação CBL/Dossiê atualizados em `2_First Challenge > Grupos > Grupo 5 > "Apresentação Final"`.

### Tarde *(preparação para a fala de sexta-feira!)*
10. [ ] Gerar o **roteiro cronometrado exato de 7 minutos** (fala da Gabrielli + fala da Mariana) alinhado slide a slide à apresentação final do Wesley.
11. [ ] Abrir `mlflow ui --backend-store-uri sqlite:///mlflow.db` e concluir a exploração prática dos **Passos 3, 4 e 5** (comparar as 12 configs do Exp. 3 no Scatter Plot `overfit_gap` × `f1_macro`, inspecionar `confusion_matrix_oof.png`, `feature_importance_rf.png`, `shap_summary_prioritarios.png`, `cluster_metadata.json` e a aba `Models` com `poa_ciclovias_risco_rf` e `poa_ciclovias_clusters_rf`).
