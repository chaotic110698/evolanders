/** Message bref, translucide, qui s'efface seul. (Le journal garde la trace des événements importants.) */
let timer = 0;

export function showToast(text: string, ms = 9000): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('visible');
  // Un nouveau message remplace l'ancien : on repart d'une minuterie propre.
  window.clearTimeout(timer);
  timer = window.setTimeout(() => el.classList.remove('visible'), ms);
}
