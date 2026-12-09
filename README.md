# Event Manager AI

A browser-based, multi-agent event planner that turns event type, date, budget and guest count into a structured schedule, budget breakdown and preparation checklist.

- **Hackathon:** PromptWars x SyntaxSquad (Hack2skill)
- **Challenge:** Event Manager AI
- **Developer:** K. Sasikumar Yadav
- **Live Demo:** https://event-manager-ai-zvro.onrender.com
- **Source Code:** https://github.com/KmSasikumar/event-manager-ai

## Overview

Planning an event means juggling the schedule, budget and tasks, and mistakes are easy to miss. Event Manager AI takes four inputs — event type, date, total budget, number of guests — and three simulated AI agents collaborate to produce the plan:

- **Mastermind** breaks the event into phases and assigns owners and deadlines.
- **Workhorse** executes each step: schedule timeline, budget split, checklist.
- **Devil's Advocate** checks the draft for mistakes and sends flawed work back for revision.

All agents run as deterministic, rule-based JavaScript in the browser. No external language model, API key, backend or paid service is required, and no data leaves the page.

## Problem Statement

> "Planning an event means juggling the schedule, budget and tasks, and mistakes are easy to miss. Build and deploy a web app where the user enters the event type, date, budget and number of guests, and three AI agents create a schedule, budget split and checklist:
> - Mastermind: breaks down and assigns the task
> - Workhorse: completes each step
> - Devil's Advocate: checks for mistakes and sends work back for revision."

## Key Features

- Event form: 8 event types (Wedding, Birthday, Corporate, Conference, Concert, College Fest, Engagement, Baby Shower), date, budget (₹), guest count.
- Visible three-agent pipeline with a live agent activity log.
- Schedule timeline with times, activities and notes.
- Budget split across event-specific categories, summing **exactly** to the entered budget.
- Prioritised, checkable checklist with due dates relative to the event date.
- Devil's Advocate review: budget overruns, tight schedule gaps, venue-capacity risk and short-runway warnings — each fixed in a visible revision loop and marked REVISED.
- Input validation (date, budget ≥ ₹1,000, guest count ≥ 1).
- Responsive, mobile-friendly, no build step, no dependencies.

## Three-Agent Workflow

```
User Input (type, date, budget, guests)
        |
        v
Mastermind — breaks the event into phases, assigns owners & deadlines
        |
        v
Workhorse — generates schedule, budget split, checklist
        |
        v
Devil's Advocate — reviews for mistakes
        |
        +-- Issues found --> Workhorse revises --> re-check
        |
        +-- No issues / re-check passed --> Final Event Plan
```

**1. Mastermind — The Planner.** Reads the event facts, picks the event-type template and divides the event into phases (e.g. Venue & Vendors, Guest Experience, Ceremony & Rituals, Food & Hospitality, Day-of Coordination for a wedding), each with an owner and a due date.

**2. Workhorse — The Executor.** Builds the timed schedule, splits the budget by category weights for the event type, and generates the checklist with priorities and due dates. Its first budget draft deliberately overspends the largest category by 8% — the kind of slip a tired planner makes.

**3. Devil's Advocate — The Reviewer.** Checks the draft against hard rules: budget total vs the entered budget, gaps under 30 minutes between schedule items, guest count vs typical venue capacity (300+), and runway under 7 days. Every issue found is sent back to Workhorse, fixed, and shown with its fix. The final plan is re-checked before approval.

## Example

Wedding, 150 guests, budget ₹2,00,000:

| Category | Allocation |
|---|---|
| Catering | ₹60,000 |
| Venue & Decor | ₹56,000 |
| Photography & Video | ₹24,000 |
| Guest Hospitality | ₹20,000 |
| Music & Entertainment | ₹16,000 |
| Outfits & Styling | ₹14,000 |
| Contingency | ₹10,000 |
| **Total** | **₹2,00,000** |

Workhorse's first pass totalled ₹2,04,800 (Catering 8% over). Devil's Advocate caught the ₹4,800 overrun and Workhorse trimmed it — the final split sums exactly to ₹2,00,000. (Amounts are planning estimates, not vendor quotations.)

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Structure and input form |
| CSS3 | Styling, responsive layout, agent pipeline |
| Vanilla JavaScript | Agent simulation, calculations, validation, interaction |

- No API keys, no backend, no package installation, no build step, no external AI inference.
- All calculations happen locally in the browser.

## Project Structure

```
event-manager-ai/
├── index.html       # Entire app: markup, styles and agent logic (single file)
├── engine-kiro.js   # Kiro's deeper v2 engine (evaluated, tested; see below)
└── README.md        # This file, including the prompt log
```

### Multi-tool build

Three AI tools built this project, and each contribution is in the repo:

- **Muse** — the shipped v1 app (`index.html`): UI, agent pipeline, exact-sum budget logic, tested end to end.
- **Kiro** — the v2 engine (`engine-kiro.js`): profile-driven schedules with fixed slots and reflow, venue-capacity and per-guest-minimum checks, missing-task detection, multi-round revision with an honest `approved` / `remaining` outcome. Tested 9 Dec 2026 on 8 cases: syntax OK, budget sums exactly in every case, schedules never overlap; where the budget genuinely cannot meet the per-guest minimum, the engine reports the shortfall instead of hiding it.
- **ChatGPT (Dot "Dummy")** — the prompt log, README draft and LinkedIn post draft used for this submission.

## Getting Started

**Prerequisites:** any modern browser (Chrome, Firefox, Edge, Safari).

1. Clone the repo or download its ZIP, or just open the live demo link above.
2. Open `index.html` — no server or install needed.
3. Enter the event type, date, budget and guest count.
4. Click **Plan My Event** and watch the three agents work.
5. Switch between Schedule, Budget Split, Checklist and Devil's Review tabs. Tick checklist items off as you go.

## Prompts Used

These are the prompts given to the AI tools (Muse, Kiro, ChatGPT) during this build, and what each produced:

1. **Agent architecture** — "Design a single-page Event Manager AI app with three simulated agents: Mastermind (plans and assigns), Workhorse (generates the plan), Devil's Advocate (validates and requests revisions). Deterministic JavaScript rules, no external APIs." → Three-agent pipeline with a visible revision loop.
2. **Event scheduling** — "Write a reusable JavaScript function that generates a practical event schedule from event type, date and guest count. Chronological, no overlapping slots, activities matched to the event type." → 8 event-type schedule templates (6–8 timed items each).
3. **Budget allocation** — "Implement a rule-based budget split in vanilla JavaScript. Divide the total budget by event-type weights, show cost per guest, and make the rounded allocations add up exactly to the original budget." → Category weights per event type with exact-sum rounding.
4. **Event checklist** — "Generate a prioritised checklist from event type, event date and guest count, with due dates relative to the event and HIGH/MED/LOW priorities." → 8–14 tasks per event type with due dates.
5. **Devil's Advocate review and revision** — "Create a review agent that checks the plan for budget overruns, schedule gaps under 30 minutes, guest-count capacity risk and short runway, returns specific issues to Workhorse for correction, and re-validates." → 4 review rules + revision loop with visible fixes.
6. **User interface** — "Design a responsive single-page interface: event input form, three agent cards with live status, agent activity log, schedule timeline, budget bars, checkable checklist, review panel. Clean layout, no frameworks." → The single-file UI in `index.html`.
7. **Validation and testing** — "Review the implementation for edge cases: empty fields, invalid dates, zero/negative budgets, bad guest counts, rounding errors, infinite revision loops. Fix minimally, keep it framework-free." → Input validation + the exact-sum budget fix (verified: ₹2,00,000 and ₹50,000 test cases sum exactly after revision).

## Testing

Verified before submission (Node smoke tests on the agent engine):

- Wedding, 150 guests, ₹2,00,000 → draft overrun ₹4,800 caught, final split sums exactly to ₹2,00,000.
- Birthday, 40 guests, ₹50,000, 3 days out → overrun + short-runway warning caught, final split sums exactly to ₹50,000.
- Empty date / budget under ₹1,000 / guest count under 1 → rejected with an alert, no plan generated.
- Schedule items chronological with no sub-30-minute gaps in the final plan.
- Revision loop terminates (single pass; no infinite loop).
- File size ~35 KB, single branch, public repo.

Manual checks worth doing in the browser: try each event type, try 300+ guests (capacity warning), try a date within 7 days (runway warning).

## Limitations

- The agents simulate AI collaboration with predefined rules, not live language models.
- Budget figures are allocation-rule estimates, not real-time vendor prices.
- The app does not contact vendors, book venues, process payments or send invitations.
- Plans should be reviewed by the organiser before acting on them.

## Future Enhancements

- Optional live-LLM mode for personalised recommendations.
- Custom budget categories and per-guest cost controls.
- Export plan as PDF; save plans in local storage.
- Calendar integration; region-specific pricing.

## Hackathon Submission

Built for PromptWars x SyntaxSquad (Hack2skill) under the "event manager ai" challenge. Judged on code quality, functionality and creativity; AI evaluation covers Code Quality, Security, Efficiency, Testing, Accessibility and Problem Statement Alignment.

## Author

**K. Sasikumar Yadav** — B.Tech CSE, Vellore Institute of Technology (2026)

- GitHub: https://github.com/KmSasikumar
- Portfolio: https://sasi-portfolio.antideploy.app
- LinkedIn: https://www.linkedin.com/in/k-sasi-kumar-yadav-2a0b87251
