import { Routes } from '@angular/router';
import { AdminPage } from './pages/admin.page';
import { CheckoutPage } from './pages/checkout.page';
import { HomePage } from './pages/home.page';
import { OrderConfirmationPage } from './pages/order-confirmation.page';
import { OrdersPage } from './pages/orders.page';
import { PartnerPage } from './pages/partner.page';
import { ProfilePage } from './pages/profile.page';
import { StorePage } from './pages/store.page';

export const routes: Routes = [
  { path: '', component: HomePage, title: 'Mambos Delivered — Os teus mambos, entregues já' },
  { path: 'loja/:id', component: StorePage, title: 'Loja — Mambos Delivered' },
  { path: 'checkout', component: CheckoutPage, title: 'Finalizar encomenda — Mambos Delivered' },
  { path: 'encomenda/:code', component: OrderConfirmationPage, title: 'Encomenda — Mambos Delivered' },
  { path: 'encomendas', component: OrdersPage, title: 'As minhas encomendas — Mambos Delivered' },
  { path: 'perfil', component: ProfilePage, title: 'A minha conta — Mambos Delivered' },
  { path: 'parceiro', component: PartnerPage, title: 'Área do Parceiro — Mambos Delivered' },
  { path: 'admin', component: AdminPage, title: 'Painel Administrativo — Mambos Delivered' },
  { path: '**', redirectTo: '' },
];
