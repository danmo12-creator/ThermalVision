import en from './en.json';
const keys = Object.keys(en).sort((a, b) => b.length - a.length);
const phrases = new RegExp(keys.map((k) => k.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&')).join('|'), 'gu');
let english = false;
export function t(value) {
  if (!english || typeof value !== 'string') return value;
  return value.replace(phrases, (k) => en[k]);
}
// Keep static labels; dynamic panels are rendered from state. Imported file
// names and numeric data are never translated.
export function languageSwitcher(refresh) {
  const labels = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (
      !node.parentElement.closest('script,#language,#filename,#example,#task,#type') &&
      /\p{Script=Han}/u.test(node.data)
    ) {
      const value = node.data;
      labels.push(() => (node.data = t(value)));
    }
  }
  for (const el of document.querySelectorAll('[title],[aria-label]')) {
    for (const attr of ['title', 'aria-label'])
      if (el.hasAttribute(attr)) {
        const value = el.getAttribute(attr);
        labels.push(() => el.setAttribute(attr, t(value)));
      }
  }
  const button = document.getElementById('language'),
    title = document.title;
  button.onclick = () => {
    english = !english;
    button.textContent = english ? '中文' : 'EN';
    document.documentElement.lang = english ? 'en' : 'zh-CN';
    document.title = t(title);
    labels.forEach((fn) => fn());
    refresh();
  };
}
