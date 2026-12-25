import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SageApiService, sageApiErrorMessage } from '../../../core/services/sage-api.service';

@Component({
  selector: 'app-api-workspace-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <main class="min-h-screen flex items-center justify-center bg-bg-primary p-6 text-text-default">
      <section class="w-full max-w-md rounded-3xl border border-border-default bg-bg-secondary p-8 shadow-2xl">
        <div class="mb-8 text-center">
          <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-highlight text-white font-black">S</div>
          <h1 class="mt-4 text-2xl font-black text-text-default">Sage Script</h1>
          <p class="mt-1 text-xs font-bold uppercase tracking-widest text-gray-500">API Testing workspace</p>
        </div>

        <form class="space-y-5" (ngSubmit)="submit()">
          <div>
            <label for="sage-username" class="block text-xs font-black uppercase tracking-widest text-gray-500">Username</label>
            <input id="sage-username" [(ngModel)]="username" name="username" autocomplete="username" required
                   class="mt-2 w-full rounded-xl border border-border-default bg-bg-primary px-4 py-3 text-text-default outline-none focus:border-highlight">
          </div>
          <div>
            <label for="sage-password" class="block text-xs font-black uppercase tracking-widest text-gray-500">Password</label>
            <input id="sage-password" [(ngModel)]="password" name="password" type="password"
                   autocomplete="current-password" required
                   class="mt-2 w-full rounded-xl border border-border-default bg-bg-primary px-4 py-3 text-text-default outline-none focus:border-highlight">
          </div>

          <p *ngIf="error" class="text-sm text-red-500" role="alert">{{ error }}</p>
          <button type="submit" [disabled]="isSubmitting"
                  class="w-full rounded-xl bg-highlight px-5 py-3 text-sm font-black text-white disabled:cursor-wait disabled:opacity-60"
                  [attr.aria-busy]="isSubmitting">
            {{ isSubmitting ? 'Signing in…' : 'Sign in' }}
          </button>
        </form>
      </section>
    </main>
  `
})
export class ApiWorkspaceLoginComponent {
  @Output() loginSuccess = new EventEmitter<void>();

  username = '';
  password = '';
  error = '';
  isSubmitting = false;

  constructor(private readonly api: SageApiService) {}

  submit(): void {
    if (this.isSubmitting || !this.username.trim() || !this.password) {
      return;
    }

    this.isSubmitting = true;
    this.error = '';
    this.api.login({ username: this.username.trim(), password: this.password }).subscribe({
      next: () => {
        this.password = '';
        this.isSubmitting = false;
        this.loginSuccess.emit();
      },
      error: error => {
        this.error = sageApiErrorMessage(error);
        this.isSubmitting = false;
      }
    });
  }
}
