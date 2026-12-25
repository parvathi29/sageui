# Angular UI implementation handoff

## Purpose and verified architecture

Recreate the existing Sage Script workspace in the main Angular application and
call this repository's `/api/...` routes as a REST backend. The backend currently
is **FastAPI**, and are defined in `sage_script/main.py`, API
responses are JSON unless noted, and the current UI is static HTML/CSS/JavaScript
under `sage_script/static/`. It does not use Flask `render_template`.

The Angular application should replace only the browser UI. It should not call
the target API directly: Sage's backend connects to the configured MCP server,
loads endpoint documentation from MCP tools or per-server manual definitions,
generates a suite and executes its cases through MCP. The browser only manages
servers, documentation settings, runs and workspace settings.
The embedded `/dummyjson/mcp` route is an MCP protocol endpoint, not an Angular
REST API.

All paths below are relative to the Sage Script backend origin. Use
`Content-Type: application/json` for JSON request bodies. For a same-origin
Angular app, the browser sends the session cookie automatically. If Angular is
hosted on another origin, the backend must be configured for credentialed CORS
and the client must use `withCredentials: true`; do not put session credentials
or MCP auth headers in local storage.

## REST API contract

### Health, login and navigation

| Method and path | Request | Response / behavior |
|---|---|---|
| `GET /api/status` | None | `{ "llm_available": boolean, "model": string, "auth_enabled": boolean }` |
| `POST /api/login` | `{ "username": string, "password": string }` | `{ "ok": true }`; sets the signed, HTTP-only `sage_session` cookie. Bad credentials return `401` with `{ "detail": "Wrong username or password" }`. |
| `POST /api/logout` | None | `{ "ok": true }`; clears the session cookie. |
| `GET /login` | Browser navigation, not JSON | Serves the current login page when auth is enabled and no valid session exists; otherwise redirects to `/`. |
| `GET /guide` | Browser navigation, not JSON | Serves the existing demo workflow page. |

When authentication is enabled, unauthenticated `/api/...` calls (except login
and status) return `401` with `{ "detail": "Not signed in" }`. Redirect the user
to the Angular login route on this response. The UI should not assume login is
enabled: hide sign-out when `auth_enabled` is false. Session duration is
server-configured (12 hours by default); the client must not manage the cookie.

FastAPI validation errors generally return `422` with a `detail` array of
validation issues. Other `HTTPException` errors return `{ "detail": string }`.
Surface these errors in the relevant form/action rather than treating a failed
request as a successful empty result.

### Gemini settings

| Method and path | Request | Response |
|---|---|---|
| `GET /api/settings` | None | `SettingsView` below. |
| `PUT /api/settings` | Partial `{ "gemini_api_key"?: string \| null, "gemini_model"?: string \| null }` | Updated `SettingsView`. Omitted or `null` values are unchanged. Empty/whitespace string clears that UI override. |
| `POST /api/settings/test` | Same optional fields as PUT | `{ "ok": boolean, "message": string }`. Tests the non-empty supplied key/model, or falls back to the currently configured key/model. If there is no key, returns `{ "ok": false, "message": "No key to test. Enter one first." }`. |

```ts
interface SettingsView {
  key_source: "ui" | "environment" | "none";
  key_hint: string; // last four characters when available, otherwise "set" or ""
  model: string;
  model_source: "ui" | "environment";
  default_model: string;
  fallback_models: string[];
}
```

Never expect the API key itself in a GET or PUT response. Saving a blank key
means “keep the current key” in the UI form; to remove a saved UI override,
explicitly send `{ "gemini_api_key": "" }`. Show key source/hint, model and
fallback models. Provide “Test key”, “Save”, and “Remove saved key” actions;
test/save/remove should show pending and success/error states. A key from the
environment may remain active after removing the saved override.

### MCP servers

| Method and path | Request | Response |
|---|---|---|
| `GET /api/servers` | None | `Server[]`. This is sorted with the configured default server first. Stored header values are redacted as `"***"`. |
| `POST /api/servers` | `{ "name": string, "url": string, "headers"?: Record<string,string> }` | `201`, created server object. Use only its `id` for follow-up calls; do not retain or render its returned headers. |
| `GET /api/servers/{sid}/endpoint-config` | None | Saved `EndpointConfig`; absent configuration defaults to `{ "source": "mcp", "service_name": "", "writes_persist": false, "endpoints": [] }`. |
| `PUT /api/servers/{sid}/endpoint-config` | Full `EndpointConfig` | Saved full configuration. `source` is `"mcp"` or `"manual"`. |
| `DELETE /api/servers/{sid}` | None | `204`, no response body. |
| `POST /api/servers/{sid}/check` | None | `ServerCheck` below, including source, readiness and missing tools. A connection/tool failure is returned as `{ "ok": false, "error": string }`; it may still be HTTP 200. Unknown server returns 404. |

```ts
type EndpointSource = "mcp" | "manual";
type EndpointMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface EndpointParameter {
  name: string;
  in: "path" | "query";
  required: boolean;
  schema: Record<string, unknown>; // JSON Schema; examples may be included
  description: string;
}

interface EndpointResponse {
  description: string;
  schema?: Record<string, unknown> | null;
}

interface ManualEndpoint {
  method: EndpointMethod;
  path: string; // relative path beginning with "/", e.g. "/orders/{order_id}"
  summary: string;
  description: string;
  tags: string[];
  operation_id: string;
  tool: string;
  parameters: EndpointParameter[];
  request_body_schema: Record<string, unknown> | null;
  request_body_required: boolean;
  responses: Record<string, EndpointResponse>;
  requires_auth: boolean;
}

interface EndpointConfig {
  source: EndpointSource;
  service_name: string;
  writes_persist: boolean;
  endpoints: ManualEndpoint[];
}
```

Manual paths must have matching required `"path"` parameters for every
`{placeholder}`; path/query parameter names must be unique within their
location, and method/path pairs must be unique. JSON Schema fields are objects.
`writes_persist` describes API behavior only; it does not block calls. Manual
tests still execute through MCP `invoke_endpoint`.

```ts
interface Server {
  id: string;
  name: string;
  url: string;
  headers: Record<string, string>; // GET is redacted
  created_at: string; // ISO timestamp
}

interface McpTool {
  name: string;
  description: string; // first line only
  read_only: boolean;
}

interface ServerCheck {
  ok: boolean; // true only when required MCP tools are present
  source: EndpointSource;
  configuration_ready: boolean;
  tools: McpTool[];
  missing_tools: string[];
  service: Record<string, unknown>; // service metadata for the selected source
  endpoints: Array<Record<string, unknown>>; // definitions exposed by the selected source
  error?: string;
}
```

The optional auth-header form in the existing UI accepts a header value and
sends it as `{ "Authorization": "<entered value>" }`. The backend stores
headers for server-to-MCP requests; do not expose stored secrets in server
cards. `POST /api/servers` returns the new ID along with the created server
object, which may include the supplied headers; extract only `id`, then load
`GET /api/servers/{sid}/endpoint-config`.

On check, show connecting/error/connected states, the selected source,
`configuration_ready`, service name/version, endpoint and tool counts, missing
required tools and endpoint names. MCP-doc mode needs `list_endpoints`,
`get_endpoint_docs`, and `invoke_endpoint`; manual mode needs only
`invoke_endpoint`. Render tools as read-only or read/write based on
`read_only`. In manual mode, warn that `writes_persist` is documentation only.

### Runs

| Method and path | Request | Response |
|---|---|---|
| `GET /api/runs` | None | `RunListItem[]`, newest first, maximum 50. |
| `POST /api/runs` | `{ "server_id": string, "mode"?: "agent" \| "rules", "instructions"?: string, "max_tests"?: number }` | `202`, newly created run in `queued` state. Defaults: `mode: "agent"`, empty instructions, `max_tests: 15`; `max_tests` must be 1–60. Agent mode without a configured key returns 400 with a message directing the user to settings or rule-based mode. |
| `GET /api/runs/{rid}` | None | Full `RunDetail`, including current progress and any partial results. |
| `DELETE /api/runs/{rid}` | None | `204`, no response body. |
| `POST /api/runs/{rid}/stop` | None | `{ "stopping": true }` when stopping, otherwise `{ "stopping": false, "status": string }`. Executed test results are retained. |
| `POST /api/runs/{rid}/rerun` | None | `202`, creates a new run reusing the existing suite without regenerating it. Returns 400 if the source run has no suite. New run mode is `"rerun"`. |
| `GET /api/runs/{rid}/script` | None | Plain-text pytest script attachment (`test_sage_{rid}.py`), if one is available on the detail object. |

```ts
type RunMode = "agent" | "rules" | "rerun";
type RunStatus =
  | "queued" | "connecting" | "pulling_docs" | "generating" | "executing"
  | "completed" | "stopped" | "failed";

interface RunListItem {
  id: string;
  server_name: string;
  mode: RunMode;
  instructions: string;
  status: RunStatus;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  summary: RunSummary | null;
}

interface RunDetail extends RunListItem {
  server_id: string;
  server_url: string;
  progress: Array<{ at: string; message: string }>;
  docs: ApiDocs | null;
  suite: TestSuite | null;
  results: TestResult[] | null;
  trace: Array<Record<string, unknown>> | null;
  script: string | null;
}

interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  errors: number;
  avg_ms: number;
  variables: Record<string, string | number | boolean>;
}
```

`GET /api/runs` intentionally contains only list fields (no `server_url`,
`progress`, `suite`, `results`, `docs`, `trace`, or `script`). Fetch the detail
route for the selected run. A run progresses through `queued`,
`connecting`, `pulling_docs`, `generating`, and `executing`; reruns reuse
the suite/docs and skip the generating stages. `completed`, `stopped`, and
`failed` are terminal. Poll the selected detail while its status is one of the
first five states (the existing UI uses 1.5 seconds), and refresh the run list
so status/summary badges stay current. Stop polling on terminal status or when
the selected run changes.

The run detail schema is nullable/incomplete during execution: docs appear
after pull, suite and script after generation, results can accumulate during
execution and when stopped, summary is generally available at completion or
when at least one test was retained on stop. Render progressive empty/loading
states; do not interpret a missing result as a failed test. Run failures have
`error` and a progress log; stopped runs can include partial results.

```ts
interface ApiDocs {
  service: Record<string, unknown>;
  endpoints: Array<Record<string, unknown>>;
  endpoint_docs: Array<Record<string, unknown>>;
}

interface TestSuite {
  title: string;
  summary: string;
  test_cases: TestCase[];
}

interface TestCase {
  id: string;
  name: string;
  description: string;
  category: "positive" | "negative" | "edge" | "security" | "contract";
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string; // may contain {{variable}} placeholders
  query_json?: string | null;
  body_json?: string | null;
  use_auth: boolean;
  assertions: Assertion[];
  extract: Array<{ var: string; path: string }>;
}

interface Assertion {
  type:
    | "status_code" | "status_in" | "json_path_exists" | "json_path_equals"
    | "json_path_type" | "array_length_max" | "array_length_min"
    | "all_items_equal" | "body_contains" | "max_response_ms";
  path?: string | null;
  expected?: string | null;
}

interface TestResult {
  id: string;
  name: string;
  category: TestCase["category"];
  description: string;
  request: {
    method: TestCase["method"];
    path: string;
    query: Record<string, unknown>;
    body: unknown;
    use_auth: boolean;
  };
  status: "passed" | "failed" | "error";
  error: string | null;
  assertions: Array<Assertion & { passed: boolean; detail: string }>;
  response: {
    status_code: number;
    headers: Record<string, string>;
    body: unknown;
    elapsed_ms: number;
  } | null;
  operation?: string | null; // MCP endpoint tool name, when matched
}
```

`query_json` and `body_json` in suite test cases are JSON encoded as strings;
the executed result request has parsed `query` and `body`. Assertion `expected`
is a string interpreted according to assertion type (often a JSON literal).
Display each assertion's pass/fail, type, path, expected, and detail. Requests
and response bodies should be shown as formatted JSON/text, not assumed to be
objects. A transport/unresolved-variable error has `status: "error"` and may
have `response: null`; an HTTP response with failed assertions is
`status: "failed"` but still has its response. Exclude secrets from the UI;
summary variables may already mask values whose variable name suggests token,
secret, or password.

## Angular screen/component behavior

Implement a workspace page that preserves the current three-step hierarchy:

1. **Workspace header**
   - Sage Script branding, Workspace navigation, external/new-tab Demo guide
     link (`/guide`), Gemini readiness pill, Settings action and (only when
     auth is enabled) Sign out.
   - Readiness pill uses `/api/status`: show model when ready; otherwise show
     that no Gemini key is set and rule-based mode is available.
   - Four KPI cards: MCP server count, run count, total tests executed across
     listed runs with summaries, and overall pass rate across those tests.
2. **Left sidebar**
   - **Connect an MCP server:** server list (name, URL), Check and Remove
     actions, expandable Add form (name, MCP URL, optional Authorization
     header), per-server MCP-provided/manual documentation configuration, and a
     check-result panel. The manual editor supports endpoint CRUD, method/path,
     descriptions, auth requirement, path/query parameters, request and
     response JSON Schemas (including examples), service name and
     `writes_persist`. Save the full configuration and run Check afterward.
   - **Generate & run tests:** target server select; Gemini agent / Rule-based
     choice; optional instructions textarea; preset focus chips; max test
     cases (1–60, default 15); submit button and inline errors/pending state.
     Block a manual-mode run with no endpoints. If manual definitions include
     any non-GET method, ask for confirmation before submitting the unchanged
     `POST /api/runs` request; that POST starts execution, and confirmation
     must explain that `writes_persist` does not prevent calls.
     Disable/avoid agent selection when `/api/status.llm_available` is false
     and default to rules in that case, matching current UI behavior.
3. **Main content**
   - **Run history:** selectable rows with created time, server, mode,
     instructions, status, progress/pass bar, and passed/total. Include manual
     refresh and useful empty state.
   - **Selected run detail:** suite title (or run ID), server/mode/time,
     workflow pipeline, pass-rate donut, passed/failed/error/average-latency
     tiles, case-category counts, progress/failure/stopped messaging, then
     Results, Test suite, Script, Agent trace, and API docs tabs.
   - Results tab filters all/passed/failed/error and expands each test row to
     show description, assertions, MCP operation name, request (method/path/
     query/body/auth setting), response status/latency/body, and errors.
   - Test suite tab shows summary and expandable test cases. Script tab shows
     source and download link. Agent trace tab shows trace entries; explain
     that rules/rerun runs have no agent trace. API docs tab shows service
     metadata and expandable per-endpoint docs.
   - Actions: Stop while a run is running; Re-run suite when a suite exists and
     run is not active; Download pytest when script exists; Delete with
     confirmation.
4. **Settings dialog**
   - API key password field (never prefill), current key source/hint, model
     field, fallback model list, Test key, Save, Remove saved key, close on
     explicit close/backdrop/Escape. Keep and report errors in the dialog.
5. **Login screen**
   - Only needed if auth is enabled. Submit credentials to `/api/login`; after
     success navigate to a safe same-origin `next` URL if supplied, else `/`.
     On `401` from another API call, navigate here and preserve intended route.

Use the existing design as visual guidance: dark indigo/teal gradient header,
light/dark system theme, white/surface cards, purple/blue/teal accents,
pass/fail/warning color coding, rounded controls, compact monospace JSON and
endpoint paths, responsive two-column desktop layout that stacks on narrow
screens. Keep accessible labels, keyboard-operable controls, visible focus,
semantic headings, and announced loading/error states.

## Suggested Angular API/service boundaries

- `ApiClient` or feature-specific services for status/auth, settings, servers,
  and runs. Use typed DTOs corresponding to the interfaces above.
- `WorkspacePage` coordinates initial loading and selected run; `ServerPanel`,
  `RunForm`, `RunHistory`, `RunDetail`, `SettingsDialog`, and `LoginPage` are
  natural component boundaries.
- On initial workspace load, fetch status, servers and run list; select the
  newest run if present. After create/rerun, refresh the list and select the
  returned run ID.
- After create/delete server, refresh the server list and run-form options.
  After check, show check details even when `ok` is false.
- After stop, refresh the run detail; the run may still be stopping, so keep
  polling while status is active. Preserve any partial results returned.
- After run deletion, clear selection if it was selected, then refresh list and
  KPIs.
- Handle `204` as an empty response, and treat script download as text/blob
  rather than JSON.
- Encode IDs in path segments and avoid interpolating untrusted response text
  into HTML. Render JSON through safe text/preformatted views.

## Source references

- API routes and request schemas: `sage_script/main.py`
- Run/test DTOs: `sage_script/models.py`, `sage_script/runner.py`
- Settings behavior: `sage_script/settings.py`
- Persistence and run/list response fields: `sage_script/db.py`
- Session cookie and 401 middleware behavior: `sage_script/auth.py`
- Existing screen structure: `sage_script/static/index.html`
- Existing interactions and polling: `sage_script/static/app.js`
- Existing visual tokens and responsive styles: `sage_script/static/styles.css`
- Product overview and MCP contract: `README.md`
