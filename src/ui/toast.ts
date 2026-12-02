/** Message bref, translucide, qui s'efface seul. (Le vrai journal arrive à l'étape 4.) */
export function showToast(text: string, ms = 9000): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('visible');
  window.setTimeout(() => el.classList.remove('visible'), ms);
}
