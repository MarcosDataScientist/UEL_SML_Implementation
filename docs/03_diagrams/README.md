# 📐 03 — Architecture & Workflow Diagrams

Editable vector sources for the project diagrams:

| File | Format | Contents |
| :--- | :---: | :--- |
| [**`diagrama.excalidraw`**](diagrama.excalidraw) | Excalidraw | Early 5-block design board (context overflow, `K-Medoids` $k=4$, sequence diagram, 384-d MiniLM notebook exploration, and n8n session memory layout; final production uses lexical Jaccard K-Medoids on 8 GB or `qwen3-embedding:0.6b` 1024-d when `pgvector` is enabled). |
| [**`system_architecture.drawio`**](system_architecture.drawio) | Draw.io | High-level 3-layer system topology (`User` $\rightarrow$ `n8n` $\rightarrow$ `CPU SLM & PostgreSQL`). |
| [**`slm_n8n_budget_architecture.drawio`**](slm_n8n_budget_architecture.drawio) | Draw.io | Detailed 5-swimlane architecture diagram. |

Open `.excalidraw` in [excalidraw.com](https://excalidraw.com) and `.drawio` in [app.diagrams.net](https://app.diagrams.net) (or with their respective VS Code extensions).
