# 🔄 n8n Workflows Exported from SEFA-PR Production

This directory preserves all **9 original workflows** exported from the SEFA-PR production n8n instance. They document the pre-migration cloud architecture and serve as the baseline for our local CPU-only migration in [`deployment_plan/README.md`](../deployment_plan/README.md).

## 📋 Catalog of Production Workflows

| File | n8n Name & Prod Status | Original Cloud Providers | Local Target / Disposition | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`ai_expense_nature.json`** | `AI Natureza despesa` (Active) | Groq (`openai/gpt-oss-120b`) / Gemini (`gemini-3.5-flash-lite`) | [`local_ai_expense_nature_memory_kmedoids.json`](../test_environment/n8n_workflows/proposed/local_ai_expense_nature_memory_kmedoids.json) (**Wave 1**) | Search & classify Expense Natures (`naturezadespesa` / `subelementodetalhe`). |
| **`ai_budget_action.json`** | `AI Acao Orcamentaria` (Active) | Groq (`openai/gpt-oss-120b`) / Gemini (`gemini-3.1-flash-lite`) | [`local_ai_budget_action.json`](../test_environment/n8n_workflows/proposed/local_ai_budget_action.json) (**Wave 1**) | Query Budget Actions (`acaoorcamentaria`) by code or keywords. |
| **`ai_function_and_subfunction.json`** | `AI Funcao e Subfuncao` (Active) | Gemini (`gemini-2.5-flash-lite`) | [`funcao_search_lexical.json`](../test_environment/funcao_search/funcao_search_lexical.json) / [`funcao_search.json`](../test_environment/funcao_search/funcao_search.json) (**Wave 1**) | Identify functional classification (`funcao` / `subfuncao`). |
| **`ai_funding_source.json`** | `AI Fonte` (Active) | Gemini (`gemini-3.1-flash-lite`) | [`local_ai_funding_source.json`](../test_environment/n8n_workflows/proposed/local_ai_funding_source.json) (**Wave 1**) | Search active Funding Sources (`fonte`, MTO/SIAFIC details). |
| **`ai_annexes_dad.json`** | `AI Anexos` (Active) | Google Gemini Chat Model (`Basic LLM Chain`) | [`local_ai_annexes_dad.json`](../test_environment/n8n_workflows/proposed/local_ai_annexes_dad.json) (**Wave 2 Pilot**) | Draft DAD justification texts and apply statutory liability text. |
| **`ai_agent_sefa_request.json`** | `Agente IA - Solicitação SEFA` (Active) | DeepSeek Chat Model | [`local_ai_agent_sefa_request.json`](../test_environment/n8n_workflows/proposed/local_ai_agent_sefa_request.json) (**Wave 2 Pilot**) | Answer conceptual public-budget & MTO-PR questions. |
| **`ai_odc_analysis.json`** | `AI Analise ODC` (**Inactive**) | Groq (`llama-3.3-70b-versatile`) | **Excluded** *(inactive/unfinished draft; exceeds 8 GB `num_ctx=2048`)* | Would validate long ODC expenditure dossiers. |
| **`ai_funding_source_legacy.json`** | `AI FonteAntigo` (Active legacy) | Gemini (`gemini-2.5-flash-lite`) | **Retire** *(superseded by `ai_funding_source.json`)* | Legacy 3-column funding source lookup without `JOIN` or `ativo=1`. |
| **`poc_budget_search.json`** | `POC - Pesquisa Orçamentaria` (**Inactive**) | Google Gemini Chat Model (`Google Sheets`) | **Archive** *(external Google Sheet POC)* | Early Google Sheets prototype replaced by PostgreSQL `pg_trgm`. |

## 🎯 Migration Summary

All **6 active workflows** were migrated to local CPU inference (`qwen2.5-budget:1.5b` via single-turn `/api/chat` HTTP calls, deterministic pre-SLM routing, grounding validation, and PostgreSQL `pg_trgm` / `unaccent` retrieval) with **zero external cloud API dependencies**.
