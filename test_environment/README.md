# 🧪 SLM Test Environment (`test_environment/`)

Containerized stack for running and benchmarking **CPU-only Small Language Models (SLMs)** with **n8n** and **PostgreSQL** (`pg_trgm` / `unaccent`), plus optional `pgvector` semantic-search workflows.

---

## 🖥️ Hardware Alignment (Intel Xeon E5-2640 v2, 8 GB DDR3)

| Service | Production Mode (8 GB Safe) | Semantic Option (`>= 16 GB` Only) | Role |
| :--- | :---: | :---: | :--- |
| **`ollama`** | `4096M` cap (`qwen2.5-budget:1.5b`, `~1.21–1.8 GiB`) | `6144M` cap (`qwen3:4b` + `qwen3-embedding:0.6b`, `~4.6 GiB` peak) | CPU inference (`num_parallel=1`) |
| **`n8n`** | `1024M` cap \| `2.0` CPUs | `1024M` cap \| `2.0` CPUs | Workflow orchestration & JS routing |
| **`postgres`** | `512M` cap \| `1.0` CPU | `512M` cap \| `1.0` CPU | `orcamento_db` (`pg_trgm`, `unaccent`, `slm_session_memory`) |
| **`pgvector`** | *Not needed* | `512M` cap \| `1.0` CPU | Isolated vector stores (`natureza_vectors`, `funcao_vectors`) |

> Note: `docker-compose.yml` configures `OLLAMA_MAX_LOADED_MODELS=2` and `6144M` so the optional `semantic_search` / `funcao_search` paths work without OOM on machines with extra RAM. On 8 GB production servers using only the lexical stack, keep `OLLAMA_MAX_LOADED_MODELS=1` and `4096M`.

---

## 📁 Directory Structure

```text
test_environment/
├── docker-compose.yml                      # Ollama, PostgreSQL, pgvector sidecar, n8n
├── .env.example / .env                     # Port, DB & webhook settings
├── Makefile                                # Lifecycle, seeding & benchmark targets
├── sql/
│   ├── init.sql                            # Schema, extensions, f_unaccent GIN indexes & slm_session_memory
│   └── data/                               # CSVs: naturezadespesa (1,560), funcoes (29), subfuncoes (83)
├── scripts/                                # DB seed, model setup, offline tests & semantic/funcao scripts
├── model_selection_benchmark/              # Candidate screening & live Expense Nature workflow benchmark
├── semantic_search/                        # Optional pgvector workflow for Expense Nature
├── funcao_search/                          # Função/Subfunção workflows (semantic & lexical arms)
└── n8n_workflows/
    ├── legacy/local_ai_budget_action.json  # Phase-1 baseline workflow (/webhook/acao-orcamentaria)
    └── proposed/
        ├── local_ai_expense_nature_memory_kmedoids.json
        ├── local_ai_budget_action.json
        ├── local_ai_funding_source.json
        ├── local_ai_annexes_dad.json
        ├── local_ai_agent_sefa_request.json
        ├── n8n_session_memory_router.js
        └── n8n_kmedoids_node.js
```

---

## 🚀 Quickstart (Recommended Lexical Stack)

```bash
cd test_environment

# 1. Start core services (or `make up` to also start pgvector)
docker compose up -d ollama postgres n8n

# 2. Register fine-tuned qwen2.5-budget:1.5b
make register-finetuned

# 3. Seed PostgreSQL (1,560 Expense Nature rows + sample actions, sources & DAD)
make db-seed

# 4. Run offline Mini-Memory + K-Medoids verification (no Docker needed)
make test-memory
```

Then open n8n at `http://localhost:5678` (or `http://homelab.local:5678`), import the workflows from `n8n_workflows/proposed/` (and bind Postgres nodes to `Postgres Home Lab` / `homelab_postgres`), activate them, and run:

```bash
make test-memory-live
```

### Optional Packages
- **Candidate screening baselines:** `make pull-models`, `make test-direct MODEL=qwen2.5:1.5b`, `make test-dry-run` (`make test-n8n` hits the legacy webhook `acao-orcamentaria`).
- **Semantic Expense Nature (`pgvector`):** `make semantic-setup`, `make semantic-status`, `make semantic-smoke` (see [`semantic_search/README.md`](semantic_search/README.md)).
- **Função & Subfunção:** `make funcao-setup`, `make funcao-status`, `make funcao-lexical-smoke`, `make funcao-smoke` (see [`funcao_search/README.md`](funcao_search/README.md)).

---

## 🛠️ Makefile Reference

| Command | Action |
| :--- | :--- |
| `make up` / `make down` | Start / stop the full Compose stack |
| `make register-finetuned` | Create `qwen2.5-budget:1.5b` from `notebooks/fine_tuning/unsloth.Q4_K_M.gguf` |
| `make db-seed` | Load `sql/init.sql` + all `1,560` Expense Nature rows |
| `make test-memory` / `make test-memory-live` | Offline simulation / live 6-turn n8n benchmark (`natureza-despesa-memoria`) |
| `make pull-models` / `make test-direct` | Pull baseline screening models / evaluate directly via Ollama |
| `make semantic-*` | Manage optional `pgvector` Expense Nature workflow |
| `make funcao-*` | Manage Função/Subfunção lexical & semantic workflows |
