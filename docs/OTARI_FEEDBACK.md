# Mozilla Otari Feedback & Integration Notes (AidMesh)

> Drafted for the **Cognizant Open Agentic Web Challenge** Devpost submission. Update the *Live Credit Run Observations* section right after running your live Otari API key in **AI & Otari -> Test Otari Endpoint**.

---

## 1. Integration Architecture in AidMesh
- **Default Endpoint:** `https://api.otari.ai/api/v1` (configured declaratively inside `origin-a-concierge/agent-manifest.json` under `llm_router`)
- **Supported Routes Used Client-Side:**
  - `GET /models` — live connection health probe inside the AI Settings drawer
  - `POST /chat/completions` — OpenAI-compatible reasoning for `website_parse_intent` (natural-language slot extraction) and `match_synthesizer` / `website_answer_followup` (guidance & Q&A)
- **Model Namespacing:** Supports `provider:model` syntax (default `openai:gpt-4o-mini`, with 1-click presets for `anthropic:claude-3-5-sonnet` and `meta-llama/Llama-3.1-8B-Instruct`).
- **Privacy Architecture (`sly_data` + Zero PII Guarantee):**
  - The visitor's Otari key stays strictly in browser `sessionStorage` and clears automatically on tab close.
  - Inline emails, phones, SSNs, and names are stripped locally by `quarantineInlinePii()` + `assertNoSecrets()` *before* any redacted text reaches `https://api.otari.ai/api/v1`.
  - Match synthesis prompts contain ONLY anonymous city/need tags and public peer clinic/shelter records—zero user PII ever leaves the browser tab.

---

## 2. Strengths Observed During Development
1. **Clean OpenAI-Compatible Contract Across Providers:** Using standard `/chat/completions` plus `provider:model` routing allowed AidMesh to stay 100% static ES modules with zero vendor SDK bloat.
2. **Smooth Graceful Degradation (Zero-Key + BYOK Pair):** Combining deterministic local fallbacks when no `otari_key` is present with live Otari inference when supplied makes Open Agentic Web demos instant for judges while showcasing real model flexibility.

---

## 3. Constructive Suggestions & Live Browser Friction Notes
1. **Explicit CORS Guidance for Pure-Browser BYOK Apps:** Pure static browser agents calling `https://api.otari.ai/api/v1` directly from origin domains rely on permissive CORS preflight (`Access-Control-Allow-Headers: Authorization, Content-Type` and `Access-Control-Allow-Origin`). Surfacing a clear CORS / browser-BYOK quickstart snippet in Otari docs helps pure static Open Agentic Web developers adopt Otari immediately.
2. **Scoped Short-Lived Browser Tokens:** Allowing creators or visitors to mint low-spend, origin-bound, short-TTL session keys directly makes browser-side `sessionStorage` BYOK even safer for public civic tools.

---

## 4. Live Credit Run Observations *(fill in after live test in Segment 6)*
- **Date Tested:** `<YYYY-MM-DD>`
- **Origin URL Tested:** `<https://...>`
- **Models Verified via `/models` & `/chat/completions`:** `<e.g. openai:gpt-4o-mini>`
- **Observed Latency (`website_parse_intent` / `synthesizeMatches`):** `<e.g. 640ms>`
