# 🧭 02 — `K-Medoids` Clustering & Session Mini-Memory

Exploratory notebook: [`../../notebooks/embeddings_kmedoids_silhouette_exploration.ipynb`](../../notebooks/embeddings_kmedoids_silhouette_exploration.ipynb).  
Runtime JS modules: [`n8n_session_memory_router.js`](../../test_environment/n8n_workflows/proposed/n8n_session_memory_router.js) and [`n8n_kmedoids_node.js`](../../test_environment/n8n_workflows/proposed/n8n_kmedoids_node.js).

---

## 1. The 71k-Token Context Problem

`naturezadespesa` joined with `subelementodetalhe` contains **1,560 records (~72,300 tokens)** (`1,557` base rows). The original production workflow queried PostgreSQL without a `LIMIT`, overflowing Ollama's **`num_ctx = 2048`** window on broad queries:

| Query | Matching Rows | Raw Payload | Impact on CPU SLM |
| :--- | :---: | :---: | :--- |
| `"serviço"` | 225 rows | ~14,355 tokens | Severe context overflow (>7× `num_ctx=2048`) |
| `"material"` | 110 rows | ~5,143 tokens | >2.5× context overflow |
| `"equipamento"` | 67 rows | ~2,757 tokens | Context overflow & chat clutter |

Naive `LIMIT 10` truncation fails too, because top-10 rows collapse onto one prefix and hide valid items ranked further down.

---

## 2. Solution: `LIMIT 60` + In-Memory `K-Medoids` (PAM, $k = 4$)

![Workflow Architecture with K-Medoids](../assets/workflow_architecture_kmedoids.jpg)

1. **Two-Tier Lexical Retrieval (`LIMIT 60`):** PostgreSQL ranks results with `pg_trgm` (`similarity()`), `unaccent()`, and exact/token-prefix matching (`similarity >= 0.25`).
2. **In-Memory `K-Medoids` in n8n:**
   - Computes pairwise **Jaccard lexical distance** between records in JavaScript (or Cosine distance when vector embeddings are present).
   - If **$N \le 7$**, formats the Markdown table directly. If **$N > 7$**, partitions rows into **$k = 4$** clusters (`maxIter = 25`).
   - **Zero hallucination ($H_{\text{rate}} = 0$):** Each cluster label is taken directly from its real representative database row (medoid) — no extra SLM call is needed.
   - **Payload reduction:** **95.2% to 99.0%** reduction in simulation (`14,355` $\rightarrow$ `143` tokens on `"serviço"`, `< 31 ms`).

---

## 3. Multi-User Session Mini-Memory (`slm_session_memory`)

To handle follow-ups (`"2"`, `"nenhum corresponde"`, `"reiniciar"`) and short refinements without inflating Ollama's prompt, session state is stored in PostgreSQL keyed by `session_id` (**TTL: 15 min**, max **3** refinement turns):

```mermaid
flowchart TD
    In(["User Message + session_id"]) --> Load["Load slm_session_memory (TTL 15 min)"]
    Load --> Router{"Session Mini-Memory Router"}
    Router -->|"Greeting / Help / 'reiniciar' / 'nenhum'"| Bypass["Direct Reply (0 SLM tokens)"]
    Router -->|"Cluster Choice ('1'..'4')"| Expand["Expand Saved Cluster Items from Memory"]
    Router -->|"New Search or Refinement"| SLM["Ollama Single-Turn (qwen2.5-budget:1.5b)"]
    SLM --> Guard["SEFA Synonyms + Grounding Check"]
    Guard --> PG[("PostgreSQL pg_trgm (LIMIT 60)")]
    PG --> KM{"K-Medoids Node (k=4)"}
    KM -->|"N <= 7"| Direct["Direct Table"]
    KM -->|"N > 7"| Clusters["Save 4 Clusters to Memory & Show Options"]
    Bypass --> Save["UPSERT slm_session_memory"]
    Expand --> Save
    Direct --> Save
    Clusters --> Save
```

### Measured Performance (Intel Xeon E5-2640 v2)
- **SEFA 17-query live suite:** **17/17** accuracy; **`1,074 ms`** average SLM+DB (`c=1`) and **`170 ms`** memory/code bypass (`c=4`).
- **6-turn warm `/api/chat` benchmark (`memory_kmedoids_benchmark_report.json`):** **`836.21 ms`** SLM+DB vs. **`36.62 ms`** memory bypass (**22.8× faster**).
- **Live Xeon verification (`2026-12-10`):** Cluster selection `"2"` expanded 23 real items from session memory in **`0.31 s`**.
