# BriefReady – Project Brief Analyzer

**BriefReady** is an offline-capable, deterministic web application that turns unstructured or incomplete client requests into structured, editable, evidence-backed project briefs.

> **Core Principle:** Never invent requirements or present assumptions as confirmed client instructions. Every automatically extracted item preserves its original source sentence and exact character offsets.

---

## Features

- **Deterministic Rule-Based Parsing Engine (`js/parser.js`)**
  - Extracts explicit **Confirmed** requirements with exact source sentences and character `startOffset` / `endOffset`.
  - Routes low-confidence, hedged, ambiguous, and negated statements to **Requires Review** instead of guessing or treating negative statements as positive requirements.
  - Detects **Unclear Wording** (e.g., *modern, professional, easy, simple, quickly, ASAP, affordable, user-friendly*, and more), highlights every occurrence inline, explains why clarification is needed, and groups repeated terms distinctly.
  - Checks five baseline project decision categories (**Pages**, **Features**, **Content Owner**, **Deadline**, **Definition of Done**) and marks missing information as `[TBD]`.
  - Detects basic **Contradictions** (polarity conflicts, timeline conflicts, single- vs. multi-page conflicts, static vs. dynamic conflicts, budget vs. complexity conflicts, content ownership conflicts) and preserves both conflicting sentences with offsets.
- **Evidence-Safe Data Model & Persistence (`js/dataModel.js`)**
  - Strictly separates `state.extracted` (immutable extraction output) from `state.manualEdits`.
  - Manual edits, additions, confirmations, and deletions never mutate extracted evidence and never silently re-run the parser.
  - Manually added, edited, or user-confirmed items are never labeled as automatically verified.
  - Re-running the parser happens only when the user clicks **Analyze Request**, refreshing evidence and notifying the user when the original request changed.
  - Automatically saves and restores project state via `localStorage` with graceful error handling.
- **Risk & Completeness Scoring (`js/analyzer.js`)**
  - **Scope Risk:** `min(100, 10V + 8M)` where `V` = distinct unresolved vague terms and `M` = unresolved applicable baseline decisions.
  - **Risk Bands:** `0–29` Low, `30–59` Medium, `60–100` High.
  - **Project Completeness:** Percentage of the 5 baseline categories resolved.
  - Live recalculation as manual clarifications or decisions are saved.
- **Builder View, Client View & Exports (`index.html`, `css/styles.css`, `js/ui.js`, `js/demos.js`)**
  - **Evidence Highlighting:** Click **Highlight Evidence** on any extracted requirement, review item, decision, or contradiction to highlight its exact source sentence in the original request viewer.
  - **Builder View:** Full breakdown of Risk Analysis, Confirmed Requirements (add/edit/delete), Requires Review (confirm into scope or dismiss), Unclear Wording, Missing Decisions (`[TBD]`), Contradictions, Deliverables Checklist, and editable Client Clarification Questions.
  - **Client View:** Generates a polite clarification message with unanswered questions while hiding internal risk formulas and scores.
  - **Exports & Controls:** Copy Full Brief (Markdown), Copy Questions Only, Copy Client Message, Download Brief (`.md`), Reset, Clear Input, Clear Draft, plus 3 built-in demo requests (**Vague Website**, **E-commerce Request**, **App Redesign**).

---

## Architecture

```text
BriefReady/
├── index.html                   # Clean light-themed SaaS dashboard markup
├── css/
│   └── styles.css               # Design system & responsive layout (stacks on mobile)
├── js/
│   ├── parser.js                # Stage 1: Sentence/clause splitter, regex/keyword parser, offsets
│   ├── dataModel.js             # Stage 2: Immutable extracted state vs manualEdits + LocalStorage
│   ├── analyzer.js              # Stage 3: Classification merge, scoring, deliverables, exports
│   ├── demos.js                 # Sample client requests (Vague Website, E-commerce, App Redesign)
│   └── ui.js                    # Stage 4: Safe DOM rendering, evidence highlighting, inline editing
└── tests/
    ├── test-framework.js        # Minimal deterministic assertion runner
    ├── stage1-parser.test.js    # Stage 1 unit tests
    ├── stage1.html
    ├── stage2-datamodel.test.js # Stage 2 unit tests
    ├── stage2.html
    ├── stage3-analyzer.test.js  # Stage 3 unit tests
    ├── stage3.html
    ├── stage5-integration.test.js # Stage 5 DOM + LocalStorage integration tests
    ├── stage5.html
    └── test-runner.html         # Combined browser test hub
```

---

## Technologies Used

- **HTML5** (semantic markup, accessible labels and live regions)
- **CSS3** (CSS custom properties, responsive CSS Grid collapsing on mobile)
- **Vanilla JavaScript** (modular IIFE/UMD namespaces compatible with both `file://` and HTTP static hosting)
- **Browser `localStorage`** (offline draft persistence without backend, login, or external APIs)

---

## Running Locally

No build step, package installation, or backend server is required:

1. Open `index.html` directly in any modern browser (works offline via `file://` or any static host).
2. To inspect the automated test suites in a browser, open `tests/test-runner.html` or the individual stage test HTML files (`tests/stage1.html`, `tests/stage2.html`, `tests/stage3.html`, `tests/stage5.html`).

---

## Limitations

- **English-language, rule-based scope:** Uses deterministic regular expressions and keyword catalogs rather than an LLM. Highly idiosyncratic phrasing or non-English requests outside the catalog may be routed to **Requires Review** or missed instead of guessed.
- **Single-browser persistence:** Drafts are stored in `localStorage` on the local browser profile; clearing site data removes saved drafts.
- **No multi-user sync or backend:** Designed intentionally as an offline, client-side tool.

---

## Actual Testing Results

All four staged test suites were executed in headless Google Chrome against the final codebase (`file://` URLs):

| Stage | Test Suite | Passed / Total | Verified Coverage |
|---|---|---|---|
| Stage 1 | `tests/stage1.html` (`stage1-parser.test.js`) | **10 / 10 Passed** | Explicit requirements & exact offsets, repeated vague expressions grouped distinctly, 5 baseline categories (`ASAP` rejected as deadline), resolved baseline decisions, negation safety (including long negated lists and location qualifiers), contradiction pairs with both offsets, hedged/ambiguous routing to `requires_review`, long multiline/bulleted requests, empty input, and comma-separated vague phrase rejection. |
| Stage 2 | `tests/stage2.html` (`stage2-datamodel.test.js`) | **4 / 4 Passed** | Extracted evidence immutability under manual edits/deletes, no silent parser re-run on edits, `localStorage` save/restore/clear roundtrip, graceful handling of storage exceptions and corrupted JSON. |
| Stage 3 | `tests/stage3.html` (`stage3-analyzer.test.js`) | **5 / 5 Passed** | `min(100, 10V + 8M)` calculation with distinct vague terms, live score recalculation on manual resolution without altering extracted evidence, edited/user-confirmed/manual items never marked `isAutoVerified`, score cap at 100 & Medium boundary, `[TBD]` deliverables & Client View risk hiding. |
| Stage 5 | `tests/stage5.html` (`stage5-integration.test.js`) | **9 / 9 Passed** | Demo population without auto-analysis, E-commerce demo extraction & negation, App Redesign contradiction detection, clicking Highlight Evidence updates `.mark-evidence` span in DOM, manual additions persisted via `localStorage`, Builder/Client view toggle, empty input warning toast, re-analysis notice when original request changes, and full end-to-end review/clarify/decision/contradiction/deliverables/questions/reset workflow. |

Additionally, `index.html` was verified in headless Chrome (`ExitCode=0`, UI initialized cleanly with `Draft ready` and both Builder/Client views mounted). Interactive DevTools MCP visual inspection was not available in the test environment, so visual layout inspection relies on CSS rules and DOM checks rather than an interactive DevTools session.
