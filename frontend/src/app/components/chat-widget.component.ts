import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface Message {
  from: 'bot' | 'user';
  text: string;
}

@Component({
  selector: 'app-chat-widget',
  standalone: true,
  imports: [FormsModule],
  template: `
    <button class="chat-fab" type="button" aria-label="Abrir apoio ao cliente" (click)="open.set(!open())">
      {{ open() ? '✕' : '💬' }}
    </button>

    @if (open()) {
      <div class="chat-panel" role="dialog" aria-label="Apoio Mambos">
        <div class="chat-head">
          <b>🛵 Apoio Mambos</b>
          <button class="icon-close" type="button" aria-label="Fechar" (click)="open.set(false)">✕</button>
        </div>
        <div class="chat-messages" #chatMessages>
          @for (m of messages(); track $index) {
            <div class="bubble" [class.bot]="m.from === 'bot'" [class.user]="m.from === 'user'">{{ m.text }}</div>
          }
        </div>
        <form class="chat-form" (ngSubmit)="send()">
          <input type="text" name="chatText" [value]="draft()" (input)="draft.set($any($event.target).value)"
            placeholder="Escreve uma mensagem..." autocomplete="off">
          <button class="primary-btn" type="submit">Enviar</button>
        </form>
      </div>
    }
  `,
})
export class ChatWidgetComponent {
  readonly open = signal(false);
  readonly draft = signal('');
  readonly messages = signal<Message[]>([
    { from: 'bot', text: 'Olá! 👋 Como podemos ajudar com os teus mambos hoje?' },
  ]);

  send(): void {
    const text = this.draft().trim();
    if (!text) return;
    this.messages.update((list) => [
      ...list,
      { from: 'user', text },
      { from: 'bot', text: 'Obrigado! 🛵 A nossa equipa responde em minutos. Para apoio imediato: +244 923 000 000.' },
    ]);
    this.draft.set('');
  }
}
