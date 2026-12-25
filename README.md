# Ui

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 19.2.19.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Karma](https://karma-runner.github.io) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
# SageScript UI — Assistant Agent Reference (`README.md`)

> **Purpose:** Technical handoff document for an AI coding assistant working on the **SageScript** Angular frontend (`https://www.sage-ai.com/`).
> **Important Grounding Rule:** Only details explicitly present in the current codebase/conversation are documented as confirmed; all backend API endpoints, request/response payloads, and exact file paths are marked as **inferred / to-be-verified from source files** so the agent does not invent contracts.

---

## 1. Architecture & Routing Overview

SageScript is an **Angular standalone-component** application split into:
1. **Public / SEO Surface** (landing page + dynamic blog/resource articles, designed to pair with router fragments and SEO metadata/sitemaps).
2. **Application Shell** (`TestAutomationShellComponent`, intended for `/app` or authenticated/workspace views), containing the portfolio sidebar, project tree, multi-step test generation workflow, review/validation, and export/deploy views.

### Known Route Concepts (from UI & SEO discussions)
- `/` — Public landing page (`LandingPageComponent`)
- `/resources/:slug` — Dynamic blog article view (`BlogArticleComponent`)
- `/app` — Application shell (`TestAutomationShellComponent`)
- Optional/planned SEO or anchor targets: `#capabilities`, `#features`, `#team` (About), `#faq`, `#resources`

> **Known Layout Pitfall (Resolved in discussion, verify in repo):** Nesting `<app-landing-page>` *inside* `TestAutomationShellComponent` while both render `<header>` causes overlapping headers. Keep public routes (`/` and `/resources/:slug`) outside the shell's authenticated header/sidebar layout.

---

## 2. Theme & Styling System

- **Theme Toggle Mechanism:** Driven by `ThemeService` (injected via `inject(ThemeService)`), toggling dark/light state (e.g., `theme.isDarkTheme()` and `theme.toggleTheme()`).
- **Root Class Binding:** Toggles `.dark` on the root wrapper (`[ngClass]="theme.isDarkTheme() ? 'dark' : ''"`).
- **Design Tokens / Utility Conventions (Tailwind + SCSS):**
  - Surfaces: `bg-bg-primary`, `bg-bg-secondary`
  - Borders: `border-border-default`
  - Text: `text-text-default`
  - Accent / Highlight: `highlight` (purple/violet accent in UI; `#ffe600` gold/yellow also referenced in prior UI notes — verify exact CSS variables in `styles.scss` / Tailwind config)
  - Typography: `font-inter`, heavy display weights (`font-black`, tight tracking)
- **Dynamic HTML Caveat:** Content injected with `[innerHTML]` (such as blog articles) is subject to Angular sanitization and view encapsulation; scope overrides via `DomSanitizer` and intentional styles (avoiding unverified assumptions about global SCSS variables).

---

## 3. Component Inventory & Responsibilities

### 3.1 Public & SEO Components
| Component | Selector | Role & Key Inputs/Outputs/State | Notes / Caveats |
| :--- | :--- | :--- | :--- |
| **Landing Page** | `app-landing-page` | Hero, walkthrough `<video>`, capabilities grid, alternating feature showcase, benefits grid, team section, demo CTA, FAQ accordion, footer, and resources/blog cards. Outputs: `getStarted`, `tryDemo`. | Uses `IntersectionObserver` on `.reveal` elements (check scroll root if shell container differs). |
| **Blog Article** | `app-blog-article` | Dynamic article reader keyed by route `:slug`. Updates `<title>` and meta tags, tracks reading progress, renders sanitized article HTML. | Needs theme wrapper, navigation back to `/` / `#resources`, and `sitemap.xml` sync for published slugs. |

### 3.2 App Shell & Workspace Components
| Component | Selector / Reference | Role | Notes |
| :--- | :--- | :--- | :--- |
| **Test Automation Shell** | `app-test-automation-shell` | Top bar (logo, demo progress ring `X/10 Jobs`, theme toggle, user menu/logout), left sidebar (Portfolio nav, Admin Console for `admin` role, project tree), main workspace. | Uses `currentView` signal (`landing`, `onboarding`, `login`, `dashboard`, `project-view`, `new-generation`, `scheduled-jobs`, `admin`, `review`, `export`) and `isLocked()` paywall modal. |
| **Sidebar Projects** | `app-sidebar-projects` | Hierarchical project/folder tree (`projects`, `toggle`, `onSelect`, `onCreateRequest`). | Supports nested modules/folders (e.g., project -> sub-folders). |
| **Project Modal** | `app-project-model` | Creates new projects/sub-folders (`flatProjects`, `onClose`, `onCreate`). | — |
| **Dashboard** | `app-dashbord` | Summary metrics, recent jobs history, quick navigation to generation/jobs/projects. | Note typo in selector (`app-dashbord`). |
| **Project View** | `app-project-view` | Project-level details and story navigation (`projectId`, `navigateToStories`). | — |
| **Progress Stepper** | `app-progress-stepper` | Multi-step indicator for generation flow (`currentStep`). | — |
| **Input Requirements** | `app-input-requirements` | Bulk user story / acceptance criteria entry, framework & test type selection (`projects`, `generationSuccess`, `onCreateNewProject`). | — |
| **Generation Status** | `app-generation-status` | Live job status, agent trace/review handoff (`result`, `reviewAndEdit`, `regenerate`, `goBack`). | — |
| **Scheduled Jobs** | `app-scheduled-jobs` | Job queue, progress, agent status modal trigger, review handoff (`onReview`). | — |
| **Review & Validate** | `app-review-validate` | Drill-down into stories/test cases, feedback, toggle modes (Functional/API/DB in product flow), export handoff. | — |
| **Export & Deploy** | `app-export-deploy` | Generation summary, Jira placeholder, and workflow navigation (`storyId`, `jobId`, `goBack`, `startNew`). | Downloadable bundles are no longer available. |
| **Unit Test Input** | `app-unit-test-input` | Unit test generation view (currently disabled/gated in shell toggle). | — |
| **Admin Dashboard** | `app-admin-dashboard` | Admin management console. | — |
| **Onboarding / Login / Toaster** | `app-onboarding`, `app-login`, `app-toaster` | Auth flow, demo onboarding, toast notifications. | — |

---

## 4. Endpoints, Request & Response Payload Contracts

> **Status: Not yet verified in this thread.** No backend controller/OpenAPI spec or HTTP interceptor files were provided in the conversation. Do **not** assume exact URLs, auth headers, or field names without inspecting the Angular `HttpClient` services and backend routes.

### Recommended Documentation Template (Populate from Repo Services)
For every endpoint in `src/app/core/services/*.service.ts`, record:

| Area | Method & Path (Verify) | Auth | Request Payload (Schema) | Response Payload (Schema) |
| :--- | :--- | :--- | :--- | :--- |
| Auth / Session | `POST /auth/...` *(TBD)* | Public / Bearer | `{ email, password }` *(TBD)* | `{ token, user, tenants }` *(TBD)* |
| Projects Tree | `GET /projects` *(TBD)* | Bearer | Query/tenant params *(TBD)* | `ProjectNode[]` *(TBD)* |
| Create Project | `POST /projects` *(TBD)* | Bearer | `{ name, parentId? }` *(TBD)* | `{ id, name, parentId }` *(TBD)* |
| Bulk Generation | `POST /jobs/generate` *(TBD)* | Bearer | `{ projectId, testType, framework, stories[] }` *(TBD)* | `{ jobId, status }` *(TBD)* |
| Job Status / Trace | `GET /jobs/:jobId` *(TBD)* | Bearer | Path `jobId` *(TBD)* | `{ status, progress, agentTrace[] }` *(TBD)* |
| Review / Test Cases | `GET /stories/:storyId/tests` *(TBD)* | Bearer | Path `storyId`, mode filter *(TBD)* | `{ testCases[], scripts }` *(TBD)* |
| Export / Deploy | `POST /jobs/:jobId/export` *(TBD)* | Bearer | `{ target: 'github' \| 'jira', repo? }` *(TBD)* | `{ downloadUrl \| prUrl }` *(TBD)* |

---

## 5. Agent Checklist Before Making Changes
1. Inspect `app.routes.ts`, `app.config.ts`, `angular.json`, and `src/app/core/services/` to confirm actual symbol names and API base URLs.
2. Verify `robots.txt` and `sitemap.xml` stay in sync with public routes (exclude `/app`, auth, and private dashboards).
3. Preserve `ThemeService` dark/light class toggling and avoid introducing duplicate `<header>` bars across public and shell layouts.
