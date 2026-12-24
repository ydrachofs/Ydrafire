// Provedores de IA com plano gratuito e API compatível com OpenAI
// (/chat/completions). A chave é do usuário, fica só no aparelho (store local)
// e nunca vai para o repositório.
export const PROVIDERS = {
  groq: { label: 'Groq (grátis)', baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'] },
  gemini: { label: 'Google Gemini (grátis)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'] },
  openrouter: { label: 'OpenRouter (modelos :free)', baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    models: ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemini-2.0-flash-exp:free',
      'deepseek/deepseek-chat-v3-0324:free'] },
  cerebras: { label: 'Cerebras (grátis)', baseUrl: 'https://api.cerebras.ai/v1',
    keyUrl: 'https://cloud.cerebras.ai',
    models: ['llama-3.3-70b', 'llama3.1-8b'] },
  mistral: { label: 'Mistral (grátis)', baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    models: ['mistral-small-latest', 'open-mistral-nemo'] },
  custom: { label: 'Personalizado / proxy próprio', baseUrl: '', keyUrl: '', models: [] },
};
