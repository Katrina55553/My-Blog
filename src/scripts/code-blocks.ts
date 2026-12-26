const languageNames: Record<string, string> = {
  cpp: 'C++', js: 'JavaScript', plaintext: 'Text', text: 'Text',
  python: 'Python', java: 'Java', bash: 'Bash', shell: 'Shell',
  dockerfile: 'Dockerfile', properties: 'Properties', vue: 'Vue',
};

async function copyCode(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);

  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;opacity:0';
  const focus = document.activeElement;
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand('copy')) throw new Error('Copy failed');
  } finally {
    field.remove();
    if (focus instanceof HTMLElement) focus.focus({ preventScroll: true });
  }
}

document.querySelectorAll<HTMLElement>('pre.astro-code:not(.mermaid)').forEach((pre, index) => {
  const code = pre.querySelector('code');
  if (!code) return;

  const block = document.createElement('div');
  block.className = 'code-block';
  const bar = document.createElement('div');
  bar.className = 'code-bar';
  const lang = pre.dataset.language || 'text';
  bar.textContent = languageNames[lang] ?? lang.toUpperCase();

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'code-copy';
  copy.textContent = '复制';
  copy.setAttribute('aria-live', 'polite');
  let reset: number;
  copy.addEventListener('click', async () => {
    window.clearTimeout(reset);
    try {
      await copyCode(code.textContent ?? '');
      copy.textContent = '已复制';
    } catch {
      copy.textContent = '复制失败，请手动复制';
    }
    copy.classList.add('has-result');
    reset = window.setTimeout(() => {
      copy.textContent = '复制';
      copy.classList.remove('has-result');
    }, 3000);
  });
  bar.append(copy);
  pre.replaceWith(block);
  block.append(bar, pre);

  const lines = code.querySelectorAll('.line').length;
  if (lines <= 30) return;

  pre.id ||= `code-block-${index}`;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'code-toggle';
  toggle.setAttribute('aria-controls', pre.id);
  function setExpanded(expanded: boolean) {
    pre.classList.toggle('is-collapsed', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.textContent = expanded ? '收起代码 ↑' : `展开全部 ${lines} 行 ↓`;
  }
  setExpanded(false);
  toggle.addEventListener('click', () => {
    setExpanded(pre.classList.contains('is-collapsed'));
    if (toggle.getBoundingClientRect().top < 0) block.scrollIntoView({ block: 'start' });
  });
  block.append(toggle);
});
