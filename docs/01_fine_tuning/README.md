# 🎯 01 — Model Selection & QLoRA Fine-Tuning (`qwen2.5-budget:1.5b`)

Concise summary of CPU candidate screening and QLoRA fine-tuning. Runnable training artifacts and the Ollama `Modelfile` live in [`../../notebooks/fine_tuning/`](../../notebooks/fine_tuning/).

---

## 1. Zero-Shot CPU Screening (Intel Xeon E5-2640 v2, 8 GB DDR3)

All candidates were evaluated in **GGUF `Q4_K_M`** running 100% on CPU:

| Model | Params | Throughput | Zero-Shot Notes | Result |
| :--- | :---: | :---: | :--- | :--- |
| **`qwen2.5:1.5b`** ⭐ | 1.5B | **13.06–13.33 t/s** | `json` (14 cases): `462.6 ms` TTFT, `9.70 s` lat., `39.4%` stems, `7.1%` pass; `tools` peak: `33.3%` pass | **Selected base model** (fastest CPU throughput and best stem recall) |
| **`llama3.2:1b`** | 1B | 10.38–10.50 t/s | `json` (14 cases): `373.6 ms` TTFT, `15.96 s` lat., `0.0%` stems, `21.4%` pass | Rejected (missed 6/8 searches, `FN = 6`) |
| **`qwen2.5:3b`** | 3B | 6.62 t/s | ~2× slower generation on DDR3; up to `33.3%` zero-shot pass | Reserved only if extra drafting quality is needed |
| **`llama3.2:3b`** | 3B | 6.47 t/s | ~2× slower generation on DDR3; up to `33.3%` zero-shot pass | Rejected (DDR3 memory bandwidth bottleneck) |

> **Why QLoRA was required:** Zero-shot models retain Portuguese diacritics (*"saúde"* instead of *"saude"*) and fail to follow long system prompts consistently (`<= 33.3%` strict pass). Detailed per-case tables are in [`../../test_environment/model_selection_benchmark/README.md`](../../test_environment/model_selection_benchmark/README.md).

---

## 2. QLoRA Fine-Tuning & Export

- **Dataset (`dataset_budget_qwen_1500.jsonl`):** 1,500 ChatML pairs (600 NLU/SQL stem extraction, 600 MTO-PR rules, 300 out-of-scope refusals).
- **Training Setup (Unsloth, Colab T4):** Base `unsloth/Qwen2.5-1.5B-Instruct-bnb-4bit`, LoRA $r = 16$, $\alpha = 32$, dropout $= 0$, 3 epochs, batch size `16`, LR `2e-4`, `paged_adamw_8bit`.
- **Artifact:** Merged and exported to **GGUF `Q4_K_M`** (`940 MiB` on disk) and registered in Ollama as `qwen2.5-budget:1.5b` (`num_ctx=2048`, `num_thread=8`, `temperature=0.0`).

---

## 3. Post-Training Xeon Results (`qwen2.5-budget:1.5b`)

| Metric | Zero-Shot (`qwen2.5:1.5b`) | Fine-Tuned (`qwen2.5-budget:1.5b`) |
| :--- | :---: | :---: |
| **Throughput** | `13.06–13.33 t/s` | **`12.8–13.0 t/s`** |
| **TTFT Latency** | `462.6–1,558 ms` | **`380–750 ms`** |
| **Resident RAM (Ollama)** | `~1.6 GB` | **`~1.21–1.8 GiB`** |
| **SQL Stem Extraction** | `39.4%` (`json` 14 cases) | **`100%`** (on evaluated stem/refusal cases) |
| **Workflow Integration ($H_{\text{rate}} = 0$)** | `7.1%–33.3%` strict pass | **`17/17`** live Expense Nature suite (with pre-SLM router + grounding guard) |
