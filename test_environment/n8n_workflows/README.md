# ⚡ Test Environment n8n Workflows

Organizes the local n8n workflows between the Phase-1 baseline (`legacy/`) and the final deterministic workflows (`proposed/`).

## 📁 Directory Structure

```text
test_environment/n8n_workflows/
├── legacy/
│   ├── README.md
│   └── local_ai_budget_action.json                  # Phase-1 AI Agent baseline (Budget Actions)
└── proposed/
    ├── README.md                                    # Guide for the 5 proposed CPU-only workflows
    ├── local_ai_expense_nature_memory_kmedoids.json # Expense Natures (Session Mini-Memory + K-Medoids)
    ├── local_ai_budget_action.json                  # Budget Actions (Pre-SLM router + pg_trgm)
    ├── local_ai_funding_source.json                 # Funding Sources (Pre-SLM router + pg_trgm)
    ├── local_ai_annexes_dad.json                    # DAD Annexes (Ollama JSON + deterministic liability)
    ├── local_ai_agent_sefa_request.json             # SEFA Q&A (Ollama + anti-hallucination guardrail)
    ├── n8n_session_memory_router.js                 # Pre-SLM router & memory expander
    └── n8n_kmedoids_node.js                         # In-memory K-Medoids (k=4) engine
```

## 🎯 Architecture Comparison

| Feature | Legacy Baseline (`legacy/`) | Proposed Architecture (`proposed/`) |
| :--- | :--- | :--- |
| **Orchestration** | `AI Agent` loop | Pre-SLM Router + single-turn `/api/chat` (`qwen2.5-budget:1.5b`) |
| **Conversational Memory** | Stateless single-turn | PostgreSQL `slm_session_memory` (TTL: 15 min) |
| **Disambiguation** | Truncation at `LIMIT 10` | `LIMIT 60` + in-memory `K-Medoids` (PAM, $k=4$) |
| **Payload Reduction** | — | **95.2%–99.0%** on broad Expense Nature queries (`1,560` rows) |
| **Follow-up Bypass Latency** | Full SLM call (`~2,000 ms`) | **`36.6–310 ms`** on Xeon (SLM bypassed) |
| **Hallucination Risk ($H_{\text{rate}}$)** | Low | **Strictly zero ($H_{\text{rate}} = 0$)** via grounding & real medoids |

## 🔄 Coverage vs. SEFA-PR Production (`n8n_production_workflows/`)

All **6 active production workflows** are covered locally (5 in `proposed/` + `ai_function_and_subfunction.json` in [`../funcao_search/`](../funcao_search/README.md)); the 3 inactive/legacy workflows (`ai_odc_analysis.json`, `ai_funding_source_legacy.json`, `poc_budget_search.json`) are retired/excluded as documented in [`../../deployment_plan/README.md`](../../deployment_plan/README.md).
