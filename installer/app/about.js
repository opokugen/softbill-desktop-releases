'use strict';
window.desktop.state().then(s => { if (s) document.getElementById('version').textContent = s.version; });
for (const id of ['website','close']) document.getElementById(id).addEventListener('click', () => window.desktop.action(id));
document.getElementById('close').focus();
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    void window.desktop.action('close');
  }
});
