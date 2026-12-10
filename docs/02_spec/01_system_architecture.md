# ⚙️ 01 — System Architecture & Hardware Envelope

## 1. Core Constraints
1. **100% CPU-Only (Zero GPU):** Designed for commodity government servers without AI accelerators.
2. **On-Premise Data Sovereignty:** Zero state budget data leaves the internal network.
3. **Zero Hallucination ($H_{\text{rate}} = 0$):** The SLM handles intent and search-term normalization only; all budget codes and records come deterministically from PostgreSQL.

---

## 2. Target Hardware & Container Limits

**Host:** Intel® Xeon® E5-2640 v2 (8C/16T @ 2.00 GHz, AVX) | 8 GB DDR3 RAM + Swap.

| Service | Production Path (8 GB Recommended) | Optional Semantic Path (`>= 16 GB` Only) | Role |
| :--- | :---: | :---: | :--- |
| **`ollama`** | `4096M` RAM \| `6.0` CPUs (`MAX_LOADED=1`, `~1.21 GiB` used) | `6144M` RAM \| `6.0` CPUs (`MAX_LOADED=2`, `~4.6 GiB` peak) | CPU inference (`qwen2.5-budget:1.5b`, `Q4_K_M`, `num_ctx=2048`) |
| **`n8n`** | `1024M` RAM \| `2.0` CPUs | `1024M` RAM \| `2.0` CPUs | Pre-SLM routing, grounding guards, K-Medoids (JS) |
| **`postgres`** | `512M` RAM \| `1.0` CPU | `512M` RAM \| `1.0` CPU | SEFA-PR budget tables (`pg_trgm` + `unaccent`) + `slm_session_memory` |
| **`pgvector`** | *Not required* | `512M` RAM \| `1.0` CPU | Isolated vector store (`qwen3-embedding:0.6b`, 1024-dim) |

---

## 3. Three-Layer Decoupled Stack

```mermaid
flowchart LR
    U(["Public Servant<br>(Chat / Webhook)"]) --> N8N["1. n8n Orchestrator<br>• Pre-SLM Router & Grounding<br>• K-Medoids & JS Formatting"]
    N8N <-->|"Bypass on codes/greetings<br>or single-turn JSON"| OLLAMA["2. Ollama CPU Inference<br>• qwen2.5-budget:1.5b (Q4_K_M)<br>• num_ctx=2048, temp=0.0"]
    N8N <-->|"Deterministic SQL<br>(LIMIT 50–60)"| PG[("3. PostgreSQL 16<br>• pg_trgm + unaccent<br>• slm_session_memory")]
```

1. **n8n Orchestrator (`port 5678`):** Routes greetings, resets, numeric codes, and cluster selections around the SLM (0 ms AI latency), validates SLM outputs via lexical grounding, and formats deterministic tables.
2. **Ollama (`port 11434`):** Runs `qwen2.5-budget:1.5b` in single-turn `/api/chat` JSON mode with `OLLAMA_NUM_PARALLEL=1` to avoid conversational memory bloat.
3. **PostgreSQL (`port 5432`):** Queries official tables (`naturezadespesa`, `subelementodetalhe`, `acaoorcamentaria`, `funcao`, `subfuncao`, `fonte`, `grupofonte`, `exercicio`) and persists multi-user cluster state in `slm_session_memory`.
