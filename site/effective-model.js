/* Default effective model shown on the task console.
   The Pages deploy workflow overwrites this file with the secret-configured
   model name/base URL. Never put API keys in this file — it is public. */
window.SIGNAL_TWIN_MODEL = {
  name: 'gpt-4o-mini',
  baseUrl: 'https://api.openai.com/v1',
  source: 'default',
};
