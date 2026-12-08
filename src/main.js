import { App } from './core/App.js';

try {
  window.zeroBrick = new App();
} catch (error) {
  console.error(error);
  const root=document.getElementById('app');
  const note=document.createElement('div');
  note.style.cssText='position:absolute;z-index:100;inset:0;display:grid;place-items:center;background:#0d130f;color:#eaf3e2;padding:30px;text-align:center;font:14px system-ui';
  note.textContent='Не удалось запустить 3D-движок. Проверь подключение к интернету для загрузки Three.js и открой игру через локальный сервер или HTTPS-хостинг.';
  root.appendChild(note);
}
