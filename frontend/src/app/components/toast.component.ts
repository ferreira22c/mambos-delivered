import { Component, inject } from '@angular/core';
import { ToastService } from '../services/toast.service';

@Component({
  selector: 'app-toast',
  standalone: true,
  template: `
    @if (toast.message()) {
      <div class="toast" [class.error]="toast.kind() === 'error'" [class.success]="toast.kind() === 'success'"
        role="status" aria-live="polite">{{ toast.message() }}</div>
    }
  `,
})
export class ToastComponent {
  readonly toast = inject(ToastService);
}
