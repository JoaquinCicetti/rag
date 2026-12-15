---
layout: home
hero:
  name: rag
  text: A hand-built RAG
  tagline: Every piece is implemented without frameworks, measured, and the decision and discarded alternatives are documented.
  actions:
    - theme: brand
      text: View the roadmap
      link: /ROADMAP
    - theme: alt
      text: Start with step 1
      link: /steps/01-mvp
features:
  - title: Step by step
    details: Eleven steps, from the minimal pipeline to a multi-tenant platform. Each has its own page with objective, options, decisions, and outcome.
    link: /ROADMAP
  - title: Measured
    details: No retrieval change is accepted without a number. The experiment log records every experiment, including those that didn't improve anything.
    link: /experiments
  - title: Interactive
    details: Pages run the project's actual code in the browser. Move a control and see how the result changes.
    link: /steps/02-ingestion-chunking
---

## How to read this documentation

Each step page answers four questions, in this order:

1. **Objective.** What problem is solved and why now.
2. **Options.** What alternatives existed and what each costs.
3. **Decisions.** Which was chosen and the reason.
4. **Outcome.** The numbers, and what remains open.

Steps are not done in strict order. Retrieval evaluation (step 7) was brought forward, ahead of step 3, because without it there is no way to know if one search is better than another.
