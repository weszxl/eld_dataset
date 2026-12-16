"""Experimento 1 (MLflow) — Clusterização das zonas viáveis de Porto Alegre (v2).

Descoberta de perfis urbanos sobre as 2.249 zonas `viavel_ml` usando as 18
features ortogonais (`SELECTED_FEATURES`) fechadas na EDA Gold v2, alinhadas
com `src/ml/train_mlflow.py`.

Principais melhorias implementadas na v2 (vs. v1):
  1. Seleção de features: redução de 22 para as 18 `SELECTED_FEATURES` oficiais
     (|Spearman rho| <= 0,82), removendo duplicatas de acidentes e vulnerabilidade
     e incluindo `dist_hosp_urg_m` e `declividade_media_pct_imputada`.
  2. Declividade oficial Gold v2: usa `declividade_media_pct_imputada` (0 nulos
     em `viavel_ml` via imputação espacial IDW) diretamente nas features e no
     resumo de perfis, sem sobrescrever `declividade_media_pct`.
  3. Tratamento físico de nulos em `score_fluxo_motorizado`: preenche os 66 NaN
     com `0.0` (zonas sem via motorizada mapeada), em vez da mediana da cidade.
  4. Escalonamento consistente: mantém `log1p` nas 13 colunas assimétricas
     (|skew| > 1,0) + `StandardScaler` + clip em [-3, 3] (evitando o colapso do
     `RobustScaler` em colunas com muitos zeros onde IQR = 0).
  5. Correção de `nomear_perfis()`: pondera o déficit cicloviário pela demanda
     real (densidade, transporte público e polos geradores) e exige demanda
     urbana para rótulos prioritários/moderados, evitando que áreas rurais pouco
     povoadas (Extremo Sul) recebam rótulo "Moderada" ou "Crítica".

Entrada : data/4_gold/dataset_zonas_poa.csv
Saídas  : reports/clusterizacao/<tentativa>_*.csv   (sempre; guarda cada tentativa)
          data/4_gold/zonas_clusterizadas.csv       (só com --oficial)
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.cluster import DBSCAN, HDBSCAN, KMeans
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    calinski_harabasz_score,
    davies_bouldin_score,
    silhouette_score,
)
from sklearn.mixture import GaussianMixture
from sklearn.neighbors import KernelDensity
from sklearn.preprocessing import RobustScaler, StandardScaler

ROOT = Path(__file__).resolve().parents[2]
ENTRADA = ROOT / "data" / "4_gold" / "dataset_zonas_poa.csv"
SAIDA = ROOT / "data" / "4_gold" / "zonas_clusterizadas.csv"
REPORTS = ROOT / "reports" / "clusterizacao"
SEED = 42
EXPERIMENTO = "01_clusterizacao_pilares"

# --------------------------------------------------------------------------
# 1) Quais colunas entram na clusterização (18 SELECTED_FEATURES da EDA Gold v2)
# --------------------------------------------------------------------------
# Lista ortogonal idêntica à usada em `src/ml/train_mlflow.py` (max |rho| = 0,82):
#   - Removidas da v1 por colinearidade/redundância:
#       * qtd_acidentes_ciclistas (redundante com indice_gravidade_total)
#       * renda_mediana_resp e pct_area_fcu (triplicavam indice_vulnerabilidade_social)
#       * qtd_terminais_tp (subconjunto de qtd_paradas_terminais_tp)
#       * dist_esc_pub_m (redundante com n_esc_pub_2km)
#   - Adicionada/atualizada na v2:
#       * dist_hosp_urg_m (distância a hospital/UPA)
#       * declividade_media_pct_imputada (Gold v2 via IDW, 0 nulos em viavel_ml)
#
# As 13 colunas em FEATURES_LOG possuem assimetria |skew| > 1,0 e recebem log1p
# ANTES de padronizar para evitar que poucos hexágonos extremos esmaguem o resto.
FEATURES_LOG = [
    # Pilar 1 — segurança viária
    "indice_gravidade_total",
    "velocidade_media_vias_kmh",
    "densidade_cruzamentos_km2",
    # Pilar 2 — acesso e inclusão social
    "densidade_hab_km2",
    "dist_ubs_m",
    "dist_hosp_urg_m",
    "dist_assist_m",
    # Pilar 3 — transporte público
    "qtd_paradas_terminais_tp",
    # Pilar 4 — meio ambiente
    "pct_area_verde",
    # Pilar 5/6 — polos geradores, comércio e conectividade cicloviária
    "qtd_polos_geradores",
    "comercios_por_km2_bairro",
    "km_ciclovias_existentes",
    "distancia_ciclovia_km",
]
FEATURES_SEM_LOG = [
    # Pilar 1 — segurança viária (escala ordinal; nulos = 0.0 sem via motorizada)
    "score_fluxo_motorizado",
    # Pilar 2 — acesso e inclusão social
    "indice_vulnerabilidade_social",
    "pct_idosos",
    "n_esc_pub_2km",
    # Pilar 4 — relevo (Gold v2 imputada via IDW espacial)
    "declividade_media_pct_imputada",
]
SELECTED_FEATURES = FEATURES_LOG + FEATURES_SEM_LOG
FEATURES = SELECTED_FEATURES

# Colunas opcionais para experimentos exploratórios via CLI (--com / --sem)
EXTRAS_LOG = [
    "qtd_acidentes_ciclistas",
    "renda_mediana_resp",
    "pct_area_fcu",
    "qtd_terminais_tp",
    "dist_esc_pub_m",
    "populacao_total",
    "qtd_escolas",
    "qtd_saude_sus",
    "qtd_assistencia",
    "qtd_lazer_comercio",
    "qtd_cruzamentos",
    "extensao_viaria_metros",
    "qtd_feridos_ciclistas",
]
EXTRAS_SEM_LOG = [
    "declividade_media_pct",
]


def montar_features(sem: list[str], com: list[str]) -> list[str]:
    """Parte das 18 SELECTED_FEATURES, tira o que está em `sem` e põe o que está em `com`."""
    validas = FEATURES + EXTRAS_LOG + EXTRAS_SEM_LOG
    for nome in sem + com:
        if nome not in validas:
            raise SystemExit(
                f"Coluna desconhecida: {nome!r}.\nOpções: {', '.join(validas)}"
            )
    feats = [f for f in FEATURES if f not in sem]
    feats += [f for f in com if f not in feats]
    if len(feats) < 3:
        raise SystemExit("Sobraram menos de 3 colunas; assim não dá para agrupar.")
    return feats


def carregar(caminho: Path = ENTRADA) -> pd.DataFrame:
    """Lê o Gold v2 e devolve só as 2.249 zonas viáveis para ML (`viavel_ml == True`)."""
    df = pd.read_csv(caminho)
    df = df[df["viavel_ml"].astype(bool)].reset_index(drop=True)
    if "declividade_media_pct_imputada" not in df.columns:
        raise SystemExit(
            "Coluna 'declividade_media_pct_imputada' ausente. "
            "Verifique se data/4_gold/dataset_zonas_poa.csv está na versão Gold v2."
        )
    return df


# --------------------------------------------------------------------------
# 2) Hotspots de acidentes (KDE + DBSCAN)
# --------------------------------------------------------------------------
def _para_metros(lat: pd.Series, lon: pd.Series) -> np.ndarray:
    """Converte lat/lon em metros (aproximação plana, ok para uma cidade só)."""
    lat0 = np.deg2rad(lat.mean())
    x = (lon - lon.mean()) * 111_320 * np.cos(lat0)
    y = (lat - lat.mean()) * 110_574
    return np.column_stack([x, y])


def gerar_hotspots(
    df: pd.DataFrame,
    eps_m: float = 600,
    min_acidentes: int = 8,
    banda_kde_m: float = 500,
) -> pd.DataFrame:
    """Cria `is_hotspot_acidentes` e `kde_acidentes`.

    Como não temos os 1.549 pontos soltos (só a contagem por hexágono), usamos o
    centroide de cada hexágono com PESO = nº de acidentes. Se um dia o grupo
    tiver o arquivo de pontos (limpo_03), basta trocar `xy` e `peso`.

    - KDE: suaviza os acidentes no mapa e dá uma "nota de calor" contínua.
    - DBSCAN: acha manchas onde há >= `min_acidentes` acidentes (somando os
      pesos) a até `eps_m` metros uns dos outros. Quem cai numa mancha = hotspot.
    """
    xy = _para_metros(df["centroide_lat"], df["centroide_lon"])
    peso = df["qtd_acidentes_ciclistas"].to_numpy(dtype=float)
    tem = peso > 0

    kde = KernelDensity(bandwidth=banda_kde_m, kernel="gaussian")
    kde.fit(xy[tem], sample_weight=peso[tem])
    # score_samples devolve log-densidade; exp() volta para densidade.
    # Multiplicamos pelo total de acidentes para a nota ficar "em acidentes/km²".
    dens = np.exp(kde.score_samples(xy)) * peso.sum() * 1e6

    db = DBSCAN(eps=eps_m, min_samples=min_acidentes)
    rotulos = np.full(len(df), -1)
    rotulos[tem] = db.fit(xy[tem], sample_weight=peso[tem]).labels_

    out = df[["id_zona"]].copy()
    out["kde_acidentes"] = dens.round(3)
    out["is_hotspot_acidentes"] = rotulos >= 0
    return out


# --------------------------------------------------------------------------
# 3) Preparação das features (v2)
# --------------------------------------------------------------------------
def preparar_features(
    df: pd.DataFrame, scaler: str = "standard", features: list[str] | None = None
) -> np.ndarray:
    """score_fluxo NaN -> 0.0 -> log1p -> mediana -> padroniza -> corta outliers.

    Regras oficiais da v2 (alinhadas com `src/ml/train_mlflow.py`):
    - `score_fluxo_motorizado`: os 66 nulos em `viavel_ml` ocorrem em zonas sem
      via motorizada mapeada (apenas trilhas/caminhos), portanto são preenchidos
      com `0.0` (e não com a mediana da cidade).
    - `log1p`: aplicado nas 13 colunas assimétricas (|skew| > 1,0) para reduzir
      o peso de poucos hexágonos extremos.
    - `SimpleImputer(strategy="median")`: trata os poucos nulos restantes
      (`indice_vulnerabilidade_social` e `pct_idosos`).
    - `StandardScaler` (padrão): evita o colapso do `RobustScaler`, que divide
      pelo IQR (Q3 - Q1). Em colunas com muitos zeros (> 75% de zeros, como
      `km_ciclovias_existentes` e `indice_gravidade_total`), o IQR é 0 e o
      `RobustScaler` não reduz a escala da coluna, fazendo-a dominar o K-Means.
    """
    features = features or FEATURES
    X = df[features].copy()
    if "score_fluxo_motorizado" in X.columns:
        X["score_fluxo_motorizado"] = X["score_fluxo_motorizado"].fillna(0.0)
    for col in features:
        if col in FEATURES_LOG or col in EXTRAS_LOG:
            X[col] = np.log1p(X[col].clip(lower=0))
    X = SimpleImputer(strategy="median").fit_transform(X)
    esc = RobustScaler() if scaler == "robust" else StandardScaler()
    Z = esc.fit_transform(X)
    # Corta valores além de ±3 desvios: evita que 1-2 zonas extremas puxem centroides
    return np.clip(Z, -3, 3)


# --------------------------------------------------------------------------
# 4) Comparar algoritmos
# --------------------------------------------------------------------------
def _ajustar(algoritmo: str, X: np.ndarray, k: int | None) -> np.ndarray:
    if algoritmo == "kmeans":
        return KMeans(n_clusters=k, n_init=10, random_state=SEED).fit_predict(X)
    if algoritmo == "gmm":
        return GaussianMixture(n_components=k, random_state=SEED).fit_predict(X)
    if algoritmo == "hdbscan":
        return HDBSCAN(min_cluster_size=40, min_samples=10, copy=True).fit_predict(X)
    raise ValueError(f"algoritmo desconhecido: {algoritmo}")


def _metricas(X: np.ndarray, rotulos: np.ndarray) -> dict:
    """silhouette/DB/CH ignorando ruído (-1). Devolve NaN se < 2 clusters."""
    ok = rotulos >= 0
    n_cl = len(set(rotulos[ok]))
    base = {"n_clusters": n_cl, "pct_ruido": round(float((~ok).mean()) * 100, 1)}
    if n_cl < 2:
        return base | {
            "silhouette": np.nan,
            "davies_bouldin": np.nan,
            "calinski_harabasz": np.nan,
        }
    return base | {
        "silhouette": silhouette_score(X[ok], rotulos[ok]),
        "davies_bouldin": davies_bouldin_score(X[ok], rotulos[ok]),
        "calinski_harabasz": calinski_harabasz_score(X[ok], rotulos[ok]),
    }


def comparar(
    df: pd.DataFrame,
    features: list[str],
    scalers: list[str],
    ks: list[int],
    incluir_hdbscan: bool = False,
    ctx: dict | None = None,
) -> pd.DataFrame:
    """Roda todas as combinações (scaler x algoritmo x k) e devolve a tabela.

    Se `ctx` vier preenchido (modo --mlflow), cada combinação vira um run.
    """
    testes = []
    for scaler in scalers:
        for algo in ("kmeans", "gmm"):
            for k in ks:
                testes.append((scaler, algo, k))
        if incluir_hdbscan:
            testes.append((scaler, "hdbscan", None))

    linhas = []
    for scaler, algo, k in testes:
        X = preparar_features(df, scaler, features)
        rot = _ajustar(algo, X, k)
        linha = {"scaler": scaler, "algoritmo": algo, "k": k, **_metricas(X, rot)}
        linhas.append(linha)
        if ctx is not None:
            _logar_mlflow(linha, ctx)
    res = pd.DataFrame(linhas)
    return res.sort_values("silhouette", ascending=False).reset_index(drop=True)


def _iniciar_mlflow():
    """Configura o MLflow (banco local) e devolve o módulo."""
    import logging

    import mlflow
    from mlflow.exceptions import MlflowException

    logger = logging.getLogger(__name__)
    mlflow.set_tracking_uri(f"sqlite:///{ROOT / 'mlflow.db'}")
    exp = mlflow.set_experiment(EXPERIMENTO)
    try:
        mlflow.MlflowClient().set_experiment_tag(
            exp.experiment_id,
            "mlflow.note.content",
            "Experimento 1 — Qualidade da clusterização (Silhouette, Davies-Bouldin e Calinski-Harabasz).",
        )
    except MlflowException as exc:
        logger.warning("Não foi possível gravar nota do experimento: %s", exc)
    return mlflow


def _logar_mlflow(linha: dict, ctx: dict) -> None:
    """Experimento 1 — Qualidade da Clusterização (1 run por teste)."""
    mlflow = _iniciar_mlflow()
    k = linha["k"]
    nome = f"{ctx['tentativa']}__{linha['algoritmo']}_k{k}_{linha['scaler']}"
    descricao = (
        f"Tentativa '{ctx['tentativa']}' | dados: {ctx['versao_dados']} | "
        f"{linha['algoritmo']}, k={k}, escalonador {linha['scaler']}"
    )
    with mlflow.start_run(run_name=nome, description=descricao):
        mlflow.set_tags(
            {"tentativa": ctx["tentativa"], "versao_dados": ctx["versao_dados"]}
        )
        mlflow.log_params(
            {
                "algoritmo": linha["algoritmo"],
                "k": k if k is not None else "auto",
                "escalonador": linha["scaler"],
                "n_features": ctx["n_features"],
                "features_removidas": ctx["sem"] or "nenhuma",
                "features_adicionadas": ctx["com"] or "nenhuma",
            }
        )
        chaves = (
            "silhouette",
            "davies_bouldin",
            "calinski_harabasz",
            "n_clusters",
            "pct_ruido",
        )
        mlflow.log_metrics(
            {c: float(linha[c]) for c in chaves if pd.notna(linha[c])}
        )


# --------------------------------------------------------------------------
# 5) Rótulos legíveis (perfil_zona)
# --------------------------------------------------------------------------
def _z(serie: pd.Series) -> pd.Series:
    return (serie - serie.mean()) / (serie.std() + 1e-9)


def nomear_perfis(
    df: pd.DataFrame, cluster_id: np.ndarray
) -> tuple[dict, pd.DataFrame]:
    """Olha o 'centro' de cada cluster e atribui rótulos coerentes com POA (v2).

    Resumo de cada cluster em 4 notas (z-score = quantos desvios acima/abaixo
    da média das 2.249 zonas viáveis):
      risco           = acidentes + gravidade + velocidade das vias
      vulnerabilidade = vulnerabilidade social + áreas FCU
      demanda         = densidade populacional + transporte público + polos geradores
      deficit (v2)    = falta de ciclovia (distância saturada em 3 km + ausência
                        de ciclovia local) PONDERADA pelo percentil da demanda.

    Correção v1 -> v2:
      Na v1, `_deficit` olhava apenas distância/extensão de ciclovia sem ponderar
      por `_demanda`. Isso fazia zonas rurais pouco povoadas (Extremo Sul, a 5-6 km
      de ciclovias) receberem rótulo "Moderada" ou até "Crítica" acima de bairros
      urbanos densos. Na v2, o déficit é ponderado pela demanda real e clusters de
      baixa demanda (`demanda < -0.3`) recebem rótulo de baixa prioridade.
    """
    d = df.copy()
    d["cluster_id"] = cluster_id
    d["_risco"] = (
        _z(np.log1p(d["qtd_acidentes_ciclistas"]))
        + _z(np.log1p(d["indice_gravidade_total"]))
        + _z(
            d["velocidade_media_vias_kmh"].fillna(
                d["velocidade_media_vias_kmh"].median()
            )
        )
    ) / 3
    d["_vulner"] = (
        _z(
            d["indice_vulnerabilidade_social"].fillna(
                d["indice_vulnerabilidade_social"].median()
            )
        )
        + _z(d["pct_area_fcu"])
    ) / 2
    d["_demanda"] = (
        _z(np.log1p(d["densidade_hab_km2"]))
        + _z(np.log1p(d["qtd_paradas_terminais_tp"]))
        + _z(np.log1p(d["qtd_polos_geradores"]))
    ) / 3
    # v2: falta de ciclovia (0 a 1, saturada em 3 km) x peso da demanda (0 a 1)
    falta_ciclo = (
        d["distancia_ciclovia_km"].clip(lower=0, upper=3.0) / 3.0
    ) * np.where(d["km_ciclovias_existentes"] == 0, 1.0, 0.35)
    peso_demanda = d["_demanda"].rank(pct=True)
    d["_deficit"] = _z(falta_ciclo * peso_demanda)

    resumo = (
        d.groupby("cluster_id")
        .agg(
            n_zonas=("id_zona", "size"),
            pct_rural=("is_rural", lambda s: round(100.0 * float(s.mean()), 1)),
            pop_media=("populacao_total", "mean"),
            risco=("_risco", "mean"),
            vulnerabilidade=("_vulner", "mean"),
            deficit=("_deficit", "mean"),
            demanda=("_demanda", "mean"),
            acidentes_medios=("qtd_acidentes_ciclistas", "mean"),
            declividade_media=("declividade_media_pct_imputada", "mean"),
            km_ciclovia_medio=("km_ciclovias_existentes", "mean"),
        )
        .round(2)
    )
    resumo["criticidade"] = (
        resumo["risco"]
        + resumo["vulnerabilidade"]
        + resumo["deficit"]
        + resumo["demanda"]
    )

    nomes: dict[int, str] = {}
    restantes = [c for c in resumo.index if c >= 0]

    # 1) Crítica: maior vulnerabilidade + déficit entre clusters urbanos (demanda > -0.3)
    vd = resumo["vulnerabilidade"] + resumo["deficit"]
    elegiveis_urbanos = [c for c in restantes if resumo.loc[c, "demanda"] > -0.3]
    if elegiveis_urbanos:
        cand = vd.loc[elegiveis_urbanos].idxmax()
        if vd.loc[cand] > 0.3:
            nomes[cand] = "Crítica: Alta Vulnerabilidade + Déficit"
            restantes.remove(cand)

    # 2) Alto Risco Viário: maior risco viário entre clusters urbanos restantes
    elegiveis_urbanos = [c for c in restantes if resumo.loc[c, "demanda"] > -0.3]
    if elegiveis_urbanos:
        cand = resumo.loc[elegiveis_urbanos, "risco"].idxmax()
        if resumo.loc[cand, "risco"] > 0.3:
            nomes[cand] = "Alto Risco Viário"
            restantes.remove(cand)

    # 3) Baixa / Atendida e Baixa / Baixa Demanda:
    #    Separa clusters de perfil rural/baixa ocupação (demanda < -0.3 E
    #    pct_rural >= 15% ou pop_media < 150, alinhado à auditoria de train_mlflow.py),
    #    garantindo que áreas rurais do Extremo Sul não recebam "Moderada" enquanto
    #    áreas 100% urbanas de transição (pop_media >= 150) fiquem como "Moderada".
    baixa_demanda = [
        c
        for c in restantes
        if resumo.loc[c, "demanda"] < -0.3
        and (resumo.loc[c, "pct_rural"] >= 15.0 or resumo.loc[c, "pop_media"] < 150.0)
    ]
    baixa_demanda.sort(key=lambda c: resumo.loc[c, "criticidade"])
    for i, c in enumerate(baixa_demanda, start=1):
        if i == 1:
            nomes[c] = "Baixa / Atendida"
        elif i == 2:
            nomes[c] = "Baixa / Baixa Demanda"
        else:
            nomes[c] = f"Baixa / Baixa Demanda ({i - 1})"
        restantes.remove(c)

    if not baixa_demanda and len(restantes) > 1:
        cand = resumo.loc[restantes, "criticidade"].idxmin()
        nomes[cand] = "Baixa / Atendida"
        restantes.remove(cand)

    # 4) O que sobrar (clusters urbanos intermediários) é Moderada
    restantes.sort(key=lambda c: resumo.loc[c, "criticidade"], reverse=True)
    for i, c in enumerate(restantes, start=1):
        nomes[c] = "Moderada" if i == 1 else f"Moderada ({i})"

    resumo["perfil_zona"] = resumo.index.map(lambda c: nomes.get(c, "Ruído"))
    return nomes, resumo


# --------------------------------------------------------------------------
# 6) Pipeline final
# --------------------------------------------------------------------------
def _lista(texto: str) -> list[str]:
    return [t.strip() for t in texto.split(",") if t.strip()]


def executar(args: argparse.Namespace) -> pd.DataFrame:
    tentativa = "".join(c if c.isalnum() or c in "-_" else "_" for c in args.tentativa)
    REPORTS.mkdir(parents=True, exist_ok=True)
    f_comp = REPORTS / f"{tentativa}_comparacao.csv"
    if f_comp.exists():
        raise SystemExit(
            f"A tentativa '{tentativa}' já existe em {f_comp}.\n"
            "Use outro nome em --tentativa para não perder a anterior."
        )

    sem, com = _lista(args.sem), _lista(args.com)
    features = montar_features(sem, com)
    scalers = _lista(args.scalers)
    ks = [int(k) for k in _lista(args.ks)]

    df = carregar()
    print(f"Tentativa: {tentativa} | zonas viáveis: {len(df)} | colunas: {len(features)}")
    if sem or com:
        print(f"  removidas: {sem or '-'} | adicionadas: {com or '-'}")

    hot = gerar_hotspots(df)
    print(f"Hotspots de acidentes: {int(hot['is_hotspot_acidentes'].sum())} zonas")

    ctx = None
    if args.mlflow:
        ctx = {
            "tentativa": tentativa,
            "versao_dados": args.versao_dados,
            "n_features": len(features),
            "sem": ",".join(sem),
            "com": ",".join(com),
        }

    print("\nComparando algoritmos...")
    tabela = comparar(df, features, scalers, ks, args.hdbscan, ctx)
    print(tabela.round(3).to_string(index=False))
    tabela.insert(0, "tentativa", tentativa)
    tabela.to_csv(f_comp, index=False)

    X = preparar_features(df, args.scaler, features)
    rotulos = _ajustar(args.algoritmo, X, args.k)
    nomes, resumo = nomear_perfis(df, rotulos)
    print(f"\nPerfis para: {args.algoritmo}, k={args.k}, scaler={args.scaler}")
    print(resumo.to_string())
    resumo.to_csv(REPORTS / f"{tentativa}_perfis.csv")

    final = hot.copy()
    final["cluster_id"] = rotulos
    final["perfil_zona"] = [nomes.get(c, "Ruído") for c in rotulos]
    final.to_csv(REPORTS / f"{tentativa}_zonas.csv", index=False)
    print(f"\nSalvo em {REPORTS} (prefixo '{tentativa}_')")

    if args.oficial:
        SAIDA.parent.mkdir(parents=True, exist_ok=True)
        final.to_csv(SAIDA, index=False)
        print(f"OFICIAL: {SAIDA} atualizado")
    else:
        print("(data/4_gold/zonas_clusterizadas.csv NÃO foi alterado; use --oficial)")
    return final


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Clusterização das zonas de POA")
    p.add_argument("--tentativa", default="baseline", help="nome desta tentativa")
    p.add_argument("--versao-dados", default="gold_v2_idw", help="etiqueta dos dados")
    p.add_argument("--sem", default="", help="colunas a remover (separadas por vírgula)")
    p.add_argument("--com", default="", help="colunas extras a adicionar")
    p.add_argument("--ks", default="3,4,5,6", help="valores de k a comparar")
    p.add_argument("--scalers", default="standard", help="standard,robust")
    p.add_argument("--hdbscan", action="store_true", help="inclui o HDBSCAN")
    p.add_argument("--k", type=int, default=5, help="k do resultado final (v2 oficial: 5)")
    p.add_argument("--scaler", choices=["robust", "standard"], default="standard")
    p.add_argument("--algoritmo", choices=["kmeans", "gmm"], default="kmeans")
    p.add_argument("--mlflow", action="store_true", help="registra no MLflow")
    p.add_argument("--oficial", action="store_true", help="grava o CSV oficial")
    executar(p.parse_args())
