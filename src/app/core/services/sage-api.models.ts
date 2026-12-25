export interface SageStatus {
  llm_available: boolean;
  model: string;
  auth_enabled: boolean;
}

export interface SageLoginRequest {
  username: string;
  password: string;
}

export interface SageLoginResponse {
  ok: true;
}

export interface SageSettings {
  key_source: 'ui' | 'environment' | 'none';
  key_hint: string;
  model: string;
  model_source: 'ui' | 'environment';
  default_model: string;
  fallback_models: string[];
}

export interface SageSettingsUpdate {
  gemini_api_key?: string | null;
  gemini_model?: string | null;
}

export interface SageSettingsTestResult {
  ok: boolean;
  message: string;
}

export interface McpServer {
  id: string;
  name: string;
  url: string;
  headers: Record<string, string>;
  created_at: string;
}

export interface McpServerCreate {
  name: string;
  url: string;
  headers?: Record<string, string>;
}

export interface SageCreatedServer {
  id: string;
}

export interface McpTool {
  name: string;
  description: string;
  read_only: boolean;
}

export type EndpointDocumentationSource = 'mcp' | 'manual';
export type ManualEndpointMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ManualEndpointParameter {
  name: string;
  in: 'path' | 'query';
  required: boolean;
  schema: Record<string, unknown>;
  description: string;
}

export interface ManualEndpointResponse {
  description: string;
  schema?: Record<string, unknown> | null;
}

export interface ManualEndpointDefinition {
  method: ManualEndpointMethod;
  path: string;
  summary: string;
  description: string;
  tags: string[];
  operation_id: string;
  tool: string;
  parameters: ManualEndpointParameter[];
  request_body_schema: Record<string, unknown> | null;
  request_body_required: boolean;
  responses: Record<string, ManualEndpointResponse>;
  requires_auth: boolean;
}

export interface ServerEndpointConfig {
  source: EndpointDocumentationSource;
  service_name: string;
  writes_persist: boolean;
  endpoints: ManualEndpointDefinition[];
}

export interface McpServerCheck {
  ok: boolean;
  source: EndpointDocumentationSource;
  configuration_ready: boolean;
  tools: McpTool[];
  missing_tools: string[];
  service: Record<string, unknown>;
  endpoints: Array<Record<string, unknown>>;
  error?: string;
}

export type SageRunMode = 'agent' | 'rules' | 'rerun';
export type SageRunStatus =
  | 'queued'
  | 'connecting'
  | 'pulling_docs'
  | 'generating'
  | 'executing'
  | 'completed'
  | 'stopped'
  | 'failed';

export interface SageRunSummary {
  total: number;
  passed: number;
  failed: number;
  errors: number;
  avg_ms: number;
  variables: Record<string, string | number | boolean>;
}

export interface SageRunListItem {
  id: string;
  server_name: string;
  mode: SageRunMode;
  instructions: string;
  status: SageRunStatus;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  summary: SageRunSummary | null;
}

export interface SageRunCreate {
  server_id: string;
  mode?: 'agent' | 'rules';
  instructions?: string;
  max_tests?: number;
}

export interface SageRunProgress {
  at: string;
  message: string;
}

export interface SageAssertion {
  type:
    | 'status_code'
    | 'status_in'
    | 'json_path_exists'
    | 'json_path_equals'
    | 'json_path_type'
    | 'array_length_max'
    | 'array_length_min'
    | 'all_items_equal'
    | 'body_contains'
    | 'max_response_ms';
  path?: string | null;
  expected?: string | null;
}

export interface SageTestCase {
  id: string;
  name: string;
  description: string;
  category: 'positive' | 'negative' | 'edge' | 'security' | 'contract';
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  query_json?: string | null;
  body_json?: string | null;
  use_auth: boolean;
  assertions: SageAssertion[];
  extract: Array<{ var: string; path: string }>;
}

export interface SageTestSuite {
  title: string;
  summary: string;
  test_cases: SageTestCase[];
}

export interface SageTestResult {
  id: string;
  name: string;
  category: SageTestCase['category'];
  description: string;
  request: {
    method: SageTestCase['method'];
    path: string;
    query: Record<string, unknown>;
    body: unknown;
    use_auth: boolean;
  };
  status: 'passed' | 'failed' | 'error';
  error: string | null;
  assertions: Array<SageAssertion & { passed: boolean; detail: string }>;
  response: {
    status_code: number;
    headers: Record<string, string>;
    body: unknown;
    elapsed_ms: number;
  } | null;
  operation?: string | null;
}

export interface SageApiDocs {
  service: Record<string, unknown>;
  endpoints: Array<Record<string, unknown>>;
  endpoint_docs: Array<Record<string, unknown>>;
}

export interface SageRunDetail extends SageRunListItem {
  server_id: string;
  server_url: string;
  progress: SageRunProgress[];
  docs: SageApiDocs | null;
  suite: SageTestSuite | null;
  results: SageTestResult[] | null;
  trace: Array<Record<string, unknown>> | null;
  script: string | null;
}

export interface SageRunStopResult {
  stopping: boolean;
  status?: string;
}
