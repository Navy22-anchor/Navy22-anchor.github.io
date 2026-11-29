import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Marked } from 'marked';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { imagesVersion, localImageUrl, subscribeImages } from '../data/localImages.js';
import { hoverKatexOptions, inlineHoverSvgs, linkHover } from './hoverLink.js';
import { linkTabs } from './tabs.js';
import styles from './Markdown.module.css';

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// javascript: 같은 위험한 주소는 막음
const safeUrl = (href = '') => (/^\s*(javascript|vbscript|data:(?!image\/))/i.test(href) ? '#' : href);

// 글 안의 HTML은 안전한 것만 살림 (나머지 태그·속성은 글자로 보여 줌)
//   <img src width height align alt>  : 사진 주소는 https:// 이거나 이 사이트(/로 시작)만
//   <span style="color: …">           : 글자 색만
//   <br>
const ATTR = /([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const SIZE = /^\d+(\.\d+)?(%|px)?$/;
const ALIGN = /^(left|right|center|middle|top|bottom)$/i;
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|rgba|hsl|hsla)\([\d\s.,%/]+\))$/i;

function attrsOf(source) {
  const attrs = {};
  for (const m of source.matchAll(ATTR)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

function safeTag(tag) {
  const m = /^<(\/?)([a-zA-Z]+)([^>]*?)\/?>$/.exec(tag);
  if (!m) return null;
  const [, closing, rawName, rest] = m;
  const name = rawName.toLowerCase();
  if (name === 'br' && !closing) return '<br>';
  if (name === 'span') {
    if (closing) return '</span>';
    const color = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(attrsOf(rest).style ?? '')?.[1].trim();
    return color && COLOR.test(color) ? `<span style="color: ${color}">` : '<span>';
  }
  if (name === 'img' && !closing) {
    const a = attrsOf(rest);
    const src = (a.src ?? '').trim();
    if (!/^(https:\/\/|\/(?!\/))/i.test(src)) return null;
    let out = `<img src="${escapeHtml(localImageUrl(src) ?? src)}" alt="${escapeHtml(a.alt ?? '')}" loading="lazy"`;
    if (SIZE.test(a.width ?? '')) out += ` width="${a.width}"`;
    // % 높이는 뺌: 본문(flex 칸)에서는 문단 높이에 대한 %로 계산돼 사진 아래에 큰 빈칸이 생김.
    // velog처럼 폭과 사진 비율로 높이를 정함
    if (SIZE.test(a.height ?? '') && !a.height.endsWith('%')) out += ` height="${a.height}"`;
    if (ALIGN.test(a.align ?? '')) out += ` align="${a.align.toLowerCase()}"`;
    return `${out}>`;
  }
  return null;
}

// 태그마다 안전한지 보고, 아니면 글자로. 태그 밖 글자도 그대로 글자로
const safeHtml = (text) =>
  text
    .split(/(<[^<>]*>)/)
    .map((part) => (part.startsWith('<') ? (safeTag(part) ?? escapeHtml(part)) : escapeHtml(part)))
    .join('');

// \hw{2}{3}{1} 같은 호버 매크로를 쓸 수 있게 (hoverLink.js)
const math = (text, displayMode) =>
  katex.renderToString(text, { displayMode, throwOnError: false, ...hoverKatexOptions() });

const marked = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    // $$ 수식 $$ → 가운데 정렬 수식 블록
    {
      name: 'blockMath',
      level: 'block',
      start: (src) => src.indexOf('$$'),
      tokenizer(src) {
        const m = /^\$\$([\s\S]+?)\$\$[^\S\n]*(?:\n|$)/.exec(src);
        if (m) return { type: 'blockMath', raw: m[0], text: m[1].trim() };
      },
      renderer: (token) => `<div class="${styles.math}">${math(token.text, true)}</div>`,
    },
    // $수식$ → 문장 안 수식
    {
      name: 'inlineMath',
      level: 'inline',
      start: (src) => src.indexOf('$'),
      tokenizer(src) {
        const m = /^\$([^$\n]+?)\$/.exec(src);
        if (m) return { type: 'inlineMath', raw: m[0], text: m[1] };
      },
      renderer: (token) => math(token.text, false),
    },
    // :::tabs
    // @@ Python
    // (탭 내용: 글·코드·수식 아무거나)
    // @@ TypeScript
    // …
    // :::
    // → 탭 버튼 줄 + 탭마다 내용 칸. 처음엔 첫 번째 탭만 보임 (바꾸기는 tabs.js)
    // 코드 블록(```) 안의 @@, ::: 줄은 탭 표시로 보지 않음
    {
      name: 'tabs',
      level: 'block',
      start: (src) => src.match(/^:::tabs[^\S\n]*$/m)?.index,
      tokenizer(src) {
        const lines = src.split('\n');
        if (!/^:::tabs[^\S\n]*$/.test(lines[0])) return undefined;
        const tabs = [];
        let fence = null;
        let end = -1;
        for (let n = 1; n < lines.length; n += 1) {
          const line = lines[n];
          const f = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
          if (f && (!fence || (f[0] === fence[0] && f.length >= fence.length))) fence = fence ? null : f;
          if (fence) {
            tabs.at(-1)?.body.push(line);
            continue;
          }
          if (/^:::[^\S\n]*$/.test(line)) {
            end = n;
            break;
          }
          const head = /^@@[^\S\n]+(.+?)\s*$/.exec(line);
          if (head) tabs.push({ label: head[1], body: [] });
          else tabs.at(-1)?.body.push(line);
        }
        if (end < 0 || !tabs.length) return undefined;
        return {
          type: 'tabs',
          raw: lines.slice(0, end + 1).join('\n') + (end + 1 < lines.length ? '\n' : ''),
          tabs: tabs.map(({ label, body }) => ({ label, tokens: this.lexer.blockTokens(body.join('\n').trim(), []) })),
        };
      },
      renderer(token) {
        const id = `${tabPrefix}-${tabGroupCount++}`;
        const buttons = token.tabs
          .map(
            (tab, i) =>
              `<button type="button" role="tab" class="${styles.tab}" id="${id}-tab-${i}" aria-controls="${id}-panel-${i}" ` +
              `aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-tab="${escapeHtml(tab.label)}">${escapeHtml(tab.label)}</button>`
          )
          .join('');
        const panels = token.tabs
          .map(
            (tab, i) =>
              `<div role="tabpanel" class="${styles.tabPanel}" id="${id}-panel-${i}" aria-labelledby="${id}-tab-${i}"${i ? ' hidden' : ''}>` +
              `${this.parser.parse(tab.tokens)}</div>`
          )
          .join('');
        return `<div class="${styles.tabs}" data-tabs><div class="${styles.tabList}" role="tablist">${buttons}</div>${panels}</div>\n`;
      },
    },
    // <cite ref="N">문장</cite> → 점선 밑줄 + 끝에 위첨자 숫자 동그라미 (참고문헌 N번)
    // data-cite: 글 안에서 몇 번째 인용인지 (글쓰기 화면에서 눌러 고를 때 씀)
    {
      name: 'cite',
      level: 'inline',
      start: (src) => src.indexOf('<cite'),
      tokenizer(src) {
        const m = /^<cite ref="(\d+)">([\s\S]+?)<\/cite>/.exec(src);
        if (m) return { type: 'cite', raw: m[0], ref: m[1], tokens: this.lexer.inlineTokens(m[2]) };
      },
      renderer(token) {
        const i = citeCount++;
        return (
          `<span class="${styles.cite}" data-cite="${i}">${this.parser.parseInline(token.tokens)}</span>` +
          `<sup class="${styles.citeBadge}" data-cite="${i}" aria-label="참고문헌 ${token.ref}">${token.ref}</sup>`
        );
      },
    },
  ],
  renderer: {
    // 글 안의 HTML: 안전한 태그만 살림. 블록(줄 전체가 HTML)은 감싸서 사진을 양옆으로 띄울 수 있게
    html: ({ text, block }) => (block ? `<div class="${styles.htmlBlock}">${safeHtml(text)}</div>` : safeHtml(text)),
    // ![캡션](주소) → 사진 + "사진 N. 캡션". 번호는 글 안의 순서대로 자동 (캡션이 비어 있으면 "사진 N"만)
    // 직접 올린 사진이 아직 이 브라우저에만 있으면 그걸 보여 줌
    image({ href, text }) {
      photoCount += 1;
      const label = `<span class="${styles.photoNumber}">사진 ${photoCount}${text ? '.' : ''}</span>`;
      const caption = `<figcaption>${label}${text ? ` ${escapeHtml(text)}` : ''}</figcaption>`;
      const src = localImageUrl(href) ?? safeUrl(href);
      return `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(text)}" loading="lazy">${caption}</figure>`;
    },
    link({ href, tokens }) {
      const url = safeUrl(href);
      const external = /^https?:/i.test(url) ? ' target="_blank" rel="noreferrer"' : '';
      return `<a href="${escapeHtml(url)}"${external}>${this.parser.parseInline(tokens)}</a>`;
    },
    // 사진만 있는 문단은 <p>로 감싸지 않음
    paragraph({ tokens }) {
      const inner = this.parser.parseInline(tokens);
      return tokens.length === 1 && tokens[0].type === 'image' ? inner : `<p>${inner}</p>\n`;
    },
  },
});

// 지금 그리는 글에서 몇 번째 사진인지
let photoCount = 0;
let citeCount = 0;
// 탭 묶음 번호 (버튼·내용 칸의 id). 글쓰기 화면처럼 한 화면에 본문이 둘 있어도 안 겹치게 앞에 임의 글자
let tabGroupCount = 0;
let tabPrefix = 'tabs';

// 본문 갱신: 통째로 갈아 끼우지 않고, 바뀐 블록(문단·사진·수식…)만 바꿈
// 통째로 바꾸면 글자 하나 칠 때마다 사진·그림이 새로 만들어져 잠깐 높이가 0이 됐다가 커지고,
// 그 사이 브라우저가 스크롤 위치를 맞추느라 미리보기가 아래로 밀림
// 블록마다 처음 받은 HTML을 기억해 두고 비교 (호버 그림처럼 넣은 뒤 DOM이 바뀌어도 같은 블록으로 봄)
const blockHtml = new WeakMap();
const keyOf = (node) => blockHtml.get(node) ?? (node.nodeType === 1 ? node.outerHTML : node.textContent);

// 스크롤 위치 붙잡기: 바뀌지 않는 블록 하나를 기준으로 삼아, 고친 뒤 그 블록이 화면에서 같은 자리에 오게 스크롤을 맞춤
// 브라우저의 자동 맞춤(scroll anchoring)은 탭·그림처럼 그린 뒤에 높이가 바뀌는 블록에서 어긋나 아래로 밀리므로 끄고(Write.module.css) 직접 함
// 기준: 화면 맨 위에 보이는 블록, 그게 바뀐 블록이면 그 위의 안 바뀐 블록 (고치는 블록은 아래로 늘어남)
function scrollerOf(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement;
}

function holdScroll(root, keep) {
  const scroller = scrollerOf(root);
  const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  const blocks = [...root.children];
  const first = blocks.findIndex((n) => n.getBoundingClientRect().bottom > top);
  if (first < 0) return () => {};
  const anchor =
    blocks.slice(0, first + 1).reverse().find((n) => keep.has(n)) ?? blocks.slice(first).find((n) => keep.has(n));
  if (!anchor) return () => {};
  const y = anchor.getBoundingClientRect().top;
  return () => {
    if (!anchor.isConnected) return;
    const moved = anchor.getBoundingClientRect().top - y;
    if (Math.abs(moved) >= 0.5) scroller.scrollTop += moved;
  };
}

// 고친 뒤 스크롤을 되돌리는 함수를 돌려줌
function patchBlocks(root, html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const fresh = [...tpl.content.childNodes];
  // 같은 HTML의 기존 블록을 순서대로 다시 씀
  const reusable = new Map();
  for (const node of root.childNodes) {
    const key = keyOf(node);
    if (!reusable.has(key)) reusable.set(key, []);
    reusable.get(key).push(node);
  }
  const nodes = fresh.map((node) => {
    const key = keyOf(node);
    const old = reusable.get(key)?.shift();
    if (old) return old;
    blockHtml.set(node, key);
    return node;
  });
  const keep = new Set(nodes);
  const restore = holdScroll(root, keep);
  for (const node of [...root.childNodes]) if (!keep.has(node)) node.remove();
  nodes.forEach((node, i) => {
    if (root.childNodes[i] !== node) root.insertBefore(node, root.childNodes[i] ?? null);
  });
  restore();
  return restore;
}

export default function Markdown({ source, className = '' }) {
  const images = useSyncExternalStore(subscribeImages, imagesVersion);
  // 탭 id 앞 글자: 본문마다 하나로 고정 (글을 고칠 때마다 바뀌면 탭 묶음이 매번 새 블록이 됨)
  const prefix = useRef(null);
  prefix.current ??= `tabs-${Math.random().toString(36).slice(2, 7)}`;
  const html = useMemo(() => {
    photoCount = 0; // 글마다 사진 1부터
    citeCount = 0;
    tabGroupCount = 0;
    tabPrefix = prefix.current;
    return marked.parse(source ?? '');
  }, [source, images]);
  const ref = useRef(null);
  const restoreScroll = useRef(() => {});
  useLayoutEffect(() => {
    if (ref.current) restoreScroll.current = patchBlocks(ref.current, html);
  }, [html]);
  // 호버 그림(data-k가 붙은 SVG)을 본문에 넣고, 수식 ↔ 그림 호버를 이어 줌
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let live = true;
    // 탭(기억한 탭으로 바뀜)·호버 그림(사진이 SVG로 바뀜)도 높이를 바꾸므로 그 뒤에도 스크롤을 맞춤
    const restore = restoreScroll.current;
    inlineHoverSvgs(root, styles.hoverFigure).then(() => live && restore());
    const unlinkHover = linkHover(root, styles.hl);
    const unlinkTabs = linkTabs(root);
    restore();
    return () => {
      live = false;
      unlinkHover();
      unlinkTabs();
    };
  }, [html]);
  // data-markdown: 글 읽기 화면 목차(PostToc)가 이 안의 제목을 찾음
  return (
    <div ref={ref} className={`${styles.markdown} ${className}`} data-markdown />
  );
}
