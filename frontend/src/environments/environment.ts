export const environment = {
  production: false,
  /**
   * Define o Google OAuth Client ID para ativar o botão "Continuar com Google".
   * Pode também ser configurado em runtime sem rebuild:
   *   - window.MAMBOS_CONFIG = { googleClientId: '...' }
   *   - ou <meta name="google-client-id" content="..."> no index.html
   */
  googleClientId: '',
};
