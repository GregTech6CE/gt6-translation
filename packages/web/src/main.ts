import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';

const app = createApp(App);

app.config.errorHandler = (err, _instance, info) => {
  console.error('[gt6-repl] Vue runtime error:', info, err);
  const root = document.getElementById('app');
  if (root && root.innerText.trim() === '') {
    const detail = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
    const pre = document.createElement('pre');
    pre.style.cssText =
      'margin:16px;padding:12px;background:#fef2f2;color:#991b1b;border:1px solid #fecaca;border-radius:6px;white-space:pre-wrap;font-size:12px;';
    pre.textContent = `GT6 REPL render error (${info}):\n${detail}`;
    root.appendChild(pre);
  }
};

app.config.warnHandler = (msg, _instance, trace) => {
  console.warn('[gt6-repl] Vue warning:', msg, trace);
};

app.mount('#app');
