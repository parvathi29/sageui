import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms'; // Required for ngModel

@Component({
  selector: 'app-export-deploy',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="bg-bg-secondary p-8 rounded-xl shadow-2xl border border-border-default">
      <h2 class="text-2xl font-semibold mb-6 text-text-default">Export & Deploy</h2>
      <p class="text-gray-400 mb-6">Your AI-powered testing control center</p>

      <!-- <app-alert-banner 
        [message]="successMessage" 
        [type]="'success'" 
        (messageChange)="successMessage = $event">
      </app-alert-banner> -->

      <div class="flex justify-around text-center mb-10 p-4 border border-border-default rounded-lg">
        <div>
          <h3 class="text-lg font-medium text-gray-400">Generation Complete</h3>
          <p class="text-3xl font-bold text-text-default mt-1">{{ totalTestCases }}</p>
          <p class="text-sm text-highlight">Total Test Cases</p>
        </div>
        <div class="w-px bg-border-default mx-6"></div>
        <div>
          <h3 class="text-lg font-medium text-gray-400">Automation Scripts</h3>
          <p class="text-3xl font-bold text-text-default mt-1">{{ totalAutomationScripts }}</p>
          <p class="text-sm text-highlight">Scripts Generated</p>
        </div>
      </div>

      <div class="mt-8 pt-6 border-t border-border-default">
        <h3 class="text-text-default font-medium mb-2">Push to Jira</h3>
        <p class="text-xs text-gray-400 mb-3">Direct integration with your project management</p>
        
        <div class="flex space-x-3">
          <input type="url" placeholder="https://your-org.atlassian.net/browse/PROJECT"
            class="flex-grow p-2.5 text-sm rounded-lg border bg-bg-primary border-gray-700 placeholder-gray-500 text-white focus:ring-highlight focus:border-highlight"
            [(ngModel)]="jiraUrl">
         <button
            class="bg-gray-600 text-white px-6 py-2.5 rounded-lg text-sm font-medium cursor-not-allowed opacity-50"
            disabled>
             Push
           </button>
        </div>
      </div>

      <div class="flex justify-start mt-8">
        <button (click)="goBack.emit()" class="text-gray-400 hover:text-primary flex items-center">
          <svg class="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
          Back
        </button>
        <button (click)="startNew.emit()" class="ml-auto bg-gray-700 hover:bg-gray-600 text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors duration-200">
          Start New
        </button>
      </div>
    </div>
  `,
})
export class ExportDeployComponent {
  @Input({ required: true }) totalTestCases: number = 0;
  @Input({ required: true }) totalAutomationScripts: number = 0;
  @Input() storyId?: string;
  @Input() jobId?: string;
  @Output() goBack = new EventEmitter<void>();
  @Output() startNew = new EventEmitter<void>();
  jiraUrl: string = '';
  successMessage: string | null = null;
  isJiraPushing: boolean = false;

  pushToJira(): void {
    if (this.jiraUrl) {
      this.isJiraPushing = true;
      this.successMessage = null; 
      // Simulate API call delay for Jira integration
      setTimeout(() => {
        this.isJiraPushing = false;
        this.successMessage = `Test suite linked/pushed to Jira project: ${this.jiraUrl.split('/').pop()}!`;
        console.log(`Pushed to Jira project: ${this.jiraUrl}`);
      }, 1500); // 1.5s delay for push
    }
  }
}



          // <button (click)="pushToJira()"
          //   class="bg-highlight hover:bg-purple-700 text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors duration-200"
          //   [disabled]="!jiraUrl || isJiraPushing">
          //   <span *ngIf="!isJiraPushing">Push</span>
          //   <span *ngIf="isJiraPushing">Pushing...</span>
          // </button>