# 💡 Proposed Local CPU-Only Workflows (`proposed/`)

## 📋 Overview

This directory contains the **deterministic local CPU-only n8n workflows** built to replace the cloud AI agents in [`n8n_production_workflows/`](../../../n8n_production_workflows/) without hallucination ($H_{\text{rate}} = 0$) and within an **8 GB RAM** server budget using **`qwen2.5-budget:1.5b`**.

> **Note:** The 6th active production workflow (`ai_function_and_subfunction.json`) lives in its own dedicated package at [`../../funcao_search/`](../../funcao_search/README.md) (offering both lexical `pg_trgm` and optional semantic `pgvector` arms).

---

## 📦 Workflows in `proposed/`

| Workflow File | Production Counterpart | Webhook Path | Rollout Wave | Architecture & Key Mechanisms |
| :--- | :--- | :--- | :---: | :--- |
| [**`local_ai_expense_nature_memory_kmedoids.json`**](local_ai_expense_nature_memory_kmedoids.json) | `ai_expense_nature.json` | `POST /webhook/natureza-despesa-memoria` | **Wave 1** | PostgreSQL `slm_session_memory` (TTL 15 min) + Pre-SLM router (`n8n_session_memory_router.js`) + single-turn `/api/chat` JSON Schema + SEFA synonym/grounding guard + two-tier `pg_trgm` (`LIMIT 60`) + K-Medoids PAM ($k=4$, `n8n_kmedoids_node.js`). |
| [**`local_ai_budget_action.json`**](local_ai_budget_action.json) | `ai_budget_action.json` | `POST /webhook/acao-orcamentaria-local` | **Wave 1** | Pre-SLM regex bypass for greetings and numeric codes (`[0-9]{3,8}`) + single-turn `/api/chat` (`format: json`, `num_predict=120`) + bigram/prefix grounding validator + `pg_trgm` on `acaoorcamentaria` (`LIMIT 50`) + deterministic Markdown table. |
| [**`local_ai_funding_source.json`**](local_ai_funding_source.json) | `ai_funding_source.json` | `POST /webhook/fonte-recursos-local` | **Wave 1** | Pre-SLM regex bypass for greetings and funding codes (`100`, `250`, `1.544`) + single-turn `/api/chat` + grounding validator + official `fonte`/`grupofonte`/`exercicio` query (`f.ativo=1, f.excluido=0`, `LIMIT 50`) + deterministic SIAFIC/MTO block formatter. |
| [**`local_ai_annexes_dad.json`**](local_ai_annexes_dad.json) | `ai_annexes_dad.json` | `POST /webhook/anexos-dad-local` | **Wave 2 (Pilot)** | Preserves production webhook contract (`gerarNovo`, `contexto`); bypasses SLM (`~92 ms`) when `gerarNovo !== true`; drafts `esgotamento` and `justificativa_despesa` in JSON (`temperature=0.2`, `num_predict=512`) and deterministically injects Art. 299 CP / Lei 8.429/92 liability text. |
| [**`local_ai_agent_sefa_request.json`**](local_ai_agent_sefa_request.json) | `ai_agent_sefa_request.json` | `POST /webhook/agente-solicitacao-local` | **Wave 2 (Pilot)** | Replaces DeepSeek with local single-turn `/api/chat` (`temperature=0.2`, `num_predict=384`) + explicit zero-hallucination guardrail forbidding fabricated Paraná budget codes and redirecting code lookups to Wave 1 SQL workflows. |

### Extracted JavaScript Modules (Synced with Expense Nature Workflow)
- [`n8n_session_memory_router.js`](n8n_session_memory_router.js): Pre-SLM router, greeting/help/negative-feedback handler, cluster selection expander, and Ollama `/api/chat` request builder.
- [`n8n_kmedoids_node.js`](n8n_kmedoids_node.js): In-memory $K$-Medoids (PAM, $k=4$) partitioner, deterministic direct-result formatter ($N \le 7$), and session memory saver.

---

## 🏗️ Expense Nature Execution Topology (`local_ai_expense_nature_memory_kmedoids.json`)

```
[User Webhook / Chat Trigger]
        │
        ▼
[Load Session Memory (Postgres: slm_session_memory)]
        │
        ▼
[Session Mini-Memory Router]
        │
   ┌────┴────────────────────────────────────────┐
   │                                             │
[route_to_slm = false]                   [route_to_slm = true]
   │                                             │
   │ (Greetings / Help / 'nenhum' /              ▼
   │  Cluster Choice '1..4' / 'reiniciar') [Ollama /api/chat (qwen2.5-budget:1.5b)]
   │                                             │ (Strict JSON Schema)
   │                                             ▼
   │                                       [Parse SLM JSON & Intent + Grounding]
   │                                             │
   │                                             ▼
   │                                       [PostgreSQL pg_trgm Search (LIMIT 60)]
   │                                             │
   │                                             ▼
   │                                       [K-Medoids Node (k=4)]
   │                                             │ (N == 0: nao_encontrado)
   │                                             │ (N <= 7: Direct Table)
   │                                             │ (N >  7: 4 Medoid Options)
   └─────────────────────┬───────────────────────┘
                         │
                         ▼
         [Persist Session Memory (Postgres)]
```

---

## 🧩 Design Highlights

1. **Zero Hallucination ($H_{\text{rate}} = 0$):** All database lookups pass through a grounding check (`isGroundedInMessage` / `isGrounded`) that rejects any token hallucinated by the 1.5B model not anchored in the user's message, and all outputs are formatted deterministically in JavaScript from PostgreSQL rows.
2. **Pre-SLM Fast Paths:** Greetings, help requests, explicit resets (`"reiniciar"`), negative feedback (`"nenhum corresponde"`), direct budget codes, and cluster selections (`1..4`) bypass Ollama completely (**0 SLM tokens**).
3. **Token & Latency Reduction:** For Expense Nature (`1,560` rows / `~72,300` raw tokens), `LIMIT 60` + `K-Medoids (k=4)` cuts payload size by **95.2%–99%**, and follow-up cluster expansion runs in **`~36.6–176 ms`**.
4. **Full Cutover Details:** See [`../../../deployment_plan/README.md`](../../../deployment_plan/README.md) for per-workflow production migration steps, database requirements, embedding decisions, and finalized parameters.
