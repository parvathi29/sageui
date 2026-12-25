import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription, exhaustMap, takeWhile, timer } from 'rxjs';
import {
  McpServer,
  McpServerCheck,
  EndpointDocumentationSource,
  ManualEndpointDefinition,
  ManualEndpointMethod,
  SageRunCreate,
  SageRunDetail,
  SageRunListItem,
  SageRunStatus,
  SageTestCase,
  SageSettings,
  SageStatus,
  ServerEndpointConfig
} from '../../../core/services/sage-api.models';
import { SageApiService, sageApiErrorMessage } from '../../../core/services/sage-api.service';

type RunDetailTab = 'results' | 'suite' | 'script' | 'trace' | 'docs';
type ResultFilter = 'all' | 'passed' | 'failed' | 'error';

interface ManualParameterDraft {
  name: string;
  location: 'path' | 'query';
  required: boolean;
  description: string;
  schemaJson: string;
}

interface ManualEndpointDraft {
  method: ManualEndpointMethod;
  path: string;
  summary: string;
  description: string;
  tags: string[];
  operation_id: string;
  tool: string;
  parameters: ManualParameterDraft[];
  requestBodySchemaJson: string;
  requestBodyRequired: boolean;
  responsesJson: string;
  requiresAuth: boolean;
}

interface EndpointConfigDraft {
  source: EndpointDocumentationSource;
  service_name: string;
  writes_persist: boolean;
  endpoints: ManualEndpointDraft[];
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Component({
  selector: 'app-api-testing-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="max-w-7xl mx-auto space-y-6 animate-fade-in">
      <header class="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5 rounded-3xl border border-border-default bg-bg-secondary p-6 md:p-8 text-text-default shadow-sm">
        <div>
          <p class="text-[10px] font-black uppercase tracking-[0.3em] text-highlight">Sage Script Workspace</p>
          <h1 class="mt-2 text-3xl md:text-4xl font-black tracking-tight">API Testing</h1>
          <p class="mt-2 text-sm text-gray-500">Manage MCP connections and generate API test suites.</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <a [href]="api.guideUrl" target="_blank" rel="noopener noreferrer"
             class="rounded-xl border border-border-default px-4 py-2.5 text-xs font-bold text-text-default hover:bg-bg-primary">
            Demo guide
          </a>
          <span class="rounded-xl border px-4 py-2.5 text-xs font-bold"
                [ngClass]="status?.llm_available
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'"
                role="status" aria-live="polite">
            <ng-container *ngIf="statusLoading">Checking Gemini…</ng-container>
            <ng-container *ngIf="!statusLoading && status?.llm_available">Gemini ready · {{ status?.model }}</ng-container>
            <ng-container *ngIf="!statusLoading && status && !status.llm_available">No Gemini key · rule-based mode available</ng-container>
            <ng-container *ngIf="!statusLoading && !status && statusError">Status unavailable</ng-container>
          </span>
          <button type="button" (click)="openSettings()"
                  class="rounded-xl border border-border-default px-4 py-2.5 text-xs font-bold text-text-default hover:bg-bg-primary">
            Settings
          </button>
          <button *ngIf="status?.auth_enabled" type="button" (click)="signOut.emit()"
                  class="rounded-xl bg-highlight px-4 py-2.5 text-xs font-black text-white hover:opacity-90">
            Sign out
          </button>
        </div>
      </header>

      <section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Workspace overview">
        <article *ngFor="let metric of overviewMetrics"
                 class="rounded-2xl border border-border-default bg-bg-secondary p-5 shadow-sm">
          <p class="text-[10px] font-black uppercase tracking-widest text-gray-500">{{ metric.label }}</p>
          <p class="mt-2 text-3xl font-black text-text-default" [attr.aria-busy]="metric.loading">
            {{ metric.loading ? '…' : metric.value }}
          </p>
          <p class="mt-1 text-xs text-gray-500">{{ metric.description }}</p>
        </article>
      </section>

      <section class="rounded-2xl border border-indigo-200/50 bg-indigo-50/70 p-4 text-sm text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-100">
        <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <p>
            <span class="font-black">Project context:</span>
            {{ projectName || 'Shared workspace' }}
          </p>
          <p class="text-xs opacity-75">MCP servers and runs are shared across projects.</p>
        </div>
      </section>

      <div *ngIf="statusError || serversError || runsError"
           class="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
           role="alert">
        <p *ngIf="statusError">Workspace status: {{ statusError }}</p>
        <p *ngIf="serversError">MCP servers: {{ serversError }}</p>
        <p *ngIf="runsError">Run summary: {{ runsError }}</p>
        <button type="button" (click)="refreshOverview()" class="mt-2 font-bold underline">Retry loading</button>
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-[minmax(18rem,0.85fr)_minmax(0,1.5fr)] gap-5 items-start">
        <aside class="space-y-5" aria-label="API test setup">
          <section class="rounded-2xl border border-border-default bg-bg-secondary p-5 shadow-sm">
            <div class="flex items-center justify-between gap-3">
              <h2 class="flex items-center gap-2 text-base font-black text-text-default">
                <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-highlight/10 text-xs text-highlight">1</span>
                Connect an MCP server
              </h2>
              <button type="button" (click)="toggleServerForm()" [attr.aria-expanded]="serverFormOpen"
                      class="shrink-0 rounded-xl border border-border-default px-3 py-2 text-xs font-bold text-text-default hover:border-highlight hover:text-highlight">
                {{ serverFormOpen ? 'Cancel' : '+ Add server' }}
              </button>
            </div>

            <div *ngIf="serversLoading" class="py-6 text-center text-sm text-gray-500" role="status">Loading MCP servers…</div>
            <p *ngIf="!serversLoading && servers.length === 0" class="mt-4 rounded-xl bg-bg-primary p-4 text-sm text-gray-500">
              No MCP servers registered yet. Add a server to discover its API endpoints.
            </p>

            <ul *ngIf="servers.length" class="mt-4 space-y-3">
              <li *ngFor="let server of servers" class="rounded-xl border border-border-default bg-bg-primary p-4">
                <div class="min-w-0">
                  <h3 class="truncate text-sm font-bold text-text-default">{{ server.name }}</h3>
                  <p class="mt-1 break-all font-mono text-xs text-gray-500">{{ server.url }}</p>
                </div>
                <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span *ngIf="checkedServerId === server.id && checkResult"
                        class="text-[11px] font-bold"
                        [ngClass]="checkResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'">
                    {{ checkResult.ok ? 'Connected' : 'Needs attention' }}
                  </span>
                  <span *ngIf="checkingServerId === server.id" class="text-[11px] text-gray-500" role="status">Checking connection…</span>
                  <span *ngIf="checkedServerId !== server.id && checkingServerId !== server.id" class="text-[11px] text-gray-500">Not checked</span>
                  <div class="ml-auto flex gap-2">
                    <button type="button" (click)="toggleEndpointConfig(server)"
                            [disabled]="endpointConfigLoadingServerId === server.id || isSavingEndpointConfigServerId === server.id || checkingServerId === server.id || deletingServerId === server.id"
                            class="rounded-lg border border-border-default px-3 py-1.5 text-[11px] font-bold text-text-default hover:border-highlight hover:text-highlight disabled:opacity-50">
                      {{ endpointConfigLoadingServerId === server.id ? 'Loading…' : editingEndpointConfigServerId === server.id ? 'Close docs' : 'Configure docs' }}
                    </button>
                    <button type="button" (click)="checkServer(server)" [disabled]="checkingServerId === server.id || deletingServerId === server.id"
                            class="rounded-lg border border-border-default px-3 py-1.5 text-[11px] font-bold text-text-default hover:border-highlight hover:text-highlight disabled:opacity-50">
                      {{ checkingServerId === server.id ? 'Checking…' : 'Check' }}
                    </button>
                    <button type="button" (click)="removeServer(server)" [disabled]="checkingServerId === server.id || deletingServerId === server.id"
                            class="rounded-lg border border-red-300/70 px-3 py-1.5 text-[11px] font-bold text-red-600 hover:bg-red-500/5 disabled:opacity-50">
                      {{ deletingServerId === server.id ? 'Removing…' : 'Remove' }}
                    </button>
                  </div>
                </div>

                <section *ngIf="editingEndpointConfigServerId === server.id"
                         class="mt-4 rounded-xl border border-border-default bg-bg-secondary p-4"
                         [attr.aria-label]="'Endpoint documentation settings for ' + server.name">
                  <h4 class="text-sm font-black text-text-default">API documentation source</h4>
                  <p class="mt-1 text-xs text-gray-500">Choose how Sage Script should learn this server’s API.</p>

                  <p *ngIf="endpointConfigLoadingServerId === server.id" class="mt-3 text-xs text-gray-500" role="status">
                    Loading saved endpoint configuration…
                  </p>
                  <p *ngIf="endpointConfigError && endpointConfigErrorServerId === server.id"
                     class="mt-3 text-xs text-red-600 dark:text-red-400" role="alert">{{ endpointConfigError }}</p>

                  <form *ngIf="endpointConfigDraft && endpointConfigDraftServerId === server.id"
                        class="mt-4 space-y-4" (ngSubmit)="saveEndpointConfig(server)">
                    <label class="block text-xs font-bold text-text-default">
                      Documentation source
                      <select [(ngModel)]="endpointConfigDraft.source" [name]="'endpoint-source-' + server.id"
                              class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight">
                        <option value="mcp">MCP-provided docs</option>
                        <option value="manual">Manual endpoint definitions</option>
                      </select>
                    </label>

                    <ng-container *ngIf="endpointConfigDraft.source === 'mcp'">
                      <p class="rounded-lg bg-bg-primary p-3 text-xs text-gray-500">
                        Sage Script will load endpoint documentation from this server’s MCP documentation tools.
                      </p>
                    </ng-container>

                    <ng-container *ngIf="endpointConfigDraft.source === 'manual'">
                      <label class="block text-xs font-bold text-text-default">
                        Service name
                        <input [(ngModel)]="endpointConfigDraft.service_name" [name]="'service-name-' + server.id"
                               maxlength="120" required
                               placeholder="Orders API"
                               class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight">
                      </label>

                      <label class="flex items-start gap-2 rounded-lg bg-bg-primary p-3 text-xs text-text-default">
                        <input [(ngModel)]="endpointConfigDraft.writes_persist" [name]="'writes-persist-' + server.id"
                               type="checkbox" class="mt-0.5 accent-highlight">
                        <span>
                          Write operations persist
                          <span class="mt-1 block text-gray-500">
                            This describes the API’s behavior; it does not prevent write calls. Non-GET endpoints require run confirmation.
                          </span>
                        </span>
                      </label>

                      <div class="flex items-center justify-between gap-3">
                        <h5 class="text-xs font-black text-text-default">Endpoints ({{ endpointConfigDraft.endpoints.length }})</h5>
                        <button type="button" (click)="addManualEndpoint()"
                                class="rounded-lg border border-border-default px-3 py-1.5 text-[11px] font-bold text-text-default hover:border-highlight hover:text-highlight">
                          + Add endpoint
                        </button>
                      </div>

                      <p *ngIf="!endpointConfigDraft.endpoints.length" class="rounded-lg bg-bg-primary p-3 text-xs text-gray-500">
                        Add at least one endpoint before starting a manual-mode run.
                      </p>

                      <article *ngFor="let endpoint of endpointConfigDraft.endpoints; let endpointIndex = index"
                               class="space-y-3 rounded-xl border border-border-default bg-bg-primary p-3">
                        <div class="flex items-start justify-between gap-3">
                          <h6 class="text-xs font-black text-text-default">Endpoint {{ endpointIndex + 1 }}</h6>
                          <button type="button" (click)="removeManualEndpoint(endpointIndex)"
                                  class="text-[11px] font-bold text-red-600 hover:text-red-500">
                            Remove endpoint
                          </button>
                        </div>

                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
                          <label class="block text-[11px] font-bold text-text-default">
                            Method
                            <select [(ngModel)]="endpoint.method" [name]="'endpoint-method-' + endpointIndex"
                                    class="mt-1 w-full rounded-lg border border-border-default bg-bg-secondary px-2.5 py-2 text-xs text-text-default">
                              <option *ngFor="let method of manualEndpointMethods" [ngValue]="method">{{ method }}</option>
                            </select>
                          </label>
                          <label class="block min-w-0 text-[11px] font-bold text-text-default">
                            Relative path
                            <input [(ngModel)]="endpoint.path" [name]="'endpoint-path-' + endpointIndex"
                                   required placeholder="/orders/{order_id}"
                                   class="mt-1 w-full rounded-lg border border-border-default bg-bg-secondary px-2.5 py-2 font-mono text-xs text-text-default">
                          </label>
                        </div>

                        <label class="block text-[11px] font-bold text-text-default">
                          Summary
                          <input [(ngModel)]="endpoint.summary" [name]="'endpoint-summary-' + endpointIndex"
                                 class="mt-1 w-full rounded-lg border border-border-default bg-bg-secondary px-2.5 py-2 text-xs text-text-default">
                        </label>
                        <label class="block text-[11px] font-bold text-text-default">
                          Description
                          <textarea [(ngModel)]="endpoint.description" [name]="'endpoint-description-' + endpointIndex"
                                    rows="2" class="mt-1 w-full resize-y rounded-lg border border-border-default bg-bg-secondary px-2.5 py-2 text-xs text-text-default"></textarea>
                        </label>
                        <label class="flex items-center gap-2 text-[11px] font-bold text-text-default">
                          <input [(ngModel)]="endpoint.requiresAuth" [name]="'endpoint-auth-' + endpointIndex"
                                 type="checkbox" class="accent-highlight">
                          Requires authentication
                        </label>

                        <div class="space-y-2 border-t border-border-default pt-3">
                          <div class="flex items-center justify-between gap-2">
                            <h6 class="text-[11px] font-black text-text-default">Path and query parameters</h6>
                            <button type="button" (click)="addManualParameter(endpoint)"
                                    class="rounded-md border border-border-default px-2 py-1 text-[10px] font-bold text-text-default hover:border-highlight hover:text-highlight">
                              + Add parameter
                            </button>
                          </div>
                          <div *ngFor="let parameter of endpoint.parameters; let parameterIndex = index"
                               class="grid grid-cols-1 gap-2 rounded-lg border border-border-default p-2 sm:grid-cols-2">
                            <label class="text-[10px] font-bold text-text-default">
                              Name
                              <input [(ngModel)]="parameter.name"
                                     [name]="'parameter-name-' + endpointIndex + '-' + parameterIndex"
                                     class="mt-1 w-full rounded-md border border-border-default bg-bg-secondary px-2 py-1.5 text-xs text-text-default">
                            </label>
                            <div class="flex items-end gap-2">
                              <label class="min-w-0 flex-1 text-[10px] font-bold text-text-default">
                                In
                                <select [ngModel]="parameter.location"
                                        (ngModelChange)="setManualParameterLocation(parameter, $event)"
                                        [name]="'parameter-location-' + endpointIndex + '-' + parameterIndex"
                                        class="mt-1 w-full rounded-md border border-border-default bg-bg-secondary px-2 py-1.5 text-xs text-text-default">
                                  <option value="path">Path</option>
                                  <option value="query">Query</option>
                                </select>
                              </label>
                              <label class="flex items-center gap-1 pb-1 text-[10px] text-text-default">
                                <input [(ngModel)]="parameter.required"
                                       [name]="'parameter-required-' + endpointIndex + '-' + parameterIndex"
                                       type="checkbox" [disabled]="parameter.location === 'path'"
                                       class="accent-highlight">
                                Required
                              </label>
                              <button type="button" (click)="removeManualParameter(endpoint, parameterIndex)"
                                      [attr.aria-label]="'Remove parameter ' + (parameter.name || parameterIndex + 1)"
                                      class="pb-1 text-[10px] font-bold text-red-600">
                                Remove
                              </button>
                            </div>
                            <label class="text-[10px] font-bold text-text-default sm:col-span-2">
                              Description
                              <input [(ngModel)]="parameter.description"
                                     [name]="'parameter-description-' + endpointIndex + '-' + parameterIndex"
                                     class="mt-1 w-full rounded-md border border-border-default bg-bg-secondary px-2 py-1.5 text-xs text-text-default">
                            </label>
                            <label class="text-[10px] font-bold text-text-default sm:col-span-2">
                              Parameter JSON Schema (supports examples)
                              <textarea [(ngModel)]="parameter.schemaJson"
                                        [name]="'parameter-schema-' + endpointIndex + '-' + parameterIndex"
                                        rows="2" spellcheck="false"
                                        class="mt-1 w-full resize-y rounded-md border border-border-default bg-bg-secondary px-2 py-1.5 font-mono text-[11px] text-text-default"></textarea>
                            </label>
                          </div>
                        </div>

                        <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
                          <label class="block text-[11px] font-bold text-text-default">
                            Request body JSON Schema
                            <textarea [(ngModel)]="endpoint.requestBodySchemaJson"
                                      [name]="'request-schema-' + endpointIndex"
                                      rows="6" spellcheck="false"
                                      placeholder='{"type":"object","properties":{},"examples":[{}]}'
                                      class="mt-1 w-full resize-y rounded-lg border border-border-default bg-bg-secondary px-2.5 py-2 font-mono text-[11px] text-text-default"></textarea>
                            <span class="mt-1 block font-normal text-gray-500">Leave blank when the endpoint has no request body.</span>
                          </label>
                          <label class="block text-[11px] font-bold text-text-default">
                            Response schemas (JSON)
                            <textarea [(ngModel)]="endpoint.responsesJson"
                                      [name]="'responses-' + endpointIndex"
                                      rows="6" spellcheck="false"
                                      placeholder='{"200":{"description":"Success","schema":{"type":"object"}}}'
                                      class="mt-1 w-full resize-y rounded-lg border border-border-default bg-bg-secondary px-2.5 py-2 font-mono text-[11px] text-text-default"></textarea>
                            <span class="mt-1 block font-normal text-gray-500">Map HTTP status codes to descriptions and JSON Schemas.</span>
                          </label>
                        </div>
                        <label class="flex items-center gap-2 text-[11px] font-bold text-text-default">
                          <input [(ngModel)]="endpoint.requestBodyRequired" [name]="'request-required-' + endpointIndex"
                                 type="checkbox" class="accent-highlight">
                          Request body required
                        </label>
                      </article>
                    </ng-container>

                    <p *ngIf="endpointConfigSaveError && endpointConfigErrorServerId === server.id"
                       class="text-xs text-red-600 dark:text-red-400" role="alert">{{ endpointConfigSaveError }}</p>
                    <button type="submit"
                            [disabled]="isSavingEndpointConfigServerId === server.id"
                            class="w-full rounded-xl bg-highlight px-4 py-2.5 text-xs font-black text-white disabled:opacity-50">
                      {{ isSavingEndpointConfigServerId === server.id ? 'Saving and checking…' : 'Save configuration and check server' }}
                    </button>
                  </form>
                </section>
              </li>
            </ul>

            <p *ngIf="serverActionError" class="mt-3 text-xs text-red-600 dark:text-red-400" role="alert">{{ serverActionError }}</p>
            <p *ngIf="serverActionMessage" class="mt-3 text-xs text-emerald-600 dark:text-emerald-400" role="status">{{ serverActionMessage }}</p>

            <form *ngIf="serverFormOpen" class="mt-4 space-y-3 border-t border-border-default pt-4" (ngSubmit)="saveServer()">
              <label class="block text-xs font-bold text-text-default">
                Name
                <input [(ngModel)]="newServerName" name="serverName" required maxlength="100"
                       placeholder="Acme Payments (UAT)"
                       class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight">
              </label>
              <label class="block text-xs font-bold text-text-default">
                MCP URL
                <input [(ngModel)]="newServerUrl" name="serverUrl" type="url" required
                       placeholder="https://mcp.client.example/mcp"
                       class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight">
              </label>
              <label class="block text-xs font-bold text-text-default">
                Authorization header <span class="font-normal text-gray-500">optional</span>
                <input [(ngModel)]="newServerAuthorization" name="serverAuthorization" type="password" autocomplete="off"
                       placeholder="Bearer token"
                       class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight">
                <span class="mt-1 block font-normal text-gray-500">Stored by the backend and never shown in the server list.</span>
              </label>
              <p *ngIf="serverFormError" class="text-xs text-red-600 dark:text-red-400" role="alert">{{ serverFormError }}</p>
              <button type="submit" [disabled]="isCreatingServer"
                      class="w-full rounded-xl bg-highlight px-4 py-2.5 text-xs font-black text-white disabled:opacity-50">
                {{ isCreatingServer ? 'Saving server…' : 'Save server' }}
              </button>
            </form>

            <div *ngIf="serverCheckError" class="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
                 role="alert">{{ serverCheckError }}</div>
            <section *ngIf="checkedServerId && checkResult" class="mt-4 rounded-xl border border-border-default bg-bg-primary p-4"
                     aria-live="polite">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h3 class="text-sm font-black text-text-default">Connection diagnostics</h3>
                  <p class="mt-1 text-xs text-gray-500">{{ serviceValue('name') || serviceValue('service_name') || 'MCP server' }}
                    <span *ngIf="serviceValue('version')">· {{ serviceValue('version') }}</span>
                  </p>
                </div>
                <span class="rounded-lg px-2 py-1 text-[10px] font-black uppercase"
                      [ngClass]="checkResult.ok && checkResult.configuration_ready
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'">
                  {{ checkResult.ok && checkResult.configuration_ready ? 'Ready' : 'Incomplete' }}
                </span>
              </div>
              <p class="mt-2 text-[10px] font-bold text-gray-500">
                Documentation source: {{ checkResult.source === 'manual' ? 'Manual endpoint definitions' : 'MCP-provided docs' }}
              </p>
              <div class="mt-3 grid grid-cols-2 gap-2 text-xs">
                <p class="rounded-lg bg-bg-secondary p-2 text-gray-500"><strong class="text-text-default">{{ checkResult.endpoints.length }}</strong> endpoints</p>
                <p class="rounded-lg bg-bg-secondary p-2 text-gray-500"><strong class="text-text-default">{{ checkResult.tools.length }}</strong> MCP tools</p>
              </div>
              <p *ngIf="checkResult.source === 'manual'"
                 class="mt-3 rounded-lg border border-amber-300/50 bg-amber-500/5 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                The writes_persist value is documentation only; manual write calls still execute.
              </p>
              <p *ngIf="checkResult.source === 'mcp' && checkResult.service['writes_persist'] === false"
                 class="mt-3 rounded-lg border border-amber-300/50 bg-amber-500/5 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                Write operations are simulated and will not persist data.
              </p>
              <p *ngIf="!checkResult.configuration_ready"
                 class="mt-3 text-xs text-amber-700 dark:text-amber-300" role="status">
                {{ checkResult.source === 'manual'
                  ? 'Add at least one endpoint to the manual configuration before starting a run.'
                  : 'The MCP server has not provided endpoint documentation yet.' }}
              </p>
              <p *ngIf="checkResult.error" class="mt-3 text-xs text-red-600 dark:text-red-400">{{ checkResult.error }}</p>
              <div *ngIf="checkResult.missing_tools.length" class="mt-3">
                <p class="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">Missing required tools</p>
                <ul class="mt-1 list-inside list-disc text-xs text-text-default">
                  <li *ngFor="let tool of checkResult.missing_tools" class="font-mono">{{ tool }}</li>
                </ul>
              </div>
              <div class="mt-3">
                <p class="text-[10px] font-black uppercase tracking-wider text-gray-500">Required {{ checkResult.source === 'manual' ? 'manual invocation' : 'documentation' }} tools</p>
                <div class="mt-1 flex flex-wrap gap-1.5">
                  <span *ngFor="let toolName of requiredToolsFor(checkResult.source)"
                        class="rounded-md border px-2 py-1 font-mono text-[10px]"
                        [ngClass]="hasTool(toolName) ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300' : 'border-border-default text-gray-500'">
                    {{ toolName }}
                  </span>
                </div>
              </div>
              <div *ngIf="checkResult.tools.length" class="mt-3">
                <p class="text-[10px] font-black uppercase tracking-wider text-gray-500">Available MCP tools</p>
                <ul class="mt-1 space-y-1">
                  <li *ngFor="let tool of checkResult.tools" class="flex items-start justify-between gap-2 text-xs">
                    <span class="font-mono text-text-default">{{ tool.name }}</span>
                    <span class="shrink-0 text-[10px] text-gray-500">{{ tool.read_only ? 'Read only' : 'Read/write' }}</span>
                  </li>
                </ul>
              </div>
              <div *ngIf="checkResult.endpoints.length" class="mt-3">
                <p class="text-[10px] font-black uppercase tracking-wider text-gray-500">Discovered endpoints</p>
                <ul class="mt-1 max-h-36 space-y-1 overflow-auto">
                  <li *ngFor="let endpoint of checkResult.endpoints" class="break-all font-mono text-[10px] text-text-default">
                    {{ endpointName(endpoint) }}
                  </li>
                </ul>
              </div>
            </section>
          </section>

          <section class="rounded-2xl border border-border-default bg-bg-secondary p-5 shadow-sm">
            <h2 class="flex items-center gap-2 text-base font-black text-text-default">
              <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-highlight/10 text-xs text-highlight">2</span>
              Generate &amp; run tests
            </h2>
            <form class="mt-4 space-y-4" (ngSubmit)="createRun()">
              <label class="block text-xs font-bold text-text-default">
                Target server
                <select [(ngModel)]="selectedServerId" name="targetServer" required [disabled]="serversLoading || !servers.length"
                        class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight disabled:opacity-50">
                  <option value="" disabled>Select an MCP server</option>
                  <option *ngFor="let server of servers" [ngValue]="server.id">{{ server.name }}</option>
                </select>
              </label>

              <fieldset class="space-y-2" [disabled]="isCreatingRun">
                <legend class="mb-2 text-xs font-bold text-text-default">Test generation</legend>
                <label class="flex cursor-pointer items-start gap-3 rounded-xl border border-border-default bg-bg-primary p-3"
                       [ngClass]="runMode === 'agent' ? 'border-highlight/60 bg-highlight/5' : ''">
                  <input [(ngModel)]="runMode" name="runMode" type="radio" value="agent" [disabled]="!canUseAgent"
                         class="mt-1 accent-highlight">
                  <span class="min-w-0">
                    <span class="block text-xs font-bold text-text-default">Gemini agent</span>
                    <span class="mt-0.5 block text-[11px] text-gray-500">Reads docs, samples live data, and designs tests.</span>
                    <span *ngIf="!canUseAgent" class="mt-1 block text-[10px] text-amber-700 dark:text-amber-400">
                      {{ statusLoading ? 'Checking Gemini availability…' : 'Gemini key unavailable; rule-based mode is ready.' }}
                    </span>
                  </span>
                </label>
                <label class="flex cursor-pointer items-start gap-3 rounded-xl border border-border-default bg-bg-primary p-3"
                       [ngClass]="runMode === 'rules' ? 'border-highlight/60 bg-highlight/5' : ''">
                  <input [(ngModel)]="runMode" name="runMode" type="radio" value="rules" class="mt-1 accent-highlight">
                  <span>
                    <span class="block text-xs font-bold text-text-default">Rule-based</span>
                    <span class="mt-0.5 block text-[11px] text-gray-500">Deterministic heuristics; no LLM key needed.</span>
                  </span>
                </label>
              </fieldset>

              <label class="block text-xs font-bold text-text-default">
                Focus for the agent <span class="font-normal text-gray-500">optional</span>
                <textarea [(ngModel)]="runInstructions" name="runInstructions" rows="3"
                          placeholder="Describe the API behavior or user journey to focus on"
                          class="mt-1.5 w-full resize-y rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight"></textarea>
              </label>
              <div class="flex flex-wrap gap-1.5" aria-label="Focus presets">
                <button *ngFor="let preset of focusPresets" type="button" (click)="applyFocus(preset.instructions)"
                        class="rounded-full border border-border-default px-2.5 py-1.5 text-[10px] font-bold text-gray-500 hover:border-highlight hover:text-highlight">
                  {{ preset.label }}
                </button>
              </div>

              <label class="block text-xs font-bold text-text-default">
                Max test cases
                <input [(ngModel)]="maxTests" name="maxTests" type="number" min="1" max="60" step="1" required
                       class="mt-1.5 w-full rounded-xl border border-border-default bg-bg-primary px-3 py-2.5 text-sm text-text-default outline-none focus:border-highlight">
                <span class="mt-1 block font-normal text-gray-500">Choose between 1 and 60 cases. Default: 15.</span>
              </label>

              <p *ngIf="runFormError" class="text-xs text-red-600 dark:text-red-400" role="alert">{{ runFormError }}</p>
              <p *ngIf="runMessage" class="text-xs text-emerald-600 dark:text-emerald-400" role="status" aria-live="polite">{{ runMessage }}</p>
              <button type="submit" [disabled]="isCreatingRun || !servers.length || !selectedServerId"
                      class="flex w-full items-center justify-center gap-2 rounded-xl bg-highlight px-4 py-3 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-50">
                <span aria-hidden="true">▶</span>
                {{ isCreatingRun ? 'Starting run…' : 'Generate & run tests' }}
              </button>
            </form>
          </section>
        </aside>

        <section class="space-y-5" aria-label="Run review">
          <section class="rounded-2xl border border-border-default bg-bg-secondary p-5 shadow-sm">
            <div class="flex items-center justify-between gap-3">
              <h2 class="flex items-center gap-2 text-base font-black text-text-default">
                <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-highlight/10 text-xs text-highlight">3</span>
                Review results
              </h2>
              <button type="button" (click)="refreshRuns()" [disabled]="runsLoading"
                      class="rounded-lg border border-border-default px-3 py-1.5 text-xs font-bold text-text-default hover:border-highlight hover:text-highlight disabled:opacity-50">
                {{ runsLoading ? 'Refreshing…' : '↻ Refresh' }}
              </button>
            </div>

            <p *ngIf="runsError" class="mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
               role="alert">{{ runsError }}</p>
            <p *ngIf="runMessage" class="mt-3 text-xs text-emerald-600 dark:text-emerald-400" role="status" aria-live="polite">{{ runMessage }}</p>

            <div *ngIf="runsLoading && !runs.length" class="py-8 text-center text-sm text-gray-500" role="status">Loading run history…</div>
            <p *ngIf="!runsLoading && !runs.length && !runsError" class="mt-4 rounded-xl bg-bg-primary p-5 text-center text-sm text-gray-500">
              No runs yet. Select an MCP server and generate your first test suite.
            </p>

            <ul *ngIf="runs.length" class="mt-4 max-h-[34rem] space-y-2 overflow-auto pr-1" aria-label="Run history">
              <li *ngFor="let run of runs">
                <button type="button" (click)="selectRun(run)"
                        [attr.aria-current]="selectedRun?.id === run.id ? 'true' : null"
                        class="w-full rounded-xl border p-3 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-highlight/50"
                        [ngClass]="selectedRun?.id === run.id ? 'border-highlight/50 bg-highlight/5' : 'border-border-default bg-bg-primary hover:border-highlight/40'">
                  <span class="flex items-start justify-between gap-3">
                    <span class="min-w-0">
                      <span class="block truncate text-xs font-bold text-text-default">{{ run.server_name }}</span>
                      <span class="mt-1 block truncate text-[10px] text-gray-500">
                        {{ runModeLabel(run.mode) }} · {{ run.created_at | date:'medium' }}
                      </span>
                    </span>
                    <span class="shrink-0 rounded-md px-2 py-1 text-[9px] font-black uppercase"
                          [ngClass]="runStatusClass(run.status)">{{ runStatusLabel(run.status) }}</span>
                  </span>
                  <span *ngIf="run.instructions" class="mt-2 block line-clamp-2 text-[10px] text-gray-500">{{ run.instructions }}</span>
                  <span *ngIf="run.summary as summary" class="mt-2 block text-[10px] text-gray-500">
                    {{ summary.passed }} passed · {{ summary.failed }} failed · {{ summary.errors }} errors · {{ summary.total }} total
                  </span>
                  <span *ngIf="isActiveRun(run.status)" class="mt-2 block h-1 overflow-hidden rounded-full bg-border-default" aria-hidden="true">
                    <span class="block h-full animate-pulse rounded-full bg-highlight" [style.width.%]="runProgressPercent(run.status)"></span>
                  </span>
                </button>
              </li>
            </ul>
          </section>

          <section class="rounded-2xl border border-border-default bg-bg-secondary p-5 shadow-sm" aria-label="Selected run">
            <div *ngIf="!selectedRun" class="flex min-h-48 flex-col items-center justify-center rounded-xl bg-bg-primary p-6 text-center">
              <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-highlight/10 text-xl text-highlight" aria-hidden="true">⌁</div>
              <h3 class="mt-4 text-sm font-black text-text-default">No run selected</h3>
              <p class="mt-2 max-w-sm text-xs leading-relaxed text-gray-500">
                Select a run from history or generate a new suite to review its progress.
              </p>
            </div>

            <ng-container *ngIf="selectedRun as run">
              <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div class="min-w-0">
                  <p class="text-[10px] font-black uppercase tracking-widest text-highlight">Selected run</p>
                  <h3 class="mt-1 break-all text-base font-black text-text-default">{{ selectedRunDetail?.suite?.title || run.id }}</h3>
                  <p class="mt-1 text-xs text-gray-500">{{ run.server_name }} · {{ runModeLabel(run.mode) }} · {{ run.created_at | date:'medium' }}</p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button *ngIf="isActiveRun(run.status)" type="button" (click)="stopSelectedRun()"
                          [disabled]="isStoppingRun"
                          class="rounded-lg border border-amber-400/60 px-3 py-1.5 text-[10px] font-bold text-amber-700 hover:bg-amber-500/5 disabled:opacity-50 dark:text-amber-300">
                    {{ isStoppingRun ? 'Stopping…' : '■ Stop' }}
                  </button>
                  <button *ngIf="selectedRunDetail?.suite && !isActiveRun(run.status)" type="button" (click)="rerunSelectedRun()"
                          [disabled]="isRerunning"
                          class="rounded-lg border border-border-default px-3 py-1.5 text-[10px] font-bold text-text-default hover:border-highlight hover:text-highlight disabled:opacity-50">
                    {{ isRerunning ? 'Starting…' : '↻ Re-run suite' }}
                  </button>
                  <button type="button" (click)="deleteSelectedRun()" [disabled]="isDeletingRun || isActiveRun(run.status)"
                          class="rounded-lg border border-red-300/70 px-3 py-1.5 text-[10px] font-bold text-red-600 hover:bg-red-500/5 disabled:opacity-50">
                    {{ isDeletingRun ? 'Deleting…' : 'Delete' }}
                  </button>
                </div>
              </div>

              <p *ngIf="selectedRunLoading" class="mt-4 rounded-xl bg-bg-primary p-4 text-xs text-gray-500" role="status">
                Loading run details…
              </p>
              <p *ngIf="selectedRunError" class="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
                 role="alert">
                {{ selectedRunError }}
                <button type="button" (click)="retrySelectedRun()" class="ml-2 font-bold underline">Retry</button>
              </p>

              <ng-container *ngIf="selectedRunDetail as detail">
                <div class="mt-4 rounded-xl bg-bg-primary p-4">
                  <div class="flex items-center justify-between gap-3">
                    <p class="text-xs font-bold text-text-default">Run progress</p>
                    <span class="rounded-md px-2 py-1 text-[9px] font-black uppercase"
                          [ngClass]="runStatusClass(detail.status)">{{ runStatusLabel(detail.status) }}</span>
                  </div>
                  <div class="mt-3 flex flex-wrap gap-1" aria-label="Run pipeline">
                    <span *ngFor="let stage of runStages; let index = index"
                          class="rounded-md px-2 py-1 text-[9px] font-bold"
                          [ngClass]="pipelineStageClass(detail.status, index)">{{ stage }}</span>
                  </div>
                  <ol *ngIf="detail.progress.length" class="mt-3 max-h-36 space-y-2 overflow-auto border-t border-border-default pt-3">
                    <li *ngFor="let item of detail.progress" class="flex gap-2 text-[10px] text-gray-500">
                      <time class="shrink-0 font-mono">{{ item.at | date:'shortTime' }}</time>
                      <span>{{ item.message }}</span>
                    </li>
                  </ol>
                  <p *ngIf="detail.error" class="mt-3 rounded-lg border border-red-300/60 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-300">
                    {{ detail.error }}
                  </p>
                  <p *ngIf="detail.status === 'stopped' && detail.results?.length" class="mt-3 text-xs text-amber-700 dark:text-amber-300">
                    Run stopped. {{ detail.results?.length }} partial test results were retained.
                  </p>
                </div>
                <div *ngIf="detail.summary as summary" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div class="rounded-xl border border-border-default bg-bg-primary p-3">
                    <p class="text-[9px] font-black uppercase tracking-wider text-gray-500">Passed</p>
                    <p class="mt-1 text-lg font-black text-emerald-600 dark:text-emerald-400">{{ summary.passed }}</p>
                  </div>
                  <div class="rounded-xl border border-border-default bg-bg-primary p-3">
                    <p class="text-[9px] font-black uppercase tracking-wider text-gray-500">Failed</p>
                    <p class="mt-1 text-lg font-black text-red-600 dark:text-red-400">{{ summary.failed }}</p>
                  </div>
                  <div class="rounded-xl border border-border-default bg-bg-primary p-3">
                    <p class="text-[9px] font-black uppercase tracking-wider text-gray-500">Errors</p>
                    <p class="mt-1 text-lg font-black text-amber-600 dark:text-amber-400">{{ summary.errors }}</p>
                  </div>
                  <div class="rounded-xl border border-border-default bg-bg-primary p-3">
                    <p class="text-[9px] font-black uppercase tracking-wider text-gray-500">Avg latency</p>
                    <p class="mt-1 text-lg font-black text-text-default">{{ summary.avg_ms }}<span class="ml-1 text-xs font-bold">ms</span></p>
                  </div>
                </div>
                <p *ngIf="!detail.summary && !selectedRunLoading" class="mt-3 text-xs text-gray-500">
                  Test metrics will appear as results become available.
                </p>

                <nav class="mt-5 flex gap-1 overflow-x-auto border-b border-border-default"
                     aria-label="Run detail tabs" role="tablist">
                  <button *ngFor="let tab of runDetailTabs" type="button" (click)="selectRunDetailTab(tab.id)"
                          (keydown)="onRunTabKeydown($event, tab.id)"
                          [attr.id]="'run-tab-button-' + tab.id"
                          [attr.aria-selected]="runDetailTab === tab.id"
                          [attr.aria-controls]="'run-tab-' + tab.id"
                          [attr.tabindex]="runDetailTab === tab.id ? 0 : -1"
                          role="tab"
                          class="shrink-0 border-b-2 px-3 py-2.5 text-xs font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-highlight/50"
                          [ngClass]="runDetailTab === tab.id ? 'border-highlight text-highlight' : 'border-transparent text-gray-500 hover:text-text-default'">
                    {{ tab.label }}
                  </button>
                </nav>

                <section class="mt-4" role="tabpanel" [attr.id]="'run-tab-' + runDetailTab"
                         [attr.aria-labelledby]="'run-tab-button-' + runDetailTab" tabindex="0">
                  <div *ngIf="runDetailTab === 'results'">
                    <ng-container *ngIf="detail.results as results; else waitingForResults">
                      <div class="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 class="text-sm font-black text-text-default">Executed test results</h4>
                          <p class="mt-1 text-[11px] text-gray-500">{{ results.length }} results received</p>
                        </div>
                        <div class="flex flex-wrap gap-1" role="group" aria-label="Filter results">
                          <button *ngFor="let filter of resultFilters" type="button" (click)="setResultFilter(filter.id)"
                                  [attr.aria-pressed]="resultFilter === filter.id"
                                  class="rounded-lg border px-2.5 py-1.5 text-[10px] font-bold"
                                  [ngClass]="resultFilter === filter.id ? 'border-highlight/50 bg-highlight/10 text-highlight' : 'border-border-default text-gray-500 hover:text-text-default'">
                            {{ filter.label }} <span class="ml-1 opacity-70">{{ resultCount(results, filter.id) }}</span>
                          </button>
                        </div>
                      </div>

                      <p *ngIf="!filteredResults(results).length" class="mt-4 rounded-xl bg-bg-primary p-4 text-center text-xs text-gray-500">
                        No {{ resultFilter === 'all' ? '' : resultFilter + ' ' }}results in this run.
                      </p>

                      <ul class="mt-3 space-y-2">
                        <li *ngFor="let result of filteredResults(results)" class="overflow-hidden rounded-xl border border-border-default bg-bg-primary">
                          <button type="button" (click)="toggleResult(result.id)" [attr.aria-expanded]="expandedResults.has(result.id)"
                                  class="flex w-full items-start justify-between gap-3 p-3 text-left">
                            <span class="min-w-0">
                              <span class="block truncate text-xs font-bold text-text-default">{{ result.name }}</span>
                              <span class="mt-1 block truncate text-[10px] text-gray-500">
                                {{ result.request.method }} {{ result.request.path }} · {{ result.category }}
                              </span>
                            </span>
                            <span class="shrink-0 rounded-md px-2 py-1 text-[9px] font-black uppercase"
                                  [ngClass]="resultStatusClass(result.status)">{{ result.status }}</span>
                          </button>

                          <div *ngIf="expandedResults.has(result.id)" class="space-y-3 border-t border-border-default p-3">
                            <p class="text-xs leading-relaxed text-gray-500">{{ result.description }}</p>
                            <p *ngIf="result.operation" class="text-[10px] text-gray-500">
                              MCP operation: <code class="font-mono text-text-default">{{ result.operation }}</code>
                            </p>
                            <p *ngIf="result.error" class="rounded-lg border border-red-300/60 bg-red-500/5 p-2.5 text-xs text-red-700 dark:text-red-300">
                              {{ result.error }}
                            </p>

                            <div>
                              <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Assertions</h5>
                              <p *ngIf="!result.assertions.length" class="mt-1 text-[10px] text-gray-500">No assertion details were returned.</p>
                              <ul *ngIf="result.assertions.length" class="mt-2 space-y-1.5">
                                <li *ngFor="let assertion of result.assertions"
                                    class="flex items-start gap-2 rounded-lg bg-bg-secondary p-2 text-[10px]">
                                  <span class="mt-0.5 font-black" [ngClass]="assertion.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'">
                                    {{ assertion.passed ? 'PASS' : 'FAIL' }}
                                  </span>
                                  <span class="min-w-0 text-gray-500">
                                    <code class="font-mono text-text-default">{{ assertion.type }}</code>
                                    <span *ngIf="assertion.path"> · <code class="font-mono">{{ assertion.path }}</code></span>
                                    <span *ngIf="assertion.expected !== null && assertion.expected !== undefined"> · expected <code class="font-mono text-text-default">{{ assertion.expected }}</code></span>
                                    <span class="mt-1 block">{{ assertion.detail }}</span>
                                  </span>
                                </li>
                              </ul>
                            </div>

                            <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div class="min-w-0 rounded-lg bg-bg-secondary p-3">
                                <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Request</h5>
                                <p class="mt-2 break-all font-mono text-[10px] text-text-default">{{ result.request.method }} {{ result.request.path }}</p>
                                <p class="mt-1 text-[10px] text-gray-500">Auth: {{ result.request.use_auth ? 'enabled' : 'disabled' }}</p>
                                <div *ngIf="hasContent(result.request.query)" class="mt-2">
                                  <p class="text-[9px] font-bold text-gray-500">Query</p>
                                  <pre class="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-text-default">{{ formatJson(result.request.query) }}</pre>
                                </div>
                                <div *ngIf="hasContent(result.request.body)" class="mt-2">
                                  <p class="text-[9px] font-bold text-gray-500">Body</p>
                                  <pre class="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-text-default">{{ formatJson(result.request.body) }}</pre>
                                </div>
                              </div>
                              <div class="min-w-0 rounded-lg bg-bg-secondary p-3">
                                <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Response</h5>
                                <ng-container *ngIf="result.response as response; else noResponse">
                                  <p class="mt-2 text-[10px] text-gray-500">
                                    HTTP <strong class="text-text-default">{{ response.status_code }}</strong>
                                    · <strong class="text-text-default">{{ response.elapsed_ms }} ms</strong>
                                  </p>
                                  <pre class="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg-primary p-2 font-mono text-[10px] text-text-default">{{ formatJson(response.body) }}</pre>
                                </ng-container>
                                <ng-template #noResponse>
                                  <p class="mt-2 text-[10px] text-gray-500">No HTTP response was returned.</p>
                                </ng-template>
                              </div>
                            </div>
                          </div>
                        </li>
                      </ul>
                    </ng-container>
                    <ng-template #waitingForResults>
                      <p class="rounded-xl bg-bg-primary p-4 text-xs text-gray-500">
                        Test results are not available yet. They will appear here as execution progresses.
                      </p>
                    </ng-template>
                  </div>

                  <div *ngIf="runDetailTab === 'suite'">
                    <ng-container *ngIf="detail.suite as suite; else waitingForSuite">
                      <div class="rounded-xl bg-bg-primary p-4">
                        <h4 class="text-sm font-black text-text-default">{{ suite.title }}</h4>
                        <p class="mt-1 text-xs leading-relaxed text-gray-500">{{ suite.summary }}</p>
                        <div class="mt-3 flex flex-wrap gap-1.5">
                          <span *ngFor="let category of testCategories"
                                class="rounded-md border border-border-default px-2 py-1 text-[9px] font-bold text-gray-500">
                            {{ category }} · {{ testCaseCategoryCount(suite.test_cases, category) }}
                          </span>
                        </div>
                      </div>
                      <ul class="mt-3 space-y-2">
                        <li *ngFor="let testCase of suite.test_cases" class="overflow-hidden rounded-xl border border-border-default bg-bg-primary">
                          <button type="button" (click)="toggleTestCase(testCase.id)" [attr.aria-expanded]="expandedTestCases.has(testCase.id)"
                                  class="flex w-full items-start justify-between gap-3 p-3 text-left">
                            <span class="min-w-0">
                              <span class="block text-xs font-bold text-text-default">{{ testCase.name }}</span>
                              <span class="mt-1 block break-all font-mono text-[10px] text-gray-500">{{ testCase.method }} {{ testCase.path }}</span>
                            </span>
                            <span class="shrink-0 rounded-md bg-highlight/10 px-2 py-1 text-[9px] font-bold text-highlight">{{ testCase.category }}</span>
                          </button>
                          <div *ngIf="expandedTestCases.has(testCase.id)" class="space-y-3 border-t border-border-default p-3">
                            <p class="text-xs text-gray-500">{{ testCase.description }}</p>
                            <p class="text-[10px] text-gray-500">Auth: {{ testCase.use_auth ? 'enabled' : 'disabled' }}</p>
                            <div *ngIf="testCase.query_json">
                              <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Query JSON</h5>
                              <pre class="mt-1 overflow-auto rounded-lg bg-bg-secondary p-2 font-mono text-[10px] text-text-default">{{ formatJsonString(testCase.query_json) }}</pre>
                            </div>
                            <div *ngIf="testCase.body_json">
                              <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Body JSON</h5>
                              <pre class="mt-1 overflow-auto rounded-lg bg-bg-secondary p-2 font-mono text-[10px] text-text-default">{{ formatJsonString(testCase.body_json) }}</pre>
                            </div>
                            <div>
                              <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Assertions</h5>
                              <ul class="mt-1 space-y-1 text-[10px] text-gray-500">
                                <li *ngFor="let assertion of testCase.assertions">
                                  <code class="font-mono text-text-default">{{ assertion.type }}</code>
                                  <span *ngIf="assertion.path"> · {{ assertion.path }}</span>
                                  <span *ngIf="assertion.expected !== null && assertion.expected !== undefined"> · expected {{ assertion.expected }}</span>
                                </li>
                              </ul>
                            </div>
                            <div *ngIf="testCase.extract.length">
                              <h5 class="text-[10px] font-black uppercase tracking-wider text-gray-500">Extracted variables</h5>
                              <ul class="mt-1 space-y-1 text-[10px] text-gray-500">
                                <li *ngFor="let item of testCase.extract"><code class="font-mono text-text-default">{{ item.var }}</code> ← {{ item.path }}</li>
                              </ul>
                            </div>
                          </div>
                        </li>
                      </ul>
                    </ng-container>
                    <ng-template #waitingForSuite>
                      <p class="rounded-xl bg-bg-primary p-4 text-xs text-gray-500">The generated test suite will appear once generation is complete.</p>
                    </ng-template>
                  </div>

                  <div *ngIf="runDetailTab === 'script'">
                    <ng-container *ngIf="detail.script as script; else noScript">
                      <div class="flex items-center justify-between gap-3">
                        <h4 class="text-sm font-black text-text-default">Generated pytest script</h4>
                        <button type="button" (click)="downloadRunScript(detail)" [disabled]="isDownloadingScript"
                                class="rounded-lg border border-border-default px-3 py-1.5 text-[10px] font-bold text-text-default hover:border-highlight hover:text-highlight disabled:opacity-50">
                          {{ isDownloadingScript ? 'Preparing…' : '↓ Download pytest' }}
                        </button>
                      </div>
                      <p *ngIf="scriptDownloadError" class="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">{{ scriptDownloadError }}</p>
                      <pre class="mt-3 max-h-[34rem] overflow-auto rounded-xl bg-bg-primary p-4 font-mono text-[10px] leading-relaxed text-text-default"><code>{{ script }}</code></pre>
                    </ng-container>
                    <ng-template #noScript>
                      <p class="rounded-xl bg-bg-primary p-4 text-xs text-gray-500">The pytest script is not available yet.</p>
                    </ng-template>
                  </div>

                  <div *ngIf="runDetailTab === 'trace'">
                    <ng-container *ngIf="detail.trace?.length; else noTrace">
                      <h4 class="text-sm font-black text-text-default">Agent trace</h4>
                      <ol class="mt-3 space-y-2">
                        <li *ngFor="let entry of detail.trace; let index = index" class="rounded-xl border border-border-default bg-bg-primary p-3">
                          <p class="text-[10px] font-black uppercase tracking-wider text-highlight">Trace step {{ index + 1 }}</p>
                          <pre class="mt-2 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-text-default">{{ formatJson(entry) }}</pre>
                        </li>
                      </ol>
                    </ng-container>
                    <ng-template #noTrace>
                      <p class="rounded-xl bg-bg-primary p-4 text-xs text-gray-500">
                        {{ detail.mode === 'rules' || detail.mode === 'rerun' ? 'Rule-based and suite re-run executions do not produce an agent trace.' : 'Agent trace is not available yet.' }}
                      </p>
                    </ng-template>
                  </div>

                  <div *ngIf="runDetailTab === 'docs'">
                    <ng-container *ngIf="detail.docs as docs; else waitingForDocs">
                      <h4 class="text-sm font-black text-text-default">API documentation</h4>
                      <dl class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div *ngFor="let item of objectEntries(docs.service)" class="rounded-lg bg-bg-primary p-3">
                          <dt class="text-[9px] font-black uppercase tracking-wider text-gray-500">{{ item.key }}</dt>
                          <dd class="mt-1 break-words text-xs text-text-default">{{ displayValue(item.value) }}</dd>
                        </div>
                      </dl>
                      <div class="mt-4">
                        <h5 class="text-xs font-black text-text-default">Discovered endpoints ({{ docs.endpoints.length }})</h5>
                        <ul class="mt-2 space-y-2">
                          <li *ngFor="let endpoint of docs.endpoints; let index = index" class="rounded-xl border border-border-default bg-bg-primary">
                            <button type="button" (click)="toggleEndpoint(index)" [attr.aria-expanded]="expandedEndpoints.has(index)"
                                    class="flex w-full items-start justify-between gap-3 p-3 text-left">
                              <span class="min-w-0">
                                <span class="block break-all font-mono text-[10px] font-bold text-text-default">{{ endpointTitle(endpoint) }}</span>
                                <span *ngIf="endpoint['summary']" class="mt-1 block text-[10px] text-gray-500">{{ displayValue(endpoint['summary']) }}</span>
                              </span>
                              <span class="shrink-0 rounded-md bg-highlight/10 px-2 py-1 text-[9px] font-bold text-highlight">Endpoint</span>
                            </button>
                            <div *ngIf="expandedEndpoints.has(index)" class="border-t border-border-default p-3">
                              <pre class="overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-text-default">{{ formatJson(endpoint) }}</pre>
                              <ng-container *ngIf="docs.endpoint_docs[index] as endpointDoc">
                                <h6 class="mt-3 text-[10px] font-black uppercase tracking-wider text-gray-500">Detailed documentation</h6>
                                <pre class="mt-1 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg-secondary p-2 font-mono text-[10px] text-text-default">{{ formatJson(endpointDoc) }}</pre>
                              </ng-container>
                            </div>
                          </li>
                        </ul>
                      </div>
                      <div *ngIf="docs.endpoint_docs.length > docs.endpoints.length" class="mt-4">
                        <h5 class="text-xs font-black text-text-default">Additional endpoint documentation</h5>
                        <details *ngFor="let endpointDoc of docs.endpoint_docs.slice(docs.endpoints.length); let index = index"
                                 class="mt-2 rounded-xl border border-border-default bg-bg-primary p-3">
                          <summary class="cursor-pointer text-xs font-bold text-text-default">Documentation {{ index + 1 }}</summary>
                          <pre class="mt-2 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-text-default">{{ formatJson(endpointDoc) }}</pre>
                        </details>
                      </div>
                    </ng-container>
                    <ng-template #waitingForDocs>
                      <p class="rounded-xl bg-bg-primary p-4 text-xs text-gray-500">API docs will be available after the MCP server documentation step.</p>
                    </ng-template>
                  </div>
                </section>
              </ng-container>
              </ng-container>
          </section>
        </section>
      </div>
    </div>

    <div *ngIf="settingsOpen" class="fixed inset-0 z-[150] grid place-items-center bg-slate-950/65 p-4 backdrop-blur-sm"
         role="presentation" (click)="closeSettings()">
      <section class="w-full max-w-xl rounded-3xl border border-border-default bg-bg-secondary p-6 shadow-2xl"
               role="dialog" aria-modal="true" aria-labelledby="settings-title" (click)="$event.stopPropagation()">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 id="settings-title" class="text-xl font-black text-text-default">Gemini settings</h2>
            <p class="mt-1 text-sm text-gray-500">Configure the model used for agent-generated test suites.</p>
          </div>
          <button type="button" (click)="closeSettings()" aria-label="Close settings"
                  class="rounded-lg px-3 py-2 text-gray-500 hover:bg-bg-primary">✕</button>
        </div>

        <div *ngIf="settingsLoading" class="py-8 text-center text-sm text-gray-500" role="status">Loading settings…</div>
        <form *ngIf="!settingsLoading && settings" class="mt-5 space-y-4" (ngSubmit)="saveSettings()">
          <div class="rounded-xl border border-border-default bg-bg-primary p-3 text-sm text-gray-500">
            <ng-container [ngSwitch]="settings.key_source">
              <span *ngSwitchCase="'none'">No Gemini key is configured. Rule-based runs remain available.</span>
              <span *ngSwitchCase="'ui'">Saved key ending in <code class="font-mono text-highlight">{{ settings.key_hint }}</code></span>
              <span *ngSwitchCase="'environment'">Key supplied by the server environment · {{ settings.key_hint }}</span>
            </ng-container>
            <span class="block mt-1">Current model: {{ settings.model }} · {{ settings.model_source }} configuration</span>
          </div>

          <label class="block text-sm font-bold text-text-default">
            Gemini API key
            <input [(ngModel)]="settingsKey" name="geminiApiKey" type="password" autocomplete="new-password"
                   class="mt-2 w-full rounded-xl border border-border-default bg-bg-primary px-4 py-3 text-sm text-text-default outline-none focus:border-highlight"
                   placeholder="Paste a key to replace the current one">
            <span class="mt-1 block text-xs font-normal text-gray-500">Never prefilled or returned by the backend. Leave blank to keep the current key.</span>
          </label>

          <label class="block text-sm font-bold text-text-default">
            Gemini model
            <input [(ngModel)]="settingsModel" name="geminiModel" list="sage-model-options"
                   class="mt-2 w-full rounded-xl border border-border-default bg-bg-primary px-4 py-3 text-sm text-text-default outline-none focus:border-highlight"
                   [placeholder]="settings.default_model">
            <datalist id="sage-model-options">
              <option *ngFor="let model of modelOptions" [value]="model"></option>
            </datalist>
            <span class="mt-1 block text-xs font-normal text-gray-500">
              Fallback models: {{ settings.fallback_models.length ? settings.fallback_models.join(', ') : 'None configured' }}
            </span>
          </label>

          <p *ngIf="settingsMessage" class="text-sm" [ngClass]="settingsMessageIsError ? 'text-red-500' : 'text-emerald-600'"
             role="status" aria-live="polite">{{ settingsMessage }}</p>

          <div class="flex flex-wrap justify-between gap-3 border-t border-border-default pt-4">
            <button *ngIf="settings.key_source === 'ui'" type="button" (click)="removeSavedKey()"
                    [disabled]="isRemovingKey"
                    class="rounded-xl border border-red-300 px-4 py-2.5 text-xs font-bold text-red-600 disabled:opacity-50">
              {{ isRemovingKey ? 'Removing…' : 'Remove saved key' }}
            </button>
            <div class="ml-auto flex flex-wrap gap-2">
              <button type="button" (click)="testKey()" [disabled]="isTestingKey"
                      class="rounded-xl border border-border-default px-4 py-2.5 text-xs font-bold text-text-default disabled:opacity-50">
                {{ isTestingKey ? 'Testing…' : 'Test key' }}
              </button>
              <button type="submit" [disabled]="isSavingSettings"
                      class="rounded-xl bg-highlight px-5 py-2.5 text-xs font-black text-white disabled:opacity-50">
                {{ isSavingSettings ? 'Saving…' : 'Save settings' }}
              </button>
            </div>
          </div>
        </form>

        <div *ngIf="settingsError" class="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800"
             role="alert">{{ settingsError }}</div>
      </section>
    </div>
  `,
  styles: [`
    .animate-fade-in { animation: fadeIn 0.2s ease-out; }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
  `]
})
export class ApiTestingDashboardComponent implements OnInit, OnDestroy {
  @Input() projectName: string | null = null;
  @Output() signOut = new EventEmitter<void>();

  status: SageStatus | null = null;
  servers: McpServer[] = [];
  runs: SageRunListItem[] = [];
  selectedRun: SageRunListItem | null = null;
  selectedRunDetail: SageRunDetail | null = null;
  statusLoading = true;
  serversLoading = true;
  runsLoading = true;
  selectedRunLoading = false;
  statusError = '';
  serversError = '';
  runsError = '';
  selectedRunError = '';
  isStoppingRun = false;
  isRerunning = false;
  isDeletingRun = false;
  readonly runStages = ['Queued', 'Connect', 'Docs', 'Generate', 'Execute', 'Complete'];
  readonly runDetailTabs: Array<{ id: RunDetailTab; label: string }> = [
    { id: 'results', label: 'Results' },
    { id: 'suite', label: 'Test suite' },
    { id: 'script', label: 'Script' },
    { id: 'trace', label: 'Agent trace' },
    { id: 'docs', label: 'API docs' }
  ];
  readonly resultFilters: Array<{ id: ResultFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'passed', label: 'Passed' },
    { id: 'failed', label: 'Failed' },
    { id: 'error', label: 'Errors' }
  ];
  readonly testCategories = ['positive', 'negative', 'edge', 'security', 'contract'];
  runDetailTab: RunDetailTab = 'results';
  resultFilter: ResultFilter = 'all';
  expandedResults = new Set<string>();
  expandedTestCases = new Set<string>();
  expandedEndpoints = new Set<number>();
  isDownloadingScript = false;
  scriptDownloadError = '';
  private runPollingSubscription?: Subscription;

  serverFormOpen = false;
  newServerName = '';
  newServerUrl = '';
  newServerAuthorization = '';
  serverFormError = '';
  serverActionError = '';
  serverCheckError = '';
  serverActionMessage = '';
  checkingServerId = '';
  checkedServerId = '';
  deletingServerId = '';
  isCreatingServer = false;
  editingEndpointConfigServerId = '';
  endpointConfigLoadingServerId = '';
  endpointConfigDraftServerId = '';
  endpointConfigDraft: EndpointConfigDraft | null = null;
  endpointConfigErrorServerId = '';
  endpointConfigError = '';
  endpointConfigSaveError = '';
  isSavingEndpointConfigServerId = '';
  checkResult: McpServerCheck | null = null;
  selectedServerId = '';
  runMode: 'agent' | 'rules' = 'rules';
  runInstructions = '';
  maxTests = 15;
  runFormError = '';
  runMessage = '';
  isCreatingRun = false;
  private hasInitializedRunMode = false;
  readonly manualEndpointMethods: ManualEndpointMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
  readonly requiredMcpTools = ['list_endpoints', 'get_endpoint_docs', 'invoke_endpoint'];
  readonly requiredManualTools = ['invoke_endpoint'];
  readonly focusPresets = [
    {
      label: 'Shopping journey',
      instructions: 'Shopping journey: search products, browse categories, create a cart and check totals, log in and fetch the current user'
    },
    { label: 'Product search & paging', instructions: 'Product search, categories, sorting and pagination rules' },
    { label: 'Cart totals & validation', instructions: 'Cart creation totals and validation errors' },
    { label: 'Auth & security', instructions: 'Authentication and security checks' }
  ];

  settingsOpen = false;
  settingsLoading = false;
  settings: SageSettings | null = null;
  settingsKey = '';
  settingsModel = '';
  settingsError = '';
  settingsMessage = '';
  settingsMessageIsError = false;
  isTestingKey = false;
  isSavingSettings = false;
  isRemovingKey = false;
  readonly modelOptions = [
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-pro-latest'
  ];

  constructor(readonly api: SageApiService) {}

  ngOnInit(): void {
    this.refreshOverview();
  }

  ngOnDestroy(): void {
    this.stopRunPolling();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.settingsOpen) {
      this.closeSettings();
    }
  }

  get canUseAgent(): boolean {
    return this.status?.llm_available === true;
  }

  get overviewMetrics(): Array<{ label: string; value: string | number; description: string; loading: boolean }> {
    const total = this.runs.reduce((sum, run) => sum + (run.summary?.total ?? 0), 0);
    const passed = this.runs.reduce((sum, run) => sum + (run.summary?.passed ?? 0), 0);

    return [
      { label: 'MCP servers', value: this.serversError ? '—' : this.servers.length, description: 'Registered connections', loading: this.serversLoading },
      { label: 'Test runs', value: this.runsError ? '—' : this.runs.length, description: 'Most recent runs', loading: this.runsLoading },
      { label: 'Tests executed', value: this.runsError ? '—' : total, description: 'From runs with summaries', loading: this.runsLoading },
      { label: 'Overall pass rate', value: this.runsError ? '—' : total ? `${Math.round((passed / total) * 100)}%` : '—', description: 'Across summarized runs', loading: this.runsLoading }
    ];
  }

  refreshOverview(): void {
    this.statusLoading = true;
    this.serversLoading = true;
    this.runsLoading = true;
    this.statusError = '';
    this.serversError = '';
    this.runsError = '';

    this.api.getStatus().subscribe({
      next: status => {
        this.applyStatus(status);
      },
      error: error => {
        this.statusError = sageApiErrorMessage(error);
        this.statusLoading = false;
      }
    });

    this.loadServers();

    this.refreshRuns();
  }

  toggleServerForm(): void {
    this.serverFormOpen = !this.serverFormOpen;
    this.serverFormError = '';
    this.serverActionError = '';
    this.serverActionMessage = '';
    if (!this.serverFormOpen) {
      this.newServerAuthorization = '';
    }
  }

  saveServer(): void {
    const name = this.newServerName.trim();
    const url = this.newServerUrl.trim();
    const authorization = this.newServerAuthorization.trim();
    this.serverFormError = '';
    this.serverActionError = '';
    this.serverActionMessage = '';

    if (!name) {
      this.serverFormError = 'Enter a name for this MCP server.';
      return;
    }
    if (!/^https?:\/\/\S+$/i.test(url)) {
      this.serverFormError = 'Enter a valid HTTP or HTTPS MCP URL.';
      return;
    }

    const server = {
      name,
      url,
      ...(authorization ? { headers: { Authorization: authorization } } : {})
    };
    this.isCreatingServer = true;
    this.api.createServer(server).subscribe({
      next: createdServer => {
        this.isCreatingServer = false;
        this.newServerName = '';
        this.newServerUrl = '';
        this.newServerAuthorization = '';
        this.serverFormOpen = false;
        this.serverActionMessage = 'MCP server added.';
        this.selectedServerId = createdServer.id;
        this.loadServers({ id: createdServer.id, name, url });
        this.openEndpointConfigById(createdServer.id);
      },
      error: error => {
        this.serverFormError = sageApiErrorMessage(error);
        this.isCreatingServer = false;
      }
    });
  }

  checkServer(server: McpServer): void {
    this.checkingServerId = server.id;
    this.checkedServerId = server.id;
    this.checkResult = null;
    this.serverCheckError = '';
    this.api.checkServer(server.id).subscribe({
      next: result => {
        this.checkResult = {
          ...result,
          source: result.source ?? 'mcp',
          configuration_ready: result.configuration_ready ?? false,
          tools: result.tools ?? [],
          missing_tools: result.missing_tools ?? [],
          service: result.service ?? {},
          endpoints: result.endpoints ?? []
        };
        this.checkingServerId = '';
      },
      error: error => {
        this.serverCheckError = sageApiErrorMessage(error);
        this.checkingServerId = '';
      }
    });
  }

  removeServer(server: McpServer): void {
    if (!window.confirm(`Remove MCP server "${server.name}"?`)) {
      return;
    }

    this.deletingServerId = server.id;
    this.serverActionError = '';
    this.serverActionMessage = '';
    this.serverFormError = '';
    this.api.deleteServer(server.id).subscribe({
      next: () => {
        this.deletingServerId = '';
        if (this.checkedServerId === server.id) {
          this.checkedServerId = '';
          this.checkResult = null;
          this.serverCheckError = '';
        }
        if (this.editingEndpointConfigServerId === server.id) {
          this.editingEndpointConfigServerId = '';
          this.endpointConfigDraftServerId = '';
          this.endpointConfigDraft = null;
          this.endpointConfigLoadingServerId = '';
        }
        this.serverActionMessage = 'MCP server removed.';
        this.loadServers();
      },
      error: error => {
        this.serverActionError = sageApiErrorMessage(error);
        this.deletingServerId = '';
      }
    });
  }

  applyFocus(instructions: string): void {
    this.runInstructions = instructions;
  }

  createRun(): void {
    this.runFormError = '';
    this.runMessage = '';
    const maxTests = Number(this.maxTests);
    if (!this.selectedServerId) {
      this.runFormError = 'Select an MCP server before starting a run.';
      return;
    }
    if (!Number.isInteger(maxTests) || maxTests < 1 || maxTests > 60) {
      this.runFormError = 'Max test cases must be a whole number between 1 and 60.';
      return;
    }

    const run: SageRunCreate = {
      server_id: this.selectedServerId,
      mode: this.runMode === 'agent' && this.canUseAgent ? 'agent' : 'rules',
      instructions: this.runInstructions.trim(),
      max_tests: maxTests
    };
    this.isCreatingRun = true;
    this.api.getEndpointConfig(run.server_id).subscribe({
      next: config => {
        if (config.source === 'manual' && config.endpoints.length === 0) {
          this.runFormError = 'Add and save at least one manual endpoint before starting a run.';
          this.isCreatingRun = false;
          return;
        }

        const includesWriteEndpoints = config.source === 'manual'
          && config.endpoints.some(endpoint => endpoint.method !== 'GET');
        if (includesWriteEndpoints && !window.confirm(
          'This manual configuration includes non-GET endpoints. A run executes tests when submitted, and these calls may write data. writes_persist only describes expected persistence and does not prevent calls. Continue?'
        )) {
          this.runMessage = 'Run canceled; no tests were submitted.';
          this.isCreatingRun = false;
          return;
        }

        this.submitRun(run);
      },
      error: error => {
        this.runFormError = sageApiErrorMessage(error);
        this.isCreatingRun = false;
      }
    });
  }

  private submitRun(run: SageRunCreate): void {
    this.api.createRun(run).subscribe({
      next: createdRun => {
        this.runMessage = 'Run queued. Tracking progress…';
        this.isCreatingRun = false;
        this.selectRun(createdRun);
        this.refreshRuns();
      },
      error: error => {
        this.runFormError = sageApiErrorMessage(error);
        this.isCreatingRun = false;
      }
    });
  }

  toggleEndpointConfig(server: McpServer): void {
    if (this.editingEndpointConfigServerId === server.id) {
      this.editingEndpointConfigServerId = '';
      this.endpointConfigDraftServerId = '';
      this.endpointConfigDraft = null;
      this.endpointConfigLoadingServerId = '';
      this.endpointConfigError = '';
      return;
    }

    this.openEndpointConfigById(server.id);
  }

  addManualEndpoint(): void {
    this.endpointConfigDraft?.endpoints.push({
      method: 'GET',
      path: '',
      summary: '',
      description: '',
      tags: [],
      operation_id: '',
      tool: '',
      parameters: [],
      requestBodySchemaJson: '',
      requestBodyRequired: false,
      responsesJson: '{\n  "200": {\n    "description": "Success",\n    "schema": { "type": "object" }\n  }\n}',
      requiresAuth: false
    });
  }

  removeManualEndpoint(index: number): void {
    this.endpointConfigDraft?.endpoints.splice(index, 1);
  }

  addManualParameter(endpoint: ManualEndpointDraft): void {
    endpoint.parameters.push({
      name: '',
      location: 'query',
      required: false,
      description: '',
      schemaJson: '{\n  "type": "string"\n}'
    });
  }

  removeManualParameter(endpoint: ManualEndpointDraft, index: number): void {
    endpoint.parameters.splice(index, 1);
  }

  setManualParameterLocation(parameter: ManualParameterDraft, location: 'path' | 'query'): void {
    parameter.location = location;
    if (location === 'path') {
      parameter.required = true;
    }
  }

  saveEndpointConfig(server: McpServer): void {
    if (!this.endpointConfigDraft || this.endpointConfigDraftServerId !== server.id) {
      return;
    }

    this.endpointConfigErrorServerId = server.id;
    this.endpointConfigError = '';
    this.endpointConfigSaveError = '';
    let config: ServerEndpointConfig;
    try {
      config = this.buildEndpointConfig(this.endpointConfigDraft);
    } catch (error) {
      this.endpointConfigSaveError = error instanceof Error ? error.message : 'Endpoint configuration is invalid.';
      return;
    }

    this.isSavingEndpointConfigServerId = server.id;
    this.api.saveEndpointConfig(server.id, config).subscribe({
      next: savedConfig => {
        this.isSavingEndpointConfigServerId = '';
        this.endpointConfigDraft = this.toEndpointConfigDraft(savedConfig);
        this.serverActionMessage = `Documentation configuration saved for ${server.name}.`;
        this.checkServer(server);
      },
      error: error => {
        this.endpointConfigSaveError = sageApiErrorMessage(error);
        this.isSavingEndpointConfigServerId = '';
      }
    });
  }

  requiredToolsFor(source: EndpointDocumentationSource): string[] {
    return source === 'manual' ? this.requiredManualTools : this.requiredMcpTools;
  }

  private openEndpointConfigById(serverId: string): void {
    this.editingEndpointConfigServerId = serverId;
    this.endpointConfigLoadingServerId = serverId;
    this.endpointConfigDraftServerId = serverId;
    this.endpointConfigDraft = null;
    this.endpointConfigErrorServerId = serverId;
    this.endpointConfigError = '';
    this.endpointConfigSaveError = '';

    this.api.getEndpointConfig(serverId).subscribe({
      next: config => {
        if (this.editingEndpointConfigServerId !== serverId) {
          return;
        }
        this.endpointConfigDraft = this.toEndpointConfigDraft(config);
        this.endpointConfigLoadingServerId = '';
      },
      error: error => {
        if (this.editingEndpointConfigServerId !== serverId) {
          return;
        }
        this.endpointConfigError = sageApiErrorMessage(error);
        this.endpointConfigLoadingServerId = '';
      }
    });
  }

  private toEndpointConfigDraft(config: ServerEndpointConfig): EndpointConfigDraft {
    return {
      source: config.source,
      service_name: config.service_name,
      writes_persist: config.writes_persist,
      endpoints: config.endpoints.map(endpoint => ({
        method: endpoint.method,
        path: endpoint.path,
        summary: endpoint.summary,
        description: endpoint.description,
        tags: [...endpoint.tags],
        operation_id: endpoint.operation_id,
        tool: endpoint.tool,
        parameters: endpoint.parameters.map(parameter => ({
          name: parameter.name,
          location: parameter.in,
          required: parameter.required,
          description: parameter.description,
          schemaJson: JSON.stringify(parameter.schema, null, 2)
        })),
        requestBodySchemaJson: endpoint.request_body_schema
          ? JSON.stringify(endpoint.request_body_schema, null, 2)
          : '',
        requestBodyRequired: endpoint.request_body_required,
        responsesJson: JSON.stringify(endpoint.responses, null, 2),
        requiresAuth: endpoint.requires_auth
      }))
    };
  }

  private buildEndpointConfig(draft: EndpointConfigDraft): ServerEndpointConfig {
    if (draft.source === 'manual' && !draft.service_name.trim()) {
      throw new Error('Enter a service name for manual endpoint definitions.');
    }

    const seenEndpoints = new Set<string>();
    const endpoints: ManualEndpointDefinition[] = draft.endpoints.map((endpoint, endpointIndex) => {
      const path = endpoint.path.trim();
      if (!path.startsWith('/') || path.startsWith('//') || /[?#]/.test(path) || path.includes('://')) {
        throw new Error(`Endpoint ${endpointIndex + 1} needs a relative path starting with "/" and no query or fragment.`);
      }

      const unmatchedBraces = path.replace(/\{[^{}]+\}/g, '');
      if (/[{}]/.test(unmatchedBraces)) {
        throw new Error(`Endpoint ${endpointIndex + 1} contains an invalid path placeholder.`);
      }

      const pathPlaceholders = Array.from(path.matchAll(/\{([^{}]+)\}/g), match => match[1]);
      const pathParameters = endpoint.parameters.filter(parameter => parameter.location === 'path');
      const uniqueParameterNames = new Set<string>();
      const parameters = endpoint.parameters.map((parameter, parameterIndex) => {
        const name = parameter.name.trim();
        if (!name) {
          throw new Error(`Endpoint ${endpointIndex + 1}, parameter ${parameterIndex + 1}: enter a name.`);
        }
        const parameterKey = `${parameter.location}:${name}`;
        if (uniqueParameterNames.has(parameterKey)) {
          throw new Error(`Endpoint ${endpointIndex + 1} has duplicate ${parameter.location} parameter "${name}".`);
        }
        uniqueParameterNames.add(parameterKey);
        if (parameter.location === 'path' && !parameter.required) {
          throw new Error(`Path parameter "${name}" must be required.`);
        }
        return {
          name,
          in: parameter.location,
          required: parameter.location === 'path' || parameter.required,
          description: parameter.description.trim(),
          schema: this.parseJsonObject(parameter.schemaJson, `Parameter "${name}" schema`)
        };
      });

      const pathPlaceholderNames = new Set(pathPlaceholders);
      const pathParameterNames = new Set(pathParameters.map(parameter => parameter.name.trim()));
      if (pathPlaceholderNames.size !== pathParameterNames.size
        || Array.from(pathPlaceholderNames).some(name => !pathParameterNames.has(name))) {
        throw new Error(`Endpoint ${endpointIndex + 1}: each path placeholder must have one matching required path parameter.`);
      }

      const endpointKey = `${endpoint.method}:${path}`;
      if (seenEndpoints.has(endpointKey)) {
        throw new Error(`Duplicate endpoint ${endpoint.method} ${path}.`);
      }
      seenEndpoints.add(endpointKey);

      const responsesInput = this.parseJsonObject(endpoint.responsesJson, `Endpoint ${endpointIndex + 1} responses`);
      const responses: Record<string, { description: string; schema?: Record<string, unknown> | null }> = {};
      for (const [statusCode, responseInput] of Object.entries(responsesInput)) {
        if (!isJsonObject(responseInput)) {
          throw new Error(`Response "${statusCode}" must be a JSON object.`);
        }
        const description = responseInput['description'];
        if (description !== undefined && typeof description !== 'string') {
          throw new Error(`Response "${statusCode}" description must be text.`);
        }
        const responseSchemaValue = responseInput['schema'];
        let responseSchema: Record<string, unknown> | null | undefined;
        if (responseSchemaValue === null) {
          responseSchema = null;
        } else if (responseSchemaValue !== undefined) {
          if (!isJsonObject(responseSchemaValue)) {
            throw new Error(`Response "${statusCode}" schema must be a JSON object or null.`);
          }
          responseSchema = responseSchemaValue;
        }
        responses[statusCode] = {
          description: typeof description === 'string' ? description : '',
          ...(responseSchema !== undefined
            ? { schema: responseSchema }
            : {})
        };
      }

      return {
        method: endpoint.method,
        path,
        summary: endpoint.summary.trim(),
        description: endpoint.description.trim(),
        tags: endpoint.tags,
        operation_id: endpoint.operation_id.trim(),
        tool: endpoint.tool.trim(),
        parameters,
        request_body_schema: endpoint.requestBodySchemaJson.trim()
          ? this.parseJsonObject(endpoint.requestBodySchemaJson, `Endpoint ${endpointIndex + 1} request body schema`)
          : null,
        request_body_required: endpoint.requestBodyRequired,
        responses,
        requires_auth: endpoint.requiresAuth
      };
    });

    return {
      source: draft.source,
      service_name: draft.service_name.trim(),
      writes_persist: draft.writes_persist,
      endpoints
    };
  }

  private parseJsonObject(value: string, label: string): Record<string, unknown> {
    if (!value.trim()) {
      return {};
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error(`${label} must be valid JSON.`);
    }
    if (!isJsonObject(parsed)) {
      throw new Error(`${label} must be a JSON object.`);
    }
    return parsed;
  }

  hasTool(name: string): boolean {
    return this.checkResult?.tools.some(tool => tool.name === name) ?? false;
  }

  serviceValue(key: string): string {
    const value = this.checkResult?.service[key];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  }

  endpointName(endpoint: Record<string, unknown>): string {
    for (const key of ['tool_name', 'operation_id', 'name', 'path', 'url']) {
      const value = endpoint[key];
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }
    return JSON.stringify(endpoint);
  }

  refreshRuns(): void {
    this.runsLoading = true;
    this.runsError = '';
    this.api.listRuns().subscribe({
      next: runs => {
        this.runs = runs;
        this.runsLoading = false;

        if (this.selectedRun) {
          const current = runs.find(run => run.id === this.selectedRun?.id);
          if (current) {
            this.selectedRun = current;
          } else {
            this.stopRunPolling();
            this.selectedRun = null;
            this.selectedRunDetail = null;
            this.selectedRunError = '';
          }
        } else if (runs.length) {
          this.selectRun(runs[0]);
        }
      },
      error: error => {
        this.runsError = sageApiErrorMessage(error);
        this.runsLoading = false;
      }
    });
  }

  selectRun(run: SageRunListItem): void {
    if (this.selectedRun?.id === run.id && this.selectedRunDetail) {
      return;
    }

    this.stopRunPolling();
    this.selectedRun = run;
    this.selectedRunDetail = null;
    this.selectedRunLoading = true;
    this.selectedRunError = '';
    this.startRunPolling(run.id);
  }

  retrySelectedRun(): void {
    if (this.selectedRun) {
      this.reloadSelectedRun(this.selectedRun.id);
    }
  }

  stopSelectedRun(): void {
    const run = this.selectedRun;
    if (!run || !this.isActiveRun(run.status) || this.isStoppingRun) {
      return;
    }

    this.isStoppingRun = true;
    this.runMessage = '';
    this.api.stopRun(run.id).subscribe({
      next: result => {
        this.isStoppingRun = false;
        this.runMessage = result.stopping
          ? 'Stop requested. Waiting for the run to finish stopping…'
          : `Run is no longer active (${result.status || 'status updated'}).`;
        this.reloadSelectedRun(run.id);
      },
      error: error => {
        this.selectedRunError = sageApiErrorMessage(error);
        this.isStoppingRun = false;
      }
    });
  }

  rerunSelectedRun(): void {
    const run = this.selectedRun;
    if (!run || !this.selectedRunDetail?.suite || this.isActiveRun(run.status) || this.isRerunning) {
      return;
    }

    this.isRerunning = true;
    this.runMessage = '';
    this.api.rerun(run.id).subscribe({
      next: rerun => {
        this.isRerunning = false;
        this.runMessage = 'Suite re-run queued.';
        this.selectRun(rerun);
        this.refreshRuns();
      },
      error: error => {
        this.selectedRunError = sageApiErrorMessage(error);
        this.isRerunning = false;
      }
    });
  }

  deleteSelectedRun(): void {
    const run = this.selectedRun;
    if (!run || this.isActiveRun(run.status) || this.isDeletingRun) {
      return;
    }
    if (!window.confirm(`Delete the run for "${run.server_name}" created ${new Date(run.created_at).toLocaleString()}?`)) {
      return;
    }

    this.isDeletingRun = true;
    this.selectedRunError = '';
    this.api.deleteRun(run.id).subscribe({
      next: () => {
        this.isDeletingRun = false;
        this.runMessage = 'Run deleted.';
        this.stopRunPolling();
        this.selectedRun = null;
        this.selectedRunDetail = null;
        this.refreshRuns();
      },
      error: error => {
        this.selectedRunError = sageApiErrorMessage(error);
        this.isDeletingRun = false;
      }
    });
  }

  isActiveRun(status: SageRunStatus): boolean {
    return ['queued', 'connecting', 'pulling_docs', 'generating', 'executing'].includes(status);
  }

  runStatusLabel(status: SageRunStatus): string {
    if (status === 'pulling_docs') {
      return 'Pulling docs';
    }
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  runStatusClass(status: SageRunStatus): string {
    if (status === 'completed') {
      return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    }
    if (status === 'failed') {
      return 'bg-red-500/10 text-red-700 dark:text-red-300';
    }
    if (status === 'stopped') {
      return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
    }
    return 'bg-highlight/10 text-highlight';
  }

  runModeLabel(mode: SageRunListItem['mode']): string {
    if (mode === 'agent') {
      return 'Gemini agent';
    }
    if (mode === 'rerun') {
      return 'Suite re-run';
    }
    return 'Rule-based';
  }

  runProgressPercent(status: SageRunStatus): number {
    const stage = ['queued', 'connecting', 'pulling_docs', 'generating', 'executing'].indexOf(status);
    return Math.max(12, Math.round(((stage + 1) / this.runStages.length) * 100));
  }

  pipelineStageClass(status: SageRunStatus, stageIndex: number): string {
    const currentStage = status === 'queued' ? 0
      : status === 'connecting' ? 1
      : status === 'pulling_docs' ? 2
      : status === 'generating' ? 3
      : status === 'executing' ? 4
      : status === 'completed' ? this.runStages.length - 1
      : -1;
    if (status === 'failed' || status === 'stopped') {
      return stageIndex === 0 ? this.runStatusClass(status) : 'bg-bg-secondary text-gray-500';
    }
    return stageIndex <= currentStage
      ? 'bg-highlight/10 text-highlight'
      : 'bg-bg-secondary text-gray-500';
  }

  selectRunDetailTab(tab: RunDetailTab): void {
    this.runDetailTab = tab;
  }

  onRunTabKeydown(event: KeyboardEvent, currentTab: RunDetailTab): void {
    const currentIndex = this.runDetailTabs.findIndex(tab => tab.id === currentTab);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % this.runDetailTabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + this.runDetailTabs.length) % this.runDetailTabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = this.runDetailTabs.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const nextTab = this.runDetailTabs[nextIndex].id;
    this.selectRunDetailTab(nextTab);
    document.getElementById(`run-tab-button-${nextTab}`)?.focus();
  }

  setResultFilter(filter: ResultFilter): void {
    this.resultFilter = filter;
  }

  filteredResults(results: NonNullable<SageRunDetail['results']>): NonNullable<SageRunDetail['results']> {
    return this.resultFilter === 'all'
      ? results
      : results.filter(result => result.status === this.resultFilter);
  }

  resultCount(results: NonNullable<SageRunDetail['results']>, filter: ResultFilter): number {
    return filter === 'all' ? results.length : results.filter(result => result.status === filter).length;
  }

  resultStatusClass(status: 'passed' | 'failed' | 'error'): string {
    if (status === 'passed') {
      return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    }
    return status === 'failed'
      ? 'bg-red-500/10 text-red-700 dark:text-red-300'
      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }

  toggleResult(id: string): void {
    this.expandedResults.has(id) ? this.expandedResults.delete(id) : this.expandedResults.add(id);
  }

  toggleTestCase(id: string): void {
    this.expandedTestCases.has(id) ? this.expandedTestCases.delete(id) : this.expandedTestCases.add(id);
  }

  toggleEndpoint(index: number): void {
    this.expandedEndpoints.has(index) ? this.expandedEndpoints.delete(index) : this.expandedEndpoints.add(index);
  }

  testCaseCategoryCount(testCases: SageTestCase[], category: string): number {
    return testCases.filter(testCase => testCase.category === category).length;
  }

  hasContent(value: unknown): boolean {
    if (value === null || value === undefined || value === '') {
      return false;
    }
    return typeof value !== 'object' || Object.keys(value).length > 0;
  }

  formatJson(value: unknown): string {
    if (typeof value === 'string') {
      return value;
    }
    return JSON.stringify(value, null, 2) ?? String(value);
  }

  formatJsonString(value: string): string {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }

  objectEntries(value: Record<string, unknown>): Array<{ key: string; value: unknown }> {
    return Object.entries(value).map(([key, entryValue]) => ({ key, value: entryValue }));
  }

  displayValue(value: unknown): string {
    if (typeof value === 'string') {
      return value;
    }
    return this.formatJson(value);
  }

  endpointTitle(endpoint: Record<string, unknown>): string {
    const method = typeof endpoint['method'] === 'string' ? endpoint['method'] : '';
    const path = typeof endpoint['path'] === 'string' ? endpoint['path'] : '';
    if (method || path) {
      return `${method} ${path}`.trim();
    }
    for (const key of ['operation_id', 'tool', 'name', 'url']) {
      const value = endpoint[key];
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }
    return 'Endpoint documentation';
  }

  downloadRunScript(detail: SageRunDetail): void {
    if (!detail.script || this.isDownloadingScript) {
      return;
    }

    this.isDownloadingScript = true;
    this.scriptDownloadError = '';
    this.api.downloadScript(detail.id).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `test_sage_${detail.id}.py`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.isDownloadingScript = false;
      },
      error: error => {
        this.scriptDownloadError = sageApiErrorMessage(error);
        this.isDownloadingScript = false;
      }
    });
  }

  openSettings(): void {
    this.settingsOpen = true;
    this.settingsLoading = true;
    this.settingsError = '';
    this.settingsMessage = '';
    this.settingsKey = '';

    this.api.getSettings().subscribe({
      next: settings => {
        this.settings = settings;
        this.settingsModel = settings.model_source === 'ui' ? settings.model : '';
        this.settingsLoading = false;
      },
      error: error => {
        this.settingsError = sageApiErrorMessage(error);
        this.settingsLoading = false;
      }
    });
  }

  closeSettings(): void {
    this.settingsOpen = false;
    this.settingsKey = '';
  }

  testKey(): void {
    this.isTestingKey = true;
    this.settingsMessage = '';
    this.settingsError = '';
    this.api.testSettings({
      gemini_api_key: this.settingsKey,
      gemini_model: this.settingsModel
    }).subscribe({
      next: result => {
        this.settingsMessage = result.message;
        this.settingsMessageIsError = !result.ok;
        this.isTestingKey = false;
      },
      error: error => {
        this.settingsError = sageApiErrorMessage(error);
        this.isTestingKey = false;
      }
    });
  }

  saveSettings(): void {
    this.isSavingSettings = true;
    this.settingsMessage = '';
    this.settingsError = '';
    const update: { gemini_api_key?: string; gemini_model: string } = {
      gemini_model: this.settingsModel
    };
    if (this.settingsKey.trim()) {
      update.gemini_api_key = this.settingsKey;
    }

    this.api.updateSettings(update).subscribe({
      next: settings => {
        this.settings = settings;
        this.settingsKey = '';
        this.settingsModel = settings.model_source === 'ui' ? settings.model : '';
        this.settingsMessage = 'Settings saved. New runs will use these settings.';
        this.settingsMessageIsError = false;
        this.isSavingSettings = false;
        this.refreshStatus();
      },
      error: error => {
        this.settingsError = sageApiErrorMessage(error);
        this.isSavingSettings = false;
      }
    });
  }

  removeSavedKey(): void {
    if (!window.confirm('Remove the saved key? Sage will use the server environment key, if one is set.')) {
      return;
    }

    this.isRemovingKey = true;
    this.settingsError = '';
    this.settingsMessage = '';
    this.api.updateSettings({ gemini_api_key: '' }).subscribe({
      next: settings => {
        this.settings = settings;
        this.settingsKey = '';
        this.settingsMessage = 'Saved key removed. The server environment key, if configured, remains available.';
        this.settingsMessageIsError = false;
        this.isRemovingKey = false;
        this.refreshStatus();
      },
      error: error => {
        this.settingsError = sageApiErrorMessage(error);
        this.isRemovingKey = false;
      }
    });
  }

  private refreshStatus(): void {
    this.api.getStatus().subscribe({
      next: status => {
        this.applyStatus(status);
        this.statusError = '';
      },
      error: error => { this.statusError = sageApiErrorMessage(error); }
    });
  }

  private startRunPolling(runId: string): void {
    this.runPollingSubscription = timer(0, 1500).pipe(
      exhaustMap(() => this.api.getRun(runId)),
      takeWhile(detail => this.isActiveRun(detail.status), true)
    ).subscribe({
      next: detail => {
        const becameTerminal = Boolean(
          this.selectedRunDetail
          && this.isActiveRun(this.selectedRunDetail.status)
          && !this.isActiveRun(detail.status)
        );
        this.selectedRunDetail = detail;
        this.selectedRun = detail;
        this.selectedRunLoading = false;
        this.selectedRunError = '';
        this.runs = this.runs.map(run => run.id === detail.id ? detail : run);
        if (becameTerminal) {
          this.refreshRuns();
        }
      },
      error: error => {
        this.selectedRunError = sageApiErrorMessage(error);
        this.selectedRunLoading = false;
      }
    });
  }

  private reloadSelectedRun(runId: string): void {
    const run = this.runs.find(item => item.id === runId) ?? this.selectedRun;
    if (!run || this.selectedRun?.id !== runId) {
      return;
    }

    this.stopRunPolling();
    this.selectedRun = run;
    this.selectedRunDetail = null;
    this.selectedRunLoading = true;
    this.selectedRunError = '';
    this.startRunPolling(runId);
  }

  private stopRunPolling(): void {
    this.runPollingSubscription?.unsubscribe();
    this.runPollingSubscription = undefined;
  }

  private loadServers(preferred?: { id?: string; name: string; url: string }): void {
    this.serversLoading = true;
    this.serversError = '';
    this.api.listServers().subscribe({
      next: servers => {
        this.servers = servers;
        const preferredServer = preferred?.id
          ? servers.find(server => server.id === preferred.id)
          : preferred
            ? servers
                .filter(server => server.name === preferred.name && server.url === preferred.url)
                .sort((left, right) => right.created_at.localeCompare(left.created_at))[0]
            : undefined;
        if (preferredServer) {
          this.selectedServerId = preferredServer.id;
        } else if (!servers.some(server => server.id === this.selectedServerId)) {
          this.selectedServerId = servers[0]?.id ?? '';
        }
        this.serversLoading = false;
      },
      error: error => {
        this.serversError = sageApiErrorMessage(error);
        this.serversLoading = false;
      }
    });
  }

  private applyStatus(status: SageStatus): void {
    this.status = status;
    this.statusLoading = false;
    if (!this.hasInitializedRunMode) {
      this.runMode = status.llm_available ? 'agent' : 'rules';
      this.hasInitializedRunMode = true;
    } else if (!status.llm_available) {
      this.runMode = 'rules';
    }
  }
}
