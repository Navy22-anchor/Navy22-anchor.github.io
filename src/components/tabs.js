// 글 안의 탭 (:::tabs 문법, Markdown.jsx) 바꾸기
// - 탭 버튼을 누르면 그 내용만 보임
// - 같은 이름의 탭은 글 안의 모든 묶음에서 함께 바뀜 (한 곳에서 Python을 고르면 다른 묶음도 Python)
// - 고른 이름을 이 브라우저에 기억해 두고, 다른 글을 열어도 그 탭이 먼저 보임
// - 탭 버튼에서 ←/→, Home/End 로 옮겨 다님

const STORE_KEY = 'hanlog-tab';

function remembered() {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

function remember(label) {
  try {
    localStorage.setItem(STORE_KEY, label);
  } catch {
    // 사생활 보호 모드 등에서 저장이 막혀도 탭은 바뀜
  }
}

// 한 묶음에서 i번째 탭을 보이게
function show(group, button) {
  for (const tab of group.querySelectorAll(':scope > [role="tablist"] > [role="tab"]')) {
    const on = tab === button;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    const panel = group.querySelector(`#${CSS.escape(tab.getAttribute('aria-controls'))}`);
    if (panel) panel.hidden = !on;
  }
}

// 글 안의 모든 묶음에서 이 이름의 탭을 보이게 (그 이름이 없는 묶음은 그대로)
function showLabel(root, label) {
  for (const group of root.querySelectorAll('[data-tabs]')) {
    const tab = [...group.querySelectorAll(':scope > [role="tablist"] > [role="tab"]')].find((t) => t.dataset.tab === label);
    if (tab) show(group, tab);
  }
}

export function linkTabs(root) {
  const saved = remembered();
  if (saved) showLabel(root, saved);

  const select = (tab) => {
    const label = tab.dataset.tab;
    // 누른 탭이 화면에서 튀지 않게: 바꾸기 전후로 그 버튼의 화면 위치를 맞춤
    // (다른 묶음의 내용 길이가 바뀌면 글 전체가 위아래로 밀리기 때문)
    const before = tab.getBoundingClientRect().top;
    showLabel(root, label);
    const after = tab.getBoundingClientRect().top;
    if (before !== after) window.scrollBy(0, after - before);
    remember(label);
  };

  const onClick = (e) => {
    const tab = e.target.closest?.('[role="tab"]');
    if (tab && root.contains(tab) && tab.closest('[data-tabs]')) select(tab);
  };

  const onKey = (e) => {
    const tab = e.target.closest?.('[role="tab"]');
    if (!tab || !root.contains(tab)) return;
    const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length];
    target.focus();
    select(target);
  };

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKey);
  };
}
