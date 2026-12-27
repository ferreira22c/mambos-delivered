import { Component, inject, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AiModalComponent } from './components/ai-modal.component';
import { AuthModalComponent } from './components/auth-modal.component';
import { CartDrawerComponent } from './components/cart-drawer.component';
import { ChatWidgetComponent } from './components/chat-widget.component';
import { FooterComponent } from './components/footer.component';
import { HeaderComponent } from './components/header.component';
import { LocationModalComponent } from './components/location-modal.component';
import { ToastComponent } from './components/toast.component';
import { environment } from '../environments/environment';
import { ApiService, BACKEND_OFFLINE_MESSAGE } from './services/api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    HeaderComponent,
    FooterComponent,
    CartDrawerComponent,
    LocationModalComponent,
    AuthModalComponent,
    AiModalComponent,
    ChatWidgetComponent,
    ToastComponent,
  ],
  template: `
    @if (api.offline()) {
      <div class="backend-banner" role="alert">
        ⚠️ {{ offlineMessage }}
        <button type="button" (click)="retryBackend()">Tentar novamente</button>
      </div>
    }

    <app-header />
    <router-outlet />
    <app-footer />

    <app-cart-drawer />
    <app-location-modal />
    <app-auth-modal />
    <app-ai-modal />
    <app-chat-widget />
    <app-toast />
  `,
})
export class App implements OnInit {
  readonly api = inject(ApiService);
  readonly offlineMessage = BACKEND_OFFLINE_MESSAGE;

  ngOnInit(): void {
    this.api.health().subscribe({
      next: () => this.api.backendOnline.set(true),
      error: () => this.api.backendOnline.set(false),
    });

    if (
      environment.production &&
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      location.protocol.startsWith('http')
    ) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  retryBackend(): void {
    this.api.backendOnline.set(true);
    this.api.health().subscribe({
      next: () => this.api.backendOnline.set(true),
      error: () => this.api.backendOnline.set(false),
    });
  }
}
