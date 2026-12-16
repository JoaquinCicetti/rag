# Step 9 (partial): choose the model

Objective: answer faster on a small server without giving up the local model. The admin decides which models are offered and which one answers by default; a visitor picks one of those for each question. Embeddings are a separate choice, made in [the embeddings step](./09-embeddings.md).

## Options

**Where a faster model comes from.**

| Option | Pros | Cons |
| --- | --- | --- |
| A smaller local model | No key, nothing leaves the server | Worse answers, still slow on a CPU host |
| Anthropic | Strong answers, already implemented | Paid for every question |
| OpenRouter | One OpenAI-style API for many models, several of them free (`…:free`) | Free models are rate limited and change over time; the question and the passages leave the server |

OpenRouter, next to the other two. `LLM_PROVIDER` still defaults to `ollama`, so nothing changes until a key is set.

**Who chooses the model.**

| Option | Pros | Cons |
| --- | --- | --- |
| Only the env | No new code | Changing it means a redeploy |
| The admin | One place to change it, live | Visitors can't compare models |
| Visitors, from any model | Most flexible | Anyone can spend the server's key on paid models |
| Visitors, from a list the admin keeps | Visitors compare; the admin controls cost | One more page to maintain |

Visitors, from the admin's list. The API refuses any model that is not on it with a 400.

**Where the choice is kept.**

| Option | Pros | Cons |
| --- | --- | --- |
| In memory | Nothing to store | Lost on every restart |
| A JSON file | One small file, readable by hand | Needs a volume in a container |
| Postgres | Shared by several instances | A database for two fields |

A JSON file, `SETTINGS_FILE` (`data/settings/models.json`, `/data/settings/models.json` in the image). With no file, the env model is the default and the only model offered, which is how the app behaved before.

## Decisions

**A model id names its provider.** `provider:model`, split on the first colon, so model names keep their own: `openrouter:meta-llama/llama-3.3-70b-instruct:free`, `ollama:qwen3.5:35b`. `src/generation/models.ts` builds one `LLM` per id and reuses it.

**OpenRouter speaks the OpenAI format.** `OpenRouterLLM` (`src/generation/openrouter.ts`) maps the conversation to `/chat/completions`, tools included, so the paper agent works with free models that support tools. Models that write a tool call as text go through the same inline parser as Ollama.

**The admin picks from the free catalog.** `/admin` lists OpenRouter's models whose prompt and completion both cost 0 and that write only text (music models such as Lyria are free too, and would be useless here), cached for ten minutes, and accepts any other id typed by hand. An OpenRouter model can only be offered when `OPENROUTER_API_KEY` is set.

**Only free OpenRouter models.** Saving the list checks every OpenRouter model against the free catalog and refuses the rest, so a typed id can't start spending money. The real cap is on OpenRouter's side: give the app its own key with a credit limit and no auto top-up.

**Questions per visitor are limited.** Free models allow about 20 requests a minute and 50 a day per account (1000 with $10 of credits), and one script could use that up for everyone. `/ask` takes 5 questions a minute and 50 a day per visitor (`ASK_PER_MINUTE`, `ASK_PER_DAY`), counted in memory by `cf-connecting-ip`, and answers 429 with `retry-after` past that. The counts reset on a restart.

**Visitors are told where the question goes.** With a remote model the page says the question and passages are sent to OpenRouter and the model's provider; some free providers log prompts.

**The API.** `GET /models` lists the offered models and the default. `POST /ask` takes an optional `model`. `GET` and `PUT /admin/models` read and save the list.

## Open

- The limit counts each visitor, not the whole server: many visitors together can still use up the daily quota.
- Free OpenRouter models come and go. A saved model that disappears fails on ask with OpenRouter's error until the admin removes it.
- The quality and speed of each free model against the local one is not measured yet; the evaluation step can compare them.

## Use

```bash
OPENROUTER_API_KEY=sk-or-... ADMIN_PASSWORD=choose-one bun run dev
```

Open `http://localhost:3000/admin`, add models under **Models**, check the default and save. The search page then shows a model picker next to **Ask**.
