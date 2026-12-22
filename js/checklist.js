// 준비물 체크리스트 (1-4단계 ③, PRD 4-6)
// 여행마다 따로. 분류별로 묶어 보여 주고, 항목 추가·이름 고치기·삭제·체크, 다른 여행 목록 불러오기(체크 해제)
// 기록: checklist 저장 묶음 { id, tripId, category, name, checked, order, createdAt, updatedAt }

const Checklist = (() => {
  const CATEGORIES = ['서류', '전자기기', '옷', '세면·상비약', '기타']; // PRD 10장 기본값
  let tripId = null;
  let items = [];        // 지금 여행의 항목들
  let editingId = null;  // 이름을 고치는 중인 항목
  let editMode = false;  // 편집 모드: 분류마다 '추가' 칸이 보인다. 끄면 목록과 체크만 (사용자 요청)

  const $ = (id) => document.getElementById(id);
  const esc = (s) => Utils.escapeHtml(s);

  // 예전에 없던 분류 이름이 들어 있으면(불러온 파일 등) '기타'로 본다
  const catOf = (it) => (CATEGORIES.includes(it.category) ? it.category : '기타');

  // 체크리스트 창을 연다
  async function open(id) {
    tripId = id;
    editingId = null;
    await load();
    editMode = items.length === 0; // 처음(빈 목록)에는 바로 적을 수 있게 편집 모드로, 항목이 있으면 보기 모드로
    render();
    $('checklist-dialog').showModal();
  }

  async function load() {
    items = await DB.getAllBy('checklist', 'tripId', tripId);
  }

  // 창 안을 다시 그린다
  function render() {
    const done = items.filter((i) => i.checked).length;
    $('checklist-progress').textContent = items.length ? `${done} / ${items.length} 챙김` : '아직 항목이 없어요';
    $('checklist-bar').style.width = items.length ? `${Math.round((done / items.length) * 100)}%` : '0';
    $('btn-checklist-edit').textContent = editMode ? '완료' : '편집';
    $('btn-checklist-edit').classList.toggle('btn-primary', editMode);
    $('btn-checklist-edit').classList.toggle('btn-ghost', !editMode);
    if (!editMode && !items.length) {
      $('checklist-body').innerHTML = '<p class="empty-day">오른쪽 위 <b>편집</b>을 눌러 준비물을 적어 보세요.</p>';
      return;
    }
    $('checklist-body').innerHTML = CATEGORIES.map((cat) => {
      const list = items.filter((i) => catOf(i) === cat).sort((a, b) => a.order - b.order);
      if (!editMode && !list.length) return ''; // 보기 모드에서는 빈 분류를 숨긴다
      const left = list.filter((i) => !i.checked).length;
      return `
        <section class="check-cat">
          <h3>${esc(cat)} ${list.length ? `<small>${left ? `남은 것 ${left}` : '다 챙겼어요 ✓'}</small>` : ''}</h3>
          <ul>${list.map(itemHtml).join('')}</ul>
          ${editMode ? `
          <form class="check-add" data-cat="${esc(cat)}">
            <input type="text" maxlength="40" placeholder="${esc(cat)}에 추가" aria-label="${esc(cat)}에 항목 추가">
            <button type="submit" class="btn btn-ghost btn-sm">추가</button>
          </form>` : ''}
        </section>`;
    }).join('');
    if (editingId) {
      const input = $('checklist-body').querySelector('.check-edit input');
      if (input) { input.focus(); input.select(); }
    }
  }

  // 항목 한 줄: 체크 상자 + 이름 + 고치기·삭제
  function itemHtml(it) {
    if (it.id === editingId) {
      return `
        <li class="check-item">
          <form class="check-edit" data-id="${esc(it.id)}">
            <input type="text" maxlength="40" value="${esc(it.name)}" aria-label="항목 이름 고치기">
            <button type="submit" class="btn btn-primary btn-sm">저장</button>
          </form>
        </li>`;
    }
    return `
      <li class="check-item${it.checked ? ' checked' : ''}">
        <label><input type="checkbox" data-check="${esc(it.id)}"${it.checked ? ' checked' : ''}> <span>${esc(it.name)}</span></label>
        <button type="button" class="icon-btn" data-edit="${esc(it.id)}" aria-label="이름 고치기">✎</button>
        <button type="button" class="icon-btn danger-text" data-remove="${esc(it.id)}" aria-label="삭제">✕</button>
      </li>`;
  }

  // 분류 맨 끝에 항목 추가 (같은 분류에 같은 이름이 있으면 안내)
  async function add(cat, name) {
    name = name.trim();
    if (!name) return;
    if (items.some((i) => catOf(i) === cat && i.name === name)) {
      alert(`'${name}'은(는) 이미 ${cat}에 있어요.`);
      return;
    }
    const now = new Date().toISOString();
    const order = items.filter((i) => catOf(i) === cat).reduce((m, i) => Math.max(m, i.order || 0), 0) + 1;
    await DB.put('checklist', { id: Utils.newId(), tripId, category: cat, name, checked: false, order, createdAt: now, updatedAt: now });
    await load();
    render();
    // 이어서 적을 수 있게 그 분류 입력 칸에 다시 커서
    const input = $('checklist-body').querySelector(`.check-add[data-cat="${CSS.escape(cat)}"] input`);
    if (input) input.focus();
  }

  // 기록 하나를 고쳐 저장
  async function update(id, change) {
    const it = items.find((i) => i.id === id);
    if (!it) return;
    await DB.put('checklist', { ...it, ...change, updatedAt: new Date().toISOString() });
    await load();
    render();
  }

  async function remove(id) {
    await DB.remove('checklist', id);
    await load();
    render();
  }

  // 다른 여행의 체크리스트 불러오기: 여행 고르기 목록을 채운다 (체크리스트가 있는 여행만)
  async function openImport() {
    const [trips, all] = await Promise.all([DB.getAll('trips'), DB.getAll('checklist')]);
    const counts = new Map();
    all.forEach((c) => { if (c.tripId !== tripId) counts.set(c.tripId, (counts.get(c.tripId) || 0) + 1); });
    const others = trips.filter((t) => counts.has(t.id)).sort((a, b) => b.startDate.localeCompare(a.startDate));
    if (!others.length) {
      alert('체크리스트가 있는 다른 여행이 없어요.');
      return;
    }
    $('checklist-import-trip').innerHTML = others.map((t) =>
      `<option value="${esc(t.id)}">${esc(t.name)} · ${esc(Utils.formatTab(t.startDate))} (${counts.get(t.id)}개)</option>`).join('');
    $('checklist-import').hidden = false;
  }

  // 고른 여행의 항목을 체크 해제한 채로 넣는다. 같은 분류에 같은 이름이 이미 있으면 건너뛴다
  async function doImport() {
    const fromId = $('checklist-import-trip').value;
    const source = (await DB.getAllBy('checklist', 'tripId', fromId))
      .sort((a, b) => CATEGORIES.indexOf(catOf(a)) - CATEGORIES.indexOf(catOf(b)) || a.order - b.order);
    const now = new Date().toISOString();
    const have = new Set(items.map((i) => `${catOf(i)}|${i.name}`));
    const nextOrder = {};
    items.forEach((i) => { nextOrder[catOf(i)] = Math.max(nextOrder[catOf(i)] || 0, i.order || 0); });
    const changes = [];
    source.forEach((s) => {
      const cat = catOf(s);
      if (have.has(`${cat}|${s.name}`)) return;
      have.add(`${cat}|${s.name}`);
      nextOrder[cat] = (nextOrder[cat] || 0) + 1;
      changes.push({ store: 'checklist', put: {
        id: Utils.newId(), tripId, category: cat, name: s.name, checked: false, order: nextOrder[cat], createdAt: now, updatedAt: now,
      } });
    });
    if (changes.length) await DB.commit(changes);
    $('checklist-import').hidden = true;
    await load();
    render();
    alert(changes.length ? `${changes.length}개를 불러왔어요. (체크는 모두 해제)` : '새로 넣을 항목이 없어요. (이미 다 있어요)');
  }

  // 창 안의 버튼·입력 연결 (처음 한 번)
  function init() {
    const body = $('checklist-body');
    body.addEventListener('change', (e) => {
      const box = e.target.closest('[data-check]');
      if (box) update(box.dataset.check, { checked: box.checked });
    });
    body.addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit]');
      if (ed) { editingId = ed.dataset.edit; render(); return; }
      const rm = e.target.closest('[data-remove]');
      if (rm) remove(rm.dataset.remove);
    });
    body.addEventListener('submit', (e) => {
      e.preventDefault();
      const addForm = e.target.closest('.check-add');
      if (addForm) return add(addForm.dataset.cat, addForm.querySelector('input').value);
      const editForm = e.target.closest('.check-edit');
      if (editForm) {
        const name = editForm.querySelector('input').value.trim();
        const id = editForm.dataset.id;
        editingId = null;
        if (name) update(id, { name }); else render();
      }
    });
    // 이름 고치는 칸에서 Esc = 그만두기
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && editingId) { e.preventDefault(); editingId = null; render(); }
    });
    // 편집 ↔ 완료: 입력하던 글자가 남아 있으면 버리지 않고 먼저 추가한다
    $('btn-checklist-edit').addEventListener('click', async () => {
      if (editMode) {
        for (const f of $('checklist-body').querySelectorAll('.check-add')) {
          const v = f.querySelector('input').value.trim();
          if (v) await add(f.dataset.cat, v);
        }
      }
      editMode = !editMode;
      editingId = null;
      render();
    });
    $('btn-checklist-import').addEventListener('click', openImport);
    $('btn-checklist-import-go').addEventListener('click', doImport);
    $('btn-checklist-import-cancel').addEventListener('click', () => { $('checklist-import').hidden = true; });
    $('btn-checklist-close').addEventListener('click', () => $('checklist-dialog').close());
  }

  return { init, open, CATEGORIES };
})();
