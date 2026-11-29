// Excalidraw 장면(JSON)에서 가중치 화살표마다 "층-받는뉴런-보내는뉴런" 키를 계산한다.
// 화살표 끝이 도형에 안 붙었거나 Σ 위의 LaTeX 이미지에 붙은 경우는 좌표로 보완하고 warnings에 기록한다.
export function computeKeys(scene, { colGap = 60, snap = 40 } = {}) {
  const els = scene.elements.filter(e => !e.isDeleted);
  const byId = new Map(els.map(e => [e.id, e]));
  const center = e => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });
  const inside = (p, e, pad = 0) => p.x >= e.x - pad && p.x <= e.x + e.width + pad && p.y >= e.y - pad && p.y <= e.y + e.height + pad;
  const rects = els.filter(e => e.type === 'rectangle');
  const warnings = [];

  // 이미지(LaTeX)가 사각형 안에 있으면 그 사각형으로 본다
  const resolve = id => {
    const e = byId.get(id);
    if (e?.type === 'image') {
      const r = rects.find(r => inside(center(e), r));
      if (r) return r.id;
    }
    return id;
  };
  // 끝점이 안 붙은 경우: 끝점 근처의 사각형을 찾는다
  const nearRect = p => rects.find(r => inside(p, r, snap))?.id;

  const arrows = [];
  for (const a of els.filter(e => e.type === 'arrow')) {
    const pts = a.points || [[0, 0]];
    const startP = { x: a.x + pts[0][0], y: a.y + pts[0][1] };
    const endP = { x: a.x + pts.at(-1)[0], y: a.y + pts.at(-1)[1] };
    let s = a.startBinding?.elementId, t = a.endBinding?.elementId;
    if (!t) { t = nearRect(endP); if (t) warnings.push({ id: a.id, msg: '끝이 안 붙어 있어 좌표로 보완' }); }
    if (!s) { s = nearRect(startP); if (s) warnings.push({ id: a.id, msg: '시작이 안 붙어 있어 좌표로 보완' }); }
    if (!s || !t) continue;
    const rs = resolve(s), rt = resolve(t);
    if (rt !== t) warnings.push({ id: a.id, msg: 'Σ 안의 수식 이미지에 붙어 있어 Σ 박스로 보정' });
    arrows.push({ id: a.id, s: rs, t: rt });
  }

  const inCount = new Map();
  for (const a of arrows) inCount.set(a.t, (inCount.get(a.t) || 0) + 1);
  const weights = arrows.filter(a => inCount.get(a.t) >= 2);

  const grid = ids => {
    const items = [...new Set(ids)].map(id => ({ id, ...center(byId.get(id)) })).sort((p, q) => p.x - q.x);
    const cols = [];
    for (const it of items) {
      const last = cols.at(-1);
      if (last && it.x - last.at(-1).x < colGap) last.push(it); else cols.push([it]);
    }
    const pos = new Map();
    cols.forEach((col, c) => col.sort((p, q) => p.y - q.y).forEach((it, r) => pos.set(it.id, { col: c, row: r + 1 })));
    return pos;
  };
  const tgt = grid(weights.map(a => a.t));
  const src = grid(weights.map(a => a.s));

  const keys = new Map();
  for (const a of weights) {
    const T = tgt.get(a.t), S = src.get(a.s);
    keys.set(a.id, `${T.col + 1}-${T.row}-${S.row}`);
  }
  return { keys, tgt, src, inCount, warnings };
}

// 그림의 요소마다 호버용 토큰을 붙인다. 한 요소가 여러 토큰을 가질 수 있고 첫 번째가 대표 토큰이다.
//   w:l-i-j  가중치 화살표        s:l-i  Σ 박스(+안의 Σ 수식)     n:l-i  Σ→f 위의 n 라벨
//   f:l-i    f 박스(+안의 f 수식)  sf:l-i Σ→f 화살표              fa:l-i f→a 화살표
//   a:l-i    a 라벨               b:l-i  바이어스 원·선·라벨         p:j    입력 원
//   x:l-j    l층의 j번째 입력(p 또는 이전 층 a)
export function computeTags(scene, opts) {
  const { keys, tgt, src, warnings } = computeKeys(scene, opts);
  const els = scene.elements.filter(e => !e.isDeleted);
  const byId = new Map(els.map(e => [e.id, e]));
  const center = e => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });
  const inside = (p, e, pad = 0) => p.x >= e.x - pad && p.x <= e.x + e.width + pad && p.y >= e.y - pad && p.y <= e.y + e.height + pad;
  const rects = els.filter(e => e.type === 'rectangle');
  const rectOf = id => { const e = byId.get(id); if (!e) return null; if (e.type === 'rectangle') return e; return rects.find(r => inside(center(e), r)) || e; };
  const arrows = els.filter(e => e.type === 'arrow' && e.startBinding);

  const tags = new Map();
  const add = (id, t) => { if (!tags.has(id)) tags.set(id, []); if (!tags.get(id).includes(t)) tags.get(id).push(t); };
  const addWithInner = (rect, t) => { add(rect.id, t); for (const e of els) if (e.type === 'image' && inside(center(e), rect)) add(e.id, t); };

  for (const [id, k] of keys) add(id, `w:${k}`);
  for (const [id, { col, row }] of src) {
    const e = byId.get(id);
    if (col === 0) add(id, `p:${row}`);
    add(id, `x:${col + 1}-${row}`);
    if (e.type === 'rectangle') addWithInner(e, `x:${col + 1}-${row}`);
  }

  for (const [sid, { col, row }] of tgt) {
    const l = col + 1, i = row, sig = byId.get(sid), sc = center(sig);
    addWithInner(sig, `s:${l}-${i}`);

    const sf = arrows.find(a => rectOf(a.startBinding.elementId)?.id === sid && a.endBinding && rectOf(a.endBinding.elementId)?.type === 'rectangle' && rectOf(a.endBinding.elementId).id !== sid);
    if (sf) {
      add(sf.id, `sf:${l}-${i}`);
      const f = rectOf(sf.endBinding.elementId), fc = center(f);
      addWithInner(f, `f:${l}-${i}`);
      const label = els.find(e => e.type === 'image' && !rects.some(r => inside(center(e), r)) && center(e).x > sc.x && center(e).x < fc.x && center(e).y < sc.y && center(e).y > sc.y - 70);
      if (label) add(label.id, `n:${l}-${i}`);
      const fa = arrows.find(a => rectOf(a.startBinding.elementId)?.id === f.id && a.id !== sf.id);
      if (fa) {
        add(fa.id, `fa:${l}-${i}`);
        if (fa.endBinding) {
          const aId = fa.endBinding.elementId;
          const existing = tags.get(aId) || [];
          tags.set(aId, [`a:${l}-${i}`, ...existing.filter(t => t !== `a:${l}-${i}`)]);
        }
      }
    } else warnings.push({ id: sid, msg: `Σ(${l}층 ${i}번)에서 f로 가는 화살표를 못 찾음` });

    const below = e => center(e).x > sig.x && center(e).x < sig.x + sig.width && center(e).y > sig.y + sig.height && center(e).y < sig.y + sig.height + 160;
    const bline = els.find(e => e.type === 'line' && below(e));
    if (bline) add(bline.id, `b:${l}-${i}`);
    const bdot = els.find(e => e.type === 'ellipse' && below(e));
    if (bdot) {
      add(bdot.id, `b:${l}-${i}`);
      const bc = center(bdot);
      const blabel = els.find(e => e.type === 'image' && center(e).x > bc.x && center(e).x < bc.x + 70 && Math.abs(center(e).y - bc.y) < 30);
      if (blabel) add(blabel.id, `b:${l}-${i}`);
    }
  }
  return { tags, warnings };
}
