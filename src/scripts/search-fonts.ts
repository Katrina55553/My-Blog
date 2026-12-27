// Read the ranges already shipped by the build instead of sending a second glyph index.
export function createFontFallback(weight: '400' | '600') {
  const template = document.querySelector<HTMLTemplateElement>(`template[data-cjk-weight="${weight}"]`);
  if (!template) return () => {}; // Development or a page already using this weight.

  const covered = new Set<number>();
  document.fonts?.forEach(face => {
    if (face.family.replace(/["']/g, '') !== 'Noto Serif SC Site' || face.weight !== weight) return;
    for (const [, start, end] of face.unicodeRange.matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/gi)) {
      const last = parseInt(end ?? start, 16);
      for (let code = parseInt(start, 16); code <= last; code++) covered.add(code);
    }
  });

  return (text: string) => {
    if (!template.content.childElementCount) return;
    for (const char of text) {
      if (/[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u.test(char) && !covered.has(char.codePointAt(0)!)) {
        document.head.append(template.content);
        return;
      }
    }
  };
}
