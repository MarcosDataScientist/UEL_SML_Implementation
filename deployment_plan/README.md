# Production Migration Plan: Cloud AI to Local CPU-Only SLM

Direct cutover guide for migrating SEFA-PR's existing **PostgreSQL + n8n** environment from external cloud APIs (Groq, Gemini, DeepSeek) to **on-premise, CPU-only SLMs**.

> **In-Place Migration:** Existing production PostgreSQL and n8n stay in place. Only **Ollama** (`qwen2.5-budget:1.5b`) is added to the internal network, plus minimal additive SQL objects and targeted workflow imports.

---

## 1. Before vs. After Architecture

Auditing all **9 production JSONs** in [`n8n_production_workflows/`](../n8n_production_workflows/) confirms **zero `pgvector` or embeddings exist in production today** — every DB workflow already uses **`pg_trgm` (`similarity()`, `%`), `unaccent()`, and `ILIKE`**.

| Layer | Before (SEFA-PR Production) | After (Local CPU-Only Stack) |
| :--- | :--- | :--- |
| **PostgreSQL** | Official budget tables (`acaoorcamentaria`, `naturezadespesa`, `subelementodetalhe`, `funcao`, `subfuncao`, `fonte`, `grupofonte`, `exercicio`, `solicitacao`, `limitecredito`, `dad`) with `pg_trgm` + `unaccent` | **Keep existing schema.** Add missing `f_unaccent` GIN indexes + 1 lightweight table (`slm_session_memory`). **No vector DB required.** |
| **n8n** | 9 workflows using `AI Agent` + `Simple Memory` (`contextWindow=4` or `10`) + `postgresTool` / `Basic LLM Chain` | **Keep existing instance.** Import deterministic local workflows alongside current ones, bind Postgres credentials, test, and swap webhooks. |
| **AI Provider** | Cloud APIs: Groq (`openai/gpt-oss-120b`, `llama-3.3-70b-versatile`), Gemini (`gemini-2.5/3.1/3.5-flash-lite`), DeepSeek | **Add local Ollama container** (`OLLAMA_NUM_PARALLEL=1`, `qwen2.5-budget:1.5b`, `940 MiB` `GGUF Q4_K_M`, zero outbound traffic). |

---

## 2. Database Prerequisites & Embeddings Decision

### Do We Need Custom Embeddings, or Is the Existing DB Sufficient?
- **Recommended 8 GB Path — Existing DB + Lexical `pg_trgm` Is Sufficient:**
  - Zero embeddings exist in production. Keeping `pg_trgm` + `unaccent` + grounding guards + `slm_session_memory` achieved **17/17** on the Expense Nature suite (`~1.07 s` SLM+DB, `~170 ms` bypass, **`~1.21–1.4 GiB`** Ollama RAM) with zero external sync pipelines.
- **Optional `pgvector` Path (`>= 16 GB RAM` Only):**
  - Benchmark results against our isolated `pgvector` sidecar (`qwen3-embedding:0.6b` 1024-dim + `qwen3:4b`, **`~4.7 GiB` peak RAM**):
    - **Expense Nature (1,560 rows):** Lexical `1.5B` + K-Medoids (**17/17**, `~1.07 s`) **beat** semantic `4B + 0.6B` (`~49.46 s` mixed Xeon suite, missed 3 valid queries, and hallucinated `"zqxjvkw"`).
    - **Função/Subfunção (29 + 83 rows):** Semantic (`recall@5 = 0.818`, floor `0.75`) beat lexical (`recall@5 = 0.773`, floor `0.55`) by **1/22 queries** (`"asfalto"`, `"meio ambiente"` vs. lexical catching `"dívida"`).
  - **Model lock-in rule:** If embeddings are ever enabled, stored vectors and queries must use the exact same model (`qwen3-embedding:0.6b`, `1024-dim`, `num_gpu=0`) synced off-peak via SHA-256 hashes.

### Additive Production SQL (Non-Destructive)
Reference DDL in [`test_environment/sql/init.sql`](../test_environment/sql/init.sql):

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION f_unaccent(text)
RETURNS text AS $$
  SELECT public.unaccent('public.unaccent', $1)
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT;

CREATE INDEX IF NOT EXISTS idx_acaoorcamentaria_nome_trgm
  ON acaoorcamentaria USING gin (f_unaccent(lower(nomeacao)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_natureza_desc_trgm
  ON naturezadespesa USING gin (f_unaccent(lower(descricaosubelemento)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_subelementodetalhe_desc_trgm
  ON subelementodetalhe USING gin (f_unaccent(lower(descricaosubelementodetalhe)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_subelementodetalhe_titulo_trgm
  ON subelementodetalhe USING gin (f_unaccent(lower(titulosubelementodetalhe)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_subfuncao_desc_trgm
  ON subfuncao USING gin (f_unaccent(lower(descricaosubfuncao)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_fonte_titulo_trgm
  ON fonte USING gin (f_unaccent(lower(COALESCE(titulofonte, ''))) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS slm_session_memory (
    session_id VARCHAR(128) PRIMARY KEY,
    last_term TEXT,
    turn_count INT DEFAULT 0,
    clusters_json JSONB,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## 3. Per-Workflow Migration Plan (All 9 Production Workflows)

| # | Production File | Before (Cloud) | Local Target & Wave | Action Taken Inside Workflow | Purpose |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | `ai_expense_nature.json` (`/webhook/natureza-despesa`) | `AI Agent` + `Simple Memory(4)` + Groq `gpt-oss-120b` / Gemini `3.5-flash-lite` + SQL **with no `LIMIT`** (~71k token dumps) | [`local_ai_expense_nature_memory_kmedoids.json`](../test_environment/n8n_workflows/proposed/local_ai_expense_nature_memory_kmedoids.json) (**Wave 1**) | Replaced agent loop with `slm_session_memory` (15 min TTL), pre-SLM router, single-turn `/api/chat` (`qwen2.5-budget:1.5b`), SEFA synonyms + grounding check, 2-tier `pg_trgm` (`LIMIT 60`), and K-Medoids ($k=4$, direct list if $N \le 7$). | Classify Expense Natures (`naturezadespesa`). |
| **2** | `ai_budget_action.json` (`/webhook/acao-orcamentaria`) | `AI Agent` + `Simple Memory(4)` + Groq `gpt-oss-120b` / Gemini `3.1-flash-lite` + `pg_trgm` | [`local_ai_budget_action.json`](../test_environment/n8n_workflows/proposed/local_ai_budget_action.json) (**Wave 1**) | Added pre-SLM code (`[0-9]{3,8}`) & greeting bypass, single-turn JSON extractor (`num_predict=120`), grounding guard, `score > 0.05` (`LIMIT 50`), and deterministic Markdown table. | Query Budget Actions (`acaoorcamentaria`). |
| **3** | `ai_function_and_subfunction.json` (`Chat Trigger`) | `AI Agent` + `Simple Memory(4)` + Gemini `2.5-flash-lite` + `subfuncao JOIN funcao` | [`funcao_search_lexical.json`](../test_environment/funcao_search/funcao_search_lexical.json) (**Wave 1**, or `funcao_search.json` `>= 16 GB`) | Added leading-zero code bypass, `/api/chat` term extraction, `max_rows=50`, `similarity_floor=0.55`, and Markdown table. *Note:* repo JSON targets `pgvectorFuncao1` + `qwen3:4b`; for 8 GB hosts (validated on Home Lab), bind to prod Postgres (`s.codigosubfuncao::text` / `f.codigofuncao::text`) and switch model to `qwen2.5-budget:1.5b` (`num_ctx=2048`). | Identify functional codes (`funcao` / `subfuncao`). |
| **4** | `ai_funding_source.json` (`/webhook/meta-obra`) | `AI Agent` + `Simple Memory(4)` + Gemini `3.1-flash-lite` + `fonte`/`grupofonte`/`exercicio` CTE | [`local_ai_funding_source.json`](../test_environment/n8n_workflows/proposed/local_ai_funding_source.json) (**Wave 1**) | Added pre-SLM code (`100`, `250`, `1.544`) & greeting bypass, grounding guard, `f.ativo=1 AND f.excluido=0` (`score > 0.05`, `LIMIT 50`), and SIAFIC/MTO formatter. | Query active Funding Sources (`fonte`). |
| **5** | `ai_annexes_dad.json` (`/webhook/d0fa7f76-...`) | `Basic LLM Chain` (Gemini) + JS legal clause | [`local_ai_annexes_dad.json`](../test_environment/n8n_workflows/proposed/local_ai_annexes_dad.json) (**Wave 2 Pilot**) | Preserved `gerarNovo` contract; bypasses Ollama when `gerarNovo !== true` (`~0.08 s`); drafts JSON (`temp=0.2`, `num_predict=512`) and injects deterministic Art. 299 CP / Lei 8.429/92 text. | Draft DAD justification annexes. |
| **6** | `ai_agent_sefa_request.json` (`/webhook/agente-solitacao-old`) | `AI Agent` + `Window Buffer Memory(10)` + DeepSeek Chat | [`local_ai_agent_sefa_request.json`](../test_environment/n8n_workflows/proposed/local_ai_agent_sefa_request.json) (**Wave 2 Pilot**) | Replaced DeepSeek with single-turn Ollama (`temp=0.2`, `num_predict=384`) + prompt guardrail against inventing codes. | Answer conceptual SEFA / MTO-PR questions. |
| **7** | `ai_odc_analysis.json` (**Inactive**) | `AI Agent` + Groq `llama-3.3-70b-versatile` (unfinished empty prompt) | **Exclude** | Already inactive/draft in prod; long ODC dossiers exceed `num_ctx=2048` and 8 GB DDR3 bounds. | Would review long ODC dossiers. |
| **8** | `ai_funding_source_legacy.json` (Active legacy) | `AI Agent` + Gemini `2.5-flash-lite` (simple 3-col SQL, no `JOIN`/`ativo`) | **Retire / Deactivate** | Superseded by Workflow #4 (`local_ai_funding_source.json`). | Legacy funding source lookup. |
| **9** | `poc_budget_search.json` (**Inactive**) | Google Sheets + Gemini template dumping sheet rows into prompt | **Archive / Remove** | Inactive external-sheet POC replaced by PostgreSQL `pg_trgm`. | Early chat prototype over Google Sheets. |

> **Wave 2 Pilot Caveat (Observed Live on Xeon & Local `1.5B`):** On open-ended Q&A (`agente-solicitacao-local`), `qwen2.5-budget:1.5b` occasionally misquoted statutory numbers (`"Lei Federal 4.324/1964"` instead of `4.320/1964`) and emitted its fine-tuned SQL JSON (`{"tipo": "busca", ...}`) when asked for a specific code. Keep Wave 2 workflows in pilot review (optionally upgrading to `qwen2.5:3b` or adding MTO-PR PDF RAG) before retiring cloud fallbacks.

---

## 4. Cutover & Rollback (< 1 Minute)

1. **Deploy Ollama internally** (`http://ollama:11434`, no public port) and register `qwen2.5-budget:1.5b` (`ollama create qwen2.5-budget:1.5b -f notebooks/fine_tuning/Modelfile` using `unsloth.Q4_K_M.gguf`, `940 MiB` — gitignored, transfer via SCP or rebuild in Colab). Use `OLLAMA_NUM_PARALLEL=1`, `OLLAMA_MAX_LOADED_MODELS=1`, `4096M` RAM cap.
2. **Apply SQL prerequisites** from Section 2 (`f_unaccent` indexes + `slm_session_memory`) on production PostgreSQL.
3. **Cutover in 2 waves:** Bind Postgres nodes to the production credential, smoke-test `/webhook/*-local` paths, then switch production webhook paths (leaving old cloud workflows **inactive** for `< 1 min` rollback).

---

## 5. Final Parameters & Measured Xeon Footprint

### Model & `Modelfile` (`qwen2.5-budget:1.5b`)
- **QLoRA Training:** Base `unsloth/Qwen2.5-1.5B-Instruct-bnb-4bit`, `r=16`, `alpha=32`, `dropout=0`, `3` epochs, batch `16`, LR `2e-4`, `paged_adamw_8bit`, `1,500` ChatML pairs, **`GGUF Q4_K_M`** (`940 MiB`).
- **`Modelfile`:** `temperature=0.0`, `top_p=0.9`, `top_k=40`, `num_ctx=2048`, `num_thread=8`, `keep_alive="30m"`.

### Per-Workflow Runtime Parameters
| Workflow | Ollama Params | Retrieval / Guardrail Params |
| :--- | :--- | :--- |
| **Expense Nature (`K-Medoids`)** | `temp=0.0`, `num_ctx=2048`, strict JSON Schema, `timeout=120s` | `SESSION_TTL_MS=15m`, `MAX_REFINEMENT_TURNS=3`, SQL `LIMIT 60`, `similarity >= 0.25`, $k=4$, `maxIter=25`, direct if $N \le 7$ |
| **Budget Action & Funding Source** | `temp=0`, `num_ctx=2048`, `num_predict=120`, `format="json"` | Pre-SLM code & greeting bypass, lexical grounding guard, `score > 0.05`, `LIMIT 50` |
| **Função/Subfunção (`Lexical`)** | `qwen2.5-budget:1.5b` (8 GB) or `qwen3:4b` (`think=false`, `num_ctx=4096`) | Code path `>= 1` digit (`ltrim` / `::text`), `similarity_floor=0.55`, `max_rows=50` |
| **DAD & SEFA Request (`Wave 2`)** | `temp=0.2`, `num_ctx=2048`, `num_predict=512` (DAD) / `384` (Q&A) | DAD skips SLM if `gerarNovo !== true` and appends static Art. 299 CP liability text |

### Xeon E5-2640 v2 Measurements (`8 GB DDR3`, Zero GPU)
- **Incremental Footprint:** **`~1.21–1.4 GiB`** Ollama resident (`qwen2.5-budget:1.5b` at `num_ctx=2048`, verified via `docker stats` on the live Home Lab alongside `n8n` `477 MiB` and `postgres` `36 MiB`, total host `3.3/7.2 GiB`, `32 MiB` swap). Optional `4B + 0.6B + pgvector` path peaks at **`~4.7 GiB`**.
- **Direct CPU Speed:** Base `qwen2.5:1.5b` `13.06–13.33 t/s` (vs. `6.47–6.62 t/s` for 3B, `7.1%–33.3%` zero-shot); `qwen2.5-budget:1.5b` **`12.8–13.0 t/s`**, TTFT **`380–750 ms`**, `100%` stem/refusal accuracy on evaluated test cases.
- **End-to-End Workflows (Xeon):**
  - Expense Nature: **`17/17`** live SEFA suite (`1,074 ms` SLM+DB `c=1`, `170 ms` bypass `c=4`); warm 6-turn bench (`836.21 ms` SLM+DB, `36.62 ms` bypass, **`22.8×` faster**); **6/6** live Home Lab checks on `2026-12-10` (`0.31 s` cluster expansion).
  - Budget Action & Funding Source: **`0.13–0.24 s`** code bypass; `11.2–14.5 s` cold/warm SLM+DB; `"zqxjvkw"` cleanly rejected ($H_{\text{rate}} = 0$).
  - Função/Subfunção Lexical (`1.5B` on Home Lab): **`0.37 s`** code (`"061"`), `2.19–2.57 s` SLM+SQL (`"policiamento ostensivo"`, `"quero ver saúde"`, `"zqxjvkw"`).
