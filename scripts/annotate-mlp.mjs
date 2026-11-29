// 사용법: node scripts/annotate-mlp.mjs <장면.excalidraw> <그림.svg> <결과.svg>
// SVG 최상위 <g>를 JSON 요소 순서대로 짝짓고(오프셋 일치로 검증), 요소마다 호버용 토큰을 data-k로 붙인다.
import fs from 'node:fs';
import { computeTags } from './mlpKeys.mjs';

const [jsonPath, svgPath, outPath] = process.argv.slice(2);
const scene = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
let svg = fs.readFileSync(svgPath, 'utf8');
const els = scene.elements.filter(e => !e.isDeleted);
const { tags, warnings } = computeTags(scene);

// 최상위 <g>의 위치와 translate 찾기
const re = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g;
let depth = 0, m, cur = null;
const groups = [];
while ((m = re.exec(svg))) {
  const [whole, close, tag, attrs, self] = m;
  if (close) { depth--; continue; }
  if (depth === 1 && tag === 'g') { cur = { at: m.index, attrs, inner: null }; groups.push(cur); }
  else if (depth === 2 && cur && !cur.inner && tag === 'g') cur.inner = attrs;
  else if (depth === 1) cur = null;
  if (!self) depth++;
}
if (groups.length !== els.length) throw new Error(`요소 수 불일치: JSON ${els.length}, SVG ${groups.length}`);

const tr = a => { const x = /translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/.exec(a || ''); return x && [+x[1], +x[2]]; };
let off = null;
groups.forEach((g, i) => {
  const p = tr(g.attrs) || tr(g.inner);
  if (!p) throw new Error(`${i}번째 <g>에 translate 없음`);
  const d = [p[0] - els[i].x, p[1] - els[i].y];
  off ??= d;
  if (Math.abs(d[0] - off[0]) > 0.5 || Math.abs(d[1] - off[1]) > 0.5) throw new Error(`${i}번째 요소(${els[i].id})에서 매칭 어긋남`);
});

// 뒤에서부터 삽입해야 앞쪽 인덱스가 안 밀린다
let n = 0;
for (let i = groups.length - 1; i >= 0; i--) {
  const t = tags.get(els[i].id);
  if (!t) continue;
  const at = groups[i].at + 2; // "<g" 바로 뒤
  svg = svg.slice(0, at) + ` data-k="${t.join(' ')}"` + svg.slice(at);
  n++;
}
fs.writeFileSync(outPath, svg);
console.log(`검증 통과: ${els.length}개 요소, 오프셋 (${off.map(v => v.toFixed(1)).join(', ')})`);
console.log(`data-k ${n}개 붙임 → ${outPath}`);
for (const w of warnings) console.log(`  주의: ${w.id} ${w.msg}`);
