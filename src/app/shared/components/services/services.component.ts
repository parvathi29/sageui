import { Component, EventEmitter, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ThemeService } from '../../../core/services/theme.service';

@Component({
  selector: 'app-services',
  standalone: true,
  imports: [CommonModule],
  template: `
      <div class="min-h-screen w-full bg-bg-primary text-text-default">
        <header class="sticky top-0 z-20 border-b border-border-default bg-bg-secondary/90 backdrop-blur-md">
          <div class="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6 md:px-12">
            <div class="flex min-w-0 items-center gap-4">
              <img src="/assets/Sagescript-logo.png" alt="SageScript Logo" class="h-9 w-auto">
              <span class="hidden h-7 w-px bg-border-default sm:block" aria-hidden="true"></span>
              <nav aria-label="Current location" class="hidden truncate text-xs font-bold text-gray-500 sm:block">
                <span>Workspace</span>
                <span class="mx-2 text-gray-400" aria-hidden="true">/</span>
                <span class="text-text-default" aria-current="page">Services</span>
              </nav>
            </div>

            <div class="flex shrink-0 items-center gap-2">
              <button type="button" (click)="returnToLanding.emit()"
                      class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border-default px-2.5 text-xs font-bold text-text-default transition-colors hover:text-highlight focus:outline-none focus:ring-2 focus:ring-highlight/50 sm:px-3"
                      aria-label="Return to landing page">
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 12H5m0 0 7 7m-7-7 7-7"/>
                </svg>
                <span class="hidden sm:inline">Landing page</span>
              </button>
              <button type="button" (click)="theme.toggleTheme()"
                      class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-default text-gray-500 transition-colors hover:text-highlight focus:outline-none focus:ring-2 focus:ring-highlight/50"
                      [attr.aria-label]="theme.isDarkTheme() ? 'Switch to light theme' : 'Switch to dark theme'">
                <svg *ngIf="theme.isDarkTheme()" class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364-.707-.707M6.343 6.343l-.707-.707m12.728 0-.707.707M6.343 17.657l.707.707M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"/>
                </svg>
                <svg *ngIf="!theme.isDarkTheme()" class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 0 1 8.646 3.646 9.003 9.003 0 0 0 12 21a9.003 9.003 0 0 0 8.354-5.646Z"/>
                </svg>
              </button>
            </div>
          </div>
        </header>

        <main class="px-6 py-10 md:px-12 md:py-12">
          <div class="mx-auto w-full max-w-6xl animate-fade-in">
            <div class="mb-10">
              <p class="mb-3 text-xs font-black uppercase tracking-[0.25em] text-highlight">SageScript Services</p>
              <h1 class="text-4xl font-black tracking-tight text-text-default md:text-5xl">Choose a testing service</h1>
              <p class="mt-4 max-w-2xl text-gray-500">
                Select the service you want to work with. API Testing is ready to explore in the new dashboard.
              </p>
          </div>

            <div class="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
              <button
                *ngFor="let service of services"
                type="button"
                (click)="selectService(service)"
                [disabled]="!service.available"
                class="group min-h-56 rounded-3xl border p-7 text-left transition-all"
                [ngClass]="service.available
                  ? 'bg-bg-secondary border-border-default hover:border-highlight/60 hover:-translate-y-1 hover:shadow-2xl'
                  : 'bg-bg-secondary/40 border-border-default opacity-55 cursor-not-allowed'"
              >
                <div class="flex items-start justify-between">
                  <div class="flex h-14 w-14 items-center justify-center rounded-2xl"
                       [ngClass]="service.available ? 'bg-highlight/10 text-highlight' : 'bg-bg-primary text-gray-500'">
                    <svg class="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <ng-container [ngSwitch]="service.id">
                        <path *ngSwitchCase="'api-testing'" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                              d="M8 3h8m-4 0v18M5 8l-3 4 3 4m14-8 3 4-3 4M9 12h6"/>
                        <path *ngSwitchCase="'functional-testing'" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                              d="m9 12 2 2 4-4m5.618-4.016A11.955 11.955 0 0 1 12 2.944a11.955 11.955 0 0 1-8.618 2.04"/>
                      </ng-container>
                    </svg>
                  </div>
                  <span *ngIf="!service.available"
                        class="rounded-full border border-border-default px-3 py-1 text-[9px] font-black uppercase tracking-widest text-gray-500">
                    Coming Soon
                  </span>
                </div>

                <h2 class="mt-6 text-xl font-black text-text-default transition-colors group-hover:text-highlight">
                  {{ service.title }}
                </h2>
                <p class="mt-2 text-sm leading-relaxed text-gray-500">{{ service.description }}</p>

                <div *ngIf="service.available" class="mt-6 flex items-center text-xs font-black uppercase tracking-widest text-highlight">
                  Open dashboard
                  <svg class="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path d="M13 7l5 5m0 0-5 5m5-5H6" stroke-width="2"/>
                  </svg>
                </div>
              </button>
            </div>
          </div>
        </main>
      </div>
  `,
  styles: [`
    .animate-fade-in { animation: fadeIn 0.2s ease-out; }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
  `]
})
export class ServicesComponent {
  @Output() serviceSelected = new EventEmitter<string>();
  @Output() returnToLanding = new EventEmitter<void>();

  constructor(readonly theme: ThemeService) {}

  services = [
    {
      id: 'api-testing',
      title: 'API Testing',
      description: 'Build requests, organize collections, configure environments, and review API test assets.',
      available: true
    },
    {
      id: 'functional-testing',
      title: 'Functional Testing',
      description: 'Generate end-to-end functional test cases and automation scripts from requirements.',
      available: false
    }
  ];

  selectService(service: { id: string; available: boolean }): void {
    if (service.available) {
      this.serviceSelected.emit(service.id);
    }
  }
}
