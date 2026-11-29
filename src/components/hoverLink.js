// 수식 ↔ 그림 호버 연결
//
// 그림: scripts/annotate-mlp.mjs 로 만든 SVG(요소마다 data-k="토큰"이 붙음)를 글에 사진처럼 넣으면
//       ![캡션](/images/posts/그림.svg) → <img> 대신 SVG를 본문에 직접 넣어 안쪽 선까지 호버가 닿게 함
// 수식: 아래 매크로로 쓴 항에 같은 토큰이 data-k로 붙음
// 같은 글 안에서 토큰이 이어진 것끼리 함께 빨갛게 표시됨
//
// 토큰: w:l-i-j 가중치 / n:l-i 가중합 / s:l-i Σ / b:l-i 편향 / a:l-i 출력 / x:l-j l층의 j번째 입력
//       f:l-i 활성화 함수 / sf:l-i Σ→f 화살표 / fa:l-i f→a 화살표 / p:j 입력 원

// 수식 매크로 (h = hover). 예: \hw{2}{3}{1} → w^{2}_{3,1}
export const HOVER_MACROS = {
  '\\hw': '\\htmlData{k=w:#1-#2-#3}{w^{#1}_{#2,#3}}',
  '\\hn': '\\htmlData{k=n:#1-#2}{n^{#1}_{#2}}',
  '\\hb': '\\htmlData{k=b:#1-#2}{b^{#1}_{#2}}',
  '\\ha': '\\htmlData{k=a:#1-#2}{a^{#1}_{#2}}',
  // \hx{층}{번호}{보일 글자}: 입력 벡터의 항. 예: \hx{1}{3}{p_3}, \hx{2}{1}{a^1_1}
  '\\hx': '\\htmlData{k=x:#1-#2}{#3}',
};

// KaTeX 옵션: \htmlData 만 허용 (data-* 속성만 붙이는 명령이라 안전)
export const hoverKatexOptions = () => ({
  trust: (ctx) => ctx.command === '\\htmlData',
  macros: { ...HOVER_MACROS }, // KaTeX가 매크로 객체를 고칠 수 있어 매번 새로
});

// 호버한 항목의 대표 토큰 → 함께 빨갛게 할 토큰들 ('-'로 끝나면 그걸로 시작하는 모든 토큰)
function expand(tok) {
  const [type, id = ''] = tok.split(':');
  const [l, i] = id.split('-');
  const sigma = [`s:${l}-${i}`, `w:${l}-${i}-`, `x:${l}-`, `b:${l}-${i}`];
  switch (type) {
    case 'n': // 가중합 → 그 뉴런으로 들어오는 가중치
      return [`n:${l}-${i}`, `w:${l}-${i}-`];
    case 's': // Σ → 가중치 행, 입력, 편향
      return sigma;
    case 'a': // 출력 → 그 출력이 나오기까지 (Σ 전부 + n, f, 화살표)
      return [...sigma, `n:${l}-${i}`, `sf:${l}-${i}`, `f:${l}-${i}`, `fa:${l}-${i}`, `a:${l}-${i}`];
    default:
      return [tok];
  }
}

const matches = (t, pats) => pats.some((p) => (p.endsWith('-') ? t.startsWith(p) : t === p));
const tokensOf = (el) => el.dataset.k.split(' ');

// 이 글 안에서 호버 연결. 정리 함수를 돌려줌
export function linkHover(root, hlClass) {
  let active = null;
  const set = (tok) => {
    if (tok === active) return;
    active = tok;
    root.querySelectorAll(`.${hlClass}`).forEach((n) => n.classList.remove(hlClass));
    if (!tok) return;
    const pats = expand(tok);
    root.querySelectorAll('[data-k]').forEach((el) => {
      const toks = tokensOf(el);
      if (!toks.some((t) => matches(t, pats))) return;
      el.classList.add(hlClass);
      // 빨간 화살표·선이 다른 선에 가려지지 않게 맨 위로 (SVG는 나중에 그린 게 위)
      if (el instanceof SVGGElement && /^(w|sf|fa|b):/.test(toks[0])) el.parentNode.appendChild(el);
    });
  };
  const over = (e) => {
    const el = e.target.closest?.('[data-k]');
    set(el && root.contains(el) ? tokensOf(el)[0] : null);
  };
  const leave = () => set(null);
  root.addEventListener('pointerover', over);
  root.addEventListener('pointerleave', leave);
  return () => {
    root.removeEventListener('pointerover', over);
    root.removeEventListener('pointerleave', leave);
  };
}

// 이 사이트의 .svg 사진 중 data-k가 붙은 것만 본문에 직접 넣음
const svgCache = new Map();
function loadSvg(src) {
  if (!svgCache.has(src)) {
    svgCache.set(
      src,
      fetch(src)
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => '')
    );
  }
  return svgCache.get(src);
}

// 직접 넣는 SVG에서 스크립트·이벤트 속성·javascript: 주소를 뺌
function cleanSvg(text) {
  if (!text.includes('data-k=')) return null;
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName !== 'svg' || doc.querySelector('parsererror')) return null;
  doc.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
  for (const el of doc.querySelectorAll('*')) {
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name) || (/href$/i.test(name) && /^\s*javascript:/i.test(value))) el.removeAttribute(name);
    }
  }
  // LaTeX 수식은 그림 속 이미지라 CSS 색이 안 먹음 → 강조 색으로 칠하는 필터
  // 색은 CSS(--hover-color)가 feFlood에 정함 (Markdown.module.css)
  const defs = svg.querySelector('defs') ?? svg.insertBefore(doc.createElementNS(svg.namespaceURI, 'defs'), svg.firstChild);
  defs.insertAdjacentHTML(
    'beforeend',
    '<filter id="hover-color" color-interpolation-filters="sRGB"><feFlood/><feComposite in2="SourceAlpha" operator="in"/></filter>'
  );
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  return svg.outerHTML;
}

export async function inlineHoverSvgs(root, figureClass) {
  const imgs = [...root.querySelectorAll('img')].filter((img) => {
    const src = img.getAttribute('src') ?? '';
    return /^\/(?!\/)[^?#]*\.svg$/i.test(src);
  });
  await Promise.all(
    imgs.map(async (img) => {
      const html = cleanSvg(await loadSvg(img.getAttribute('src')));
      if (!html || !img.isConnected) return;
      const box = document.createElement('div');
      box.className = figureClass;
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', img.alt);
      box.innerHTML = html;
      img.replaceWith(box);
    })
  );
}
