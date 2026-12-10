<div align="center">

![UEL SLM Implementation Banner](docs/assets/banner_slm_uel.jpg)

# 🏛️ Public Budget Automation with Local SLMs & n8n
### Evaluation, Benchmarking, and Fine-Tuning of Small Language Models on CPU

[![State University of Londrina](https://img.shields.io/badge/UEL-LABGEP%20%2F%20NIGEP-0052CC?logo=academia&logoColor=white)](https://www.uel.br/)
[![Docker](https://img.shields.io/badge/Docker-Engine%20%26%20Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![Ollama](https://img.shields.io/badge/Inference-Ollama%20(CPU%20Only)-000000?logo=ollama&logoColor=white)](https://ollama.ai/)
[![n8n](https://img.shields.io/badge/Orchestrator-n8n%20AI-FF6D5A?logo=n8n&logoColor=white)](https://n8n.io/)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL%2016%20(pg__trgm)-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

</div>

---

## 📌 Project Overview

Developed at the **Public Management Research Laboratory (LABGEP / NIGEP)** at the **State University of Londrina (UEL)**, this project migrates SEFA-PR public budget workflows from commercial cloud APIs to **on-premise, CPU-only Small Language Models (SLMs)**.

- **100% CPU-Only (Zero GPU):** Sized for standard legacy servers (tested on Intel Xeon E5-2640 v2, 8 GB DDR3 RAM).
- **Data Sovereignty:** No budget queries or public records leave the internal network.
- **Zero Hallucination ($H_{\text{rate}} = 0$):** SQL workflows never let the SLM invent codes; the model classifies intent and normalizes search terms, while PostgreSQL (`pg_trgm` + `unaccent`) returns deterministic records.

---

## 🏗️ System Architecture

![System Architecture](docs/assets/diagram_architecture.svg)

1. **Orchestration (`n8n`):** Handles **all 6 active SEFA-PR workflows** (4 deterministic Wave 1 SQL workflows + 2 Wave 2 pilot workflows), pre-SLM bypass routers, lexical grounding checks, PostgreSQL Session Mini-Memory (`slm_session_memory`), and in-memory `K-Medoids` clustering.
2. **Local Inference (`Ollama` / `llama.cpp`):** Runs the fine-tuned **`qwen2.5-budget:1.5b`** (`GGUF Q4_K_M`, `940 MiB` on disk) in single-turn `/api/chat` JSON mode (`num_ctx=2048`).
3. **Database (`PostgreSQL 16`):** Queries official tables (`naturezadespesa`, `subelementodetalhe`, `acaoorcamentaria`, `funcao`, `subfuncao`, `fonte`, `grupofonte`, `exercicio`) via `pg_trgm` + `unaccent`, plus an optional `pgvector` sidecar for `>= 16 GB RAM` semantic evaluation.

---

## 📁 Repository Structure

```text
.
├── deployment_plan/                # In-place production migration guide, DB/embedding decision & final params
├── test_environment/               # Reproducible Docker stack, SQL seed & benchmark suites
│   ├── docker-compose.yml          # Ollama, n8n, PostgreSQL, optional pgvector
│   ├── Makefile                    # make up, register-finetuned, db-seed, test-memory, test-memory-live
│   ├── sql/init.sql                # pg_trgm, unaccent, f_unaccent GIN indexes & slm_session_memory
│   ├── model_selection_benchmark/  # CPU screening & live Expense Nature workflow benchmark
│   ├── semantic_search/            # Optional pgvector Expense Nature semantic workflow (>= 16 GB RAM)
│   ├── funcao_search/              # Função/Subfunção workflows (lexical pg_trgm & semantic pgvector arms)
│   └── n8n_workflows/              # Baseline (legacy/) and 5 proposed CPU-only workflows (proposed/)
├── notebooks/                      # K-Medoids notebook & QLoRA fine-tuning artifacts (Modelfile + dataset)
├── n8n_production_workflows/       # Original 9 SEFA-PR production workflow exports
├── docs/                           # Concise Markdown specs & editable Excalidraw/Draw.io diagrams
└── README.md
```

---

## 🎯 Selected Model vs. Screened Candidates

After screening 1B–3B `Q4_K_M` models on the Xeon CPU, **`qwen2.5:1.5b`** led in throughput (`13.06–13.33 t/s`) and search recall (`39.4%` zero-shot stem extraction vs. `0.0%` for `llama3.2:1b`, `~2×` faster than 3B models on DDR3) and was fine-tuned via QLoRA into **`qwen2.5-budget:1.5b`** (`940 MiB` GGUF, `~1.21–1.8 GiB` resident RAM, `12.8–13.0 t/s`).

See [`docs/01_fine_tuning/README.md`](docs/01_fine_tuning/README.md) and [`test_environment/model_selection_benchmark/README.md`](test_environment/model_selection_benchmark/README.md) for full benchmark tables.

---

## 🚀 Quickstart (`test_environment/`)

```bash
cd test_environment

# 1. Start Ollama, PostgreSQL, and n8n
make up

# 2. Register fine-tuned qwen2.5-budget:1.5b (requires notebooks/fine_tuning/unsloth.Q4_K_M.gguf)
make register-finetuned

# 3. Seed official schema + 1,560 Expense Nature rows
make db-seed

# 4. Verify offline Session Mini-Memory + K-Medoids simulation
make test-memory

# 5. Run live 6-turn benchmark against active n8n workflow
make test-memory-live
```

👉 For the complete production cutover runbook, database prerequisites, and per-workflow migration plan, see [`deployment_plan/README.md`](deployment_plan/README.md).

---

## 👥 Project Team

- **Marcos Vinicius Beregula** — *Data Science & Artificial Intelligence (UEL)* | [GitHub](https://github.com/MarcosDataScientist)
- **Guilherme Nascimento** — *Data Science & Artificial Intelligence (UEL)*
- **Prof. Dr. Daniel Kaster** — *Program Coordinator & Project Advisor (UEL / LABGEP)*

License: [MIT](LICENSE).
