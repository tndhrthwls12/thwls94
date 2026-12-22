// 앱의 화면과 버튼 동작을 담당하는 파일 (여행 목록·만들기, 날짜 탭, 일정 카드 저장, 화면 이동)

const App = (() => {
  const $ = (id) => document.getElementById(id);

  let currentTripId = null; // 상세 화면에서 보고 있는 여행
  let editingTrip = null;   // 입력 창에서 고치는 중인 여행 (새로 만들 때는 null)
  let selectedDate = null;  // 날짜 탭에서 고른 날짜 'YYYY-MM-DD'
  const expandedKeys = new Set(); // 펼쳐 둔 카드들
  let itemDialog = null;    // 일정 입력 창 상태 { trip, type, record(수정할 때) }
  let courseDate = null;    // 코스 구역에 마지막으로 그린 날짜 (날짜가 바뀔 때만 맨 위로 스크롤)
  let installPrompt = null; // 크롬이 준 '설치할 수 있어요' 신호 (설정 창의 설치 버튼에 씀)
  let importPacks = null;   // 불러오기 창에 보여 준 파일 속 여행들
  let copyTarget = null;    // 복사 창에서 복사할 카드 기록
  let sortable = null;       // 지금 코스 구역에 붙은 끌어서 옮기기 도구
  let dayEntries = new Map(); // 지금 보이는 날의 순서를 바꿀 수 있는 카드 (이름표 → 카드)
  let courseToken = 0;      // 빨리 여러 번 그릴 때 마지막 것만 화면에 반영하기 위한 번호

  // ===== 화면 이동 =====

  // 여행 목록 화면을 보여 준다
  async function showList() {
    currentTripId = null;
    closeMenu();
    $('screen-detail').hidden = true;
    $('screen-list').hidden = false;
    await renderTripList();
  }

  // 여행 상세 화면을 보여 준다
  async function showDetail(tripId) {
    const trip = await DB.get('trips', tripId);
    if (!trip) {
      alert('여행을 찾을 수 없어요.');
      return showList();
    }
    // 다른 여행으로 들어오면 날짜 선택을 처음부터 (같은 여행을 고친 뒤면 고른 날짜 유지)
    if (trip.id !== currentTripId) {
      selectedDate = null;
      courseDate = null;
      expandedKeys.clear();
    }
    currentTripId = trip.id;
    closeMenu();
    // 첫 줄: '여행명 (여행지)' / 둘째 줄: 기간 날짜만 (상단을 두 줄로 짧게, 사용자 요청)
    $('detail-name').textContent = trip.name;
    $('detail-dest').textContent = trip.destination ? `(${trip.destination})` : '';
    $('detail-sub').textContent = Utils.periodParts(trip.startDate, trip.endDate).dates;
    TravelMap.show($('map-area'), trip, { onPinClick: focusCard, onSettings: openSettings });

    $('screen-list').hidden = true;
    $('screen-detail').hidden = false;
    await renderDateTabs(trip); // 화면이 보인 뒤에 그려야 고른 탭 위치를 계산할 수 있다
  }

  // ===== 날짜 탭 =====

  // 여행 기간으로 날짜 탭을 만든다
  function renderDateTabs(trip) {
    const dates = Utils.dateRange(trip.startDate, trip.endDate);
    const today = Utils.todayStr();
    // 처음 들어왔거나 고른 날짜가 기간 밖이 되었으면: 여행 중이면 오늘, 아니면 첫날
    if (!dates.includes(selectedDate)) {
      selectedDate = dates.includes(today) ? today : dates[0];
    }

    $('date-tabs').innerHTML = dates.map((d, i) => {
      const wd = Utils.weekday(d);
      const cls = ['date-tab', wd === 6 ? 'sat' : '', wd === 0 ? 'sun' : '', d === selectedDate ? 'selected' : '']
        .filter(Boolean).join(' ');
      return `
        <button type="button" class="${cls}" role="tab" data-date="${d}" aria-selected="${d === selectedDate}">
          <span class="day-no">${i + 1}일차</span>
          <span class="day-date">${Utils.formatTab(d)}</span>
        </button>`;
    }).join('');

    updateTabArrows();
    scrollTabIntoView(false);
    updateTabArrows();
    return renderCourse(trip);
  }

  // 화살표 상태 맞추기: 탭이 한 줄에 다 들어가면 숨기고, 끝에 닿으면 그쪽 화살표를 흐리게
  function updateTabArrows() {
    const bar = $('date-tabs');
    const overflow = bar.scrollWidth > bar.clientWidth + 1;
    $('tab-prev').hidden = !overflow;
    $('tab-next').hidden = !overflow;
    $('tab-prev').disabled = bar.scrollLeft <= 1;
    $('tab-next').disabled = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1;
  }

  // 화살표를 누르면 탭 줄을 한 화면의 80%만큼 옆으로 민다 (dir: -1 왼쪽, 1 오른쪽)
  function scrollTabs(dir) {
    const bar = $('date-tabs');
    bar.scrollBy({ left: dir * bar.clientWidth * 0.8, behavior: 'smooth' });
  }

  // 날짜 탭을 눌렀을 때: 고른 표시를 옮기고 아래 코스를 바꾼다
  async function selectDate(date) {
    if (date === selectedDate) return;
    selectedDate = date;
    $('date-tabs').querySelectorAll('.date-tab').forEach((tab) => {
      const on = tab.dataset.date === date;
      tab.classList.toggle('selected', on);
      tab.setAttribute('aria-selected', String(on));
    });
    scrollTabIntoView(true);
    const trip = await DB.get('trips', currentTripId);
    if (trip) await renderCourse(trip);
  }

  // 고른 탭이 탭 줄 가운데쯤 보이도록 옆으로 민다
  function scrollTabIntoView(smooth) {
    const bar = $('date-tabs');
    const tab = bar.querySelector('.date-tab.selected');
    if (!tab) return;
    const left = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
    bar.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' });
  }

  // ===== 일자별 코스 =====

  // 숙소 카드 종류별 기본 자리: 순서 번호(order)가 없는 숙소 카드는 출발 쪽은 맨 위, 도착 쪽은 맨 아래
  const SLOT_TOP = { checkout: 0, depart: 1 };
  const SLOT_BOTTOM = { checkin: 0, return: 1 };

  // 정렬 기준 번호: 일정은 order, 숙소 카드는 order가 있으면 그것, 없으면 기본 자리
  function entrySortKey(entry) {
    if (entry.kind === 'item') return entry.item.order;
    const sl = entry.slot;
    if (typeof sl.order === 'number') return sl.order;
    return sl.kind in SLOT_TOP ? -1e6 + SLOT_TOP[sl.kind] : 1e6 + SLOT_BOTTOM[sl.kind];
  }

  // 그날 순서를 정할 수 있는 카드들(일정 + 숙소 카드)을 순서대로. 전날 출발한 교통은 빠진다
  function daySequence(date, items, stays, slots) {
    const stayById = new Map(stays.map((s) => [s.id, s]));
    const daySlots = slots
      .filter((sl) => sl.date === date && stayById.has(sl.stayId))
      .map((sl) => ({ kind: 'stay', stay: stayById.get(sl.stayId), slot: sl }));
    const dayItems = items
      .filter((i) => i.date === date)
      .map((item) => ({ kind: 'item', item }));
    const created = (e) => (e.kind === 'item' ? e.item.createdAt : e.slot.createdAt) || '';
    return [...daySlots, ...dayItems]
      .sort((a, b) => entrySortKey(a) - entrySortKey(b) || created(a).localeCompare(created(b)));
  }

  // 고른 날짜에 보일 카드 목록을 순서대로 만든다
  // 순서: [전날 출발해 오늘 도착하는 교통] → 그날 카드(순서 번호대로)
  // 순서 번호가 없는 숙소 카드는 체크아웃·숙소 출발이 맨 위, 체크인·숙소 복귀가 맨 아래 (PRD 4-4의 처음 자리)
  function buildDayEntries(date, items, stays, slots) {
    // 날짜를 넘는 교통: 출발 다음 날부터 도착 날까지 맨 위에 한 번 더 보인다
    const arriving = items
      .filter((i) => i.type === 'transport' && i.date < date && Cards.shownArrival(i).date >= date)
      .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)
      .map((item) => ({ kind: 'item', item }));
    return [...arriving, ...daySequence(date, items, stays, slots)];
  }

  // 카드의 시간 ('HH:MM' 또는 ''). 교통은 출발 시간
  function entryTime(entry) {
    return (entry.kind === 'item' ? entry.item.time : entry.slot.time) || '';
  }

  // 카드 하나를 그날 알맞은 자리에 넣고, 그날 카드 전체의 순서 번호를 1, 2, 3…으로 다시 매긴 변경 목록을 돌려준다 (사용자 요청)
  // 시간이 있으면: 시간이 적힌 카드 중 같거나 이른 마지막 카드 바로 뒤 (없으면 시간이 적힌 첫 카드 바로 앞)
  // 시간이 없거나 그날 시간이 적힌 카드가 없으면: 일반 일정 맨 끝(체크인·숙소 복귀 기본 자리 위)
  // target = { kind: 'item', item } 또는 { kind: 'stay', slot }  (저장할 새 값)
  async function placementChanges(trip, target) {
    const isItem = target.kind === 'item';
    const record = isItem ? target.item : target.slot;
    const [items, stays, slots] = await Promise.all([
      DB.getAllBy('items', 'tripId', trip.id),
      DB.getAllBy('stays', 'tripId', trip.id),
      DB.getAllBy('staySlots', 'tripId', trip.id),
    ]);
    const others = (list) => list.filter((r) => r.id !== record.id);
    const seq = daySequence(record.date, isItem ? others(items) : items, stays, isItem ? slots : others(slots));
    const time = entryTime(target);
    const timedIdx = seq.map((e, i) => (entryTime(e) ? i : -1)).filter((i) => i >= 0);
    let at;
    if (time && timedIdx.length) {
      const before = timedIdx.filter((i) => entryTime(seq[i]) <= time);
      at = before.length ? before[before.length - 1] + 1 : timedIdx[0];
    } else {
      const lastItem = seq.map((e) => e.kind).lastIndexOf('item');
      const firstBottom = seq.findIndex((e) => e.kind === 'stay' && entrySortKey(e) >= 1e6);
      at = lastItem >= 0 ? lastItem + 1 : firstBottom >= 0 ? firstBottom : seq.length;
    }
    seq.splice(at, 0, target);
    const changes = [];
    seq.forEach((e, i) => {
      const order = i + 1;
      if (e === target) changes.push({ store: isItem ? 'items' : 'staySlots', put: { ...record, order } });
      else if (e.kind === 'item' && e.item.order !== order) changes.push({ store: 'items', put: { ...e.item, order } });
      else if (e.kind === 'stay' && e.slot.order !== order) changes.push({ store: 'staySlots', put: { ...e.slot, order } });
    });
    return changes;
  }

  // ===== 날짜별 숙소 카드 기록(staySlots) =====

  // 숙소 카드 기록 하나 만들기. manual = 숙소 기간과 상관없이 사용자가 직접 추가한 카드
  function makeSlot(stay, date, kind, time, manual, now) {
    return {
      id: Utils.newId(), tripId: stay.tripId, stayId: stay.id, date, kind,
      time: time || '', manual: !!manual, createdAt: now, updatedAt: now,
    };
  }

  // 숙소 기간에 맞는 자동 카드 목록 (여행 기간 밖 날짜는 뺀다)
  function wantedSlots(stay, trip) {
    return Cards.autoSlotsFor(stay).filter((s) => s.date >= trip.startDate && s.date <= trip.endDate);
  }

  // 숙소 기간이 바뀌었을 때: 새 기간에 없는 자동 카드는 지우고, 새로 필요한 카드는 만든다
  // 그대로 남는 카드(같은 날짜·종류)는 적어 둔 시간도 그대로. 직접 추가한 카드는 건드리지 않는다
  function slotChangesForPeriod(stay, trip, oldSlots, now) {
    const keyOf = (s) => `${s.date}|${s.kind}`;
    const wanted = wantedSlots(stay, trip);
    const wantedKeys = new Set(wanted.map(keyOf));
    const kept = new Set();
    const changes = [];
    oldSlots.forEach((sl) => {
      if (sl.manual || wantedKeys.has(keyOf(sl))) kept.add(keyOf(sl));
      else changes.push({ store: 'staySlots', remove: sl.id });
    });
    wanted.forEach((w) => {
      if (!kept.has(keyOf(w))) changes.push({ store: 'staySlots', put: makeSlot(stay, w.date, w.kind, '', false, now) });
    });
    return changes;
  }

  // 예전 방식(날짜별 기록 없이 매번 계산)으로 저장된 숙소에 날짜별 기록을 한 번 만들어 준다
  async function migrateOldStays(trip, oldStays) {
    const now = new Date().toISOString();
    const changes = [];
    oldStays.forEach((s) => {
      changes.push({ store: 'stays', put: { ...s, slotsMade: true } });
      wantedSlots(s, trip).forEach((w) => {
        changes.push({ store: 'staySlots', put: makeSlot(s, w.date, w.kind, '', false, now) });
      });
    });
    await DB.commit(changes);
  }

  // 고른 날짜의 일정 카드를 그린다
  async function renderCourse(trip) {
    const token = ++courseToken;
    const load = () => Promise.all([
      DB.getAllBy('items', 'tripId', trip.id),
      DB.getAllBy('stays', 'tripId', trip.id),
      DB.getAllBy('staySlots', 'tripId', trip.id),
    ]);
    let [items, stays, slots] = await load();
    const oldStays = stays.filter((s) => !s.slotsMade);
    if (oldStays.length) {
      await migrateOldStays(trip, oldStays);
      [items, stays, slots] = await load();
    }
    if (token !== courseToken) return; // 그사이 다른 날짜를 눌렀으면 이 결과는 버린다

    const entries = buildDayEntries(selectedDate, items, stays, slots);
    const dayNo = Utils.daysBetween(trip.startDate, selectedDate) + 1;
    const isToday = selectedDate === Utils.todayStr();
    // 전날 출발한 교통(맨 위 고정)과 순서를 바꿀 수 있는 그날 카드를 따로 담는다
    const fixed = entries.filter((e) => e.kind === 'item' && e.item.date !== selectedDate);
    const movable = entries.filter((e) => !fixed.includes(e));
    dayEntries = new Map(movable.map((e) => [entryKey(e), e]));
    const cardsHtml = (list) => list.map((e) => Cards.cardHtml(e, expandedKeys.has(entryKey(e)), selectedDate)).join('');
    // 이 날 쓴 비용만: 이 날 출발한 교통 등 일정 + 이 날 체크인한 숙소 (여행 전체 합계는 ⋯ → 가계부)
    const dayTotal = Cards.sumCostText([
      ...items.filter((i) => i.date === selectedDate),
      ...stays.filter((st) => Cards.stayCostDate(st, trip) === selectedDate),
    ]);
    const course = $('course');
    course.innerHTML = `
      <div class="course-head">
        <h2 class="course-date">
          ${dayNo}일차 · ${Utils.formatDate(selectedDate)}
          ${isToday ? '<span class="today-badge">오늘</span>' : ''}
        </h2>
        <button type="button" class="btn btn-primary btn-sm" data-action="add">+ 일정 추가</button>
      </div>
      ${fixed.length ? `<div class="card-list">${cardsHtml(fixed)}</div>` : ''}
      ${movable.length ? `<div id="day-cards" class="card-list">${cardsHtml(movable)}</div>` : ''}
      ${entries.length ? '' : '<p class="empty-day">아직 이 날의 일정이 없어요.</p>'}
      ${dayTotal ? `<p class="cost-total">💰 이 날 비용 <b>${Utils.escapeHtml(dayTotal)}</b></p>` : ''}
      <div class="course-actions">
        <button type="button" class="btn btn-ghost btn-wide" data-action="export">내보내기</button>
      </div>`;
    if (courseDate !== selectedDate) course.scrollTop = 0; // 같은 날짜를 다시 그릴 때는 보던 위치 유지
    courseDate = selectedDate;
    setupDrag(trip);
    TravelMap.showDay(trip, selectedDate, entries); // 지도: 같은 카드 순서로 숫자 핀·숙소 핀·점선
  }

  // 지도 핀을 누르면: 아래 일정 목록에서 그 카드가 보이게 옮기고 잠깐 강조한다
  function focusCard(key) {
    const card = $('course').querySelector(`.card[data-key="${CSS.escape(key)}"]`);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('card-flash');
    void card.offsetWidth; // 강조 애니메이션을 처음부터 다시
    card.classList.add('card-flash');
  }

  // 카드 오른쪽 손잡이(≡)를 잡고 끌어서 순서 바꾸기 (SortableJS 사용, 손잡이로만 잡혀서 화면 밀기와 헷갈리지 않음)
  function setupDrag(trip) {
    if (sortable) { sortable.destroy(); sortable = null; }
    const list = $('day-cards');
    if (!list || typeof Sortable === 'undefined') return;
    sortable = Sortable.create(list, {
      handle: '.drag-handle',
      animation: 150,
      forceFallback: true,   // 휴대폰·PC 모두 같은 방식으로 끌기
      fallbackOnBody: true,
      ghostClass: 'card-ghost',
      chosenClass: 'card-chosen',
      dragClass: 'card-dragging',
      scroll: $('course'),   // 끌다가 위·아래 끝에 가면 코스 구역이 저절로 밀린다
      bubbleScroll: true,
      onEnd: (evt) => { if (evt.oldIndex !== evt.newIndex) saveDragOrder(trip, list); },
    });
  }

  // 끌어서 바꾼 순서대로 그날 카드(일정 + 숙소 카드)의 순서 번호를 1, 2, 3…으로 저장한다
  async function saveDragOrder(trip, list) {
    const now = new Date().toISOString();
    const changes = [];
    [...list.children].forEach((el, i) => {
      const e = dayEntries.get(el.dataset.key);
      if (!e) return;
      const order = i + 1;
      if (e.kind === 'item' && e.item.order !== order) changes.push({ store: 'items', put: { ...e.item, order, updatedAt: now } });
      if (e.kind === 'stay' && e.slot.order !== order) changes.push({ store: 'staySlots', put: { ...e.slot, order, updatedAt: now } });
    });
    try {
      if (changes.length) await DB.commit(changes);
    } catch (err) {
      alert('순서를 저장하지 못했어요: ' + err.message);
    }
    await renderCourse(trip); // 저장된 값으로 다시 그린다 (실패하면 원래 순서로 돌아감)
  }

  // 카드를 구분하는 이름표 (cards.js의 data-key와 같은 규칙)
  function entryKey(e) {
    return e.kind === 'stay' ? `slot:${e.slot.id}` : `item:${e.item.id}`;
  }

  // 코스 구역 클릭: 카드 펼치기/접기, 카드 버튼, 일정 추가
  async function onCourseClick(e) {
    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      const key = actionBtn.dataset.key;
      if (action === 'add') return openItemDialog();
      if (action === 'export') return openExport();
      if (action === 'copy') return openCopyDialog(key);
      if (action === 'edit') return editEntry(key);
      if (action === 'delete') return deleteEntry(key);
      if (action === 'visit') return toggleVisited(key);
      return;
    }
    const summary = e.target.closest('.card-summary');
    if (summary) {
      const card = summary.closest('.card');
      const key = card.dataset.key;
      const open = !expandedKeys.has(key);
      if (open) expandedKeys.add(key); else expandedKeys.delete(key);
      card.classList.toggle('expanded', open);
      summary.setAttribute('aria-expanded', String(open));
    }
  }

  // 이름표('item:ID' / 'slot:ID')로 저장된 기록을 찾는다
  // 숙소 카드는 { type: 'stay', record: 숙소 정보, slot: 그 날의 숙소 카드 기록 }
  async function findEntry(key) {
    const [kind, id] = key.split(':');
    if (kind === 'slot') {
      const slot = await DB.get('staySlots', id);
      const record = slot ? await DB.get('stays', slot.stayId) : null;
      return { type: 'stay', record, slot };
    }
    const record = await DB.get('items', id);
    return { type: record && record.type, record };
  }

  // 지금 보고 있는 여행 화면을 다시 그린다 (일정이 바뀐 뒤)
  async function refreshCourse() {
    const trip = await DB.get('trips', currentTripId);
    if (trip) await renderCourse(trip);
  }

  // ===== 일정 카드 입력 창 =====

  // 입력 창을 연다. type·record가 없으면 종류 고르기부터
  // slot = 숙소 카드에서 '수정'을 눌렀을 때 그 날의 숙소 카드 기록
  async function openItemDialog(type = null, record = null, slot = null) {
    const trip = await DB.get('trips', currentTripId);
    if (!trip) return;
    itemDialog = { trip, type: null, record, slot };
    hideItemError();
    if (type) showItemFields(type);
    else showTypePicker();
    $('item-dialog').showModal();
    if (type) focusFirstField();
  }

  // 화면 단계를 바꿀 때 공통: 버튼 보이기/숨기기
  function setDialogButtons({ back, save, deleteAll = false }) {
    $('btn-item-back').hidden = !back;
    $('btn-item-save').hidden = !save;
    $('btn-stay-delete-all').hidden = !deleteAll;
  }

  // 1단계 화면: 종류 고르기
  function showTypePicker() {
    itemDialog.type = null;
    $('item-dialog-title').textContent = '일정 추가';
    $('item-type-picker').hidden = false;
    $('item-fields').innerHTML = '';
    setDialogButtons({ back: false, save: false });
    hideItemError();
  }

  // 종류를 골랐을 때: 숙소이고 이미 입력한 숙소가 있으면 '기존 숙소 / 새 숙소'를 먼저 묻는다
  async function pickType(type) {
    if (type === 'stay') {
      const stays = await DB.getAllBy('stays', 'tripId', itemDialog.trip.id);
      if (stays.length) {
        itemDialog.stays = stays.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
        return showStayChoice();
      }
    }
    showItemFields(type);
    focusFirstField();
  }

  // 숙소: 기존 숙소를 이 날짜에 추가할지, 새 숙소를 입력할지
  function showStayChoice() {
    itemDialog.type = null;
    $('item-dialog-title').textContent = '숙소 추가';
    $('item-type-picker').hidden = true;
    $('item-fields').innerHTML = `
      <p class="field-hint">이미 입력한 숙소가 있어요. 어떻게 추가할까요?</p>
      <div class="type-picker">
        <button type="button" data-stay-choice="existing"><b>🏠 기존 숙소</b><small>${Utils.formatTab(selectedDate)}에 카드만 추가</small></button>
        <button type="button" data-stay-choice="new"><b>＋ 새 숙소</b><small>숙소 정보를 새로 입력</small></button>
      </div>`;
    setDialogButtons({ back: true, save: false });
    hideItemError();
  }

  // 기존 숙소를 이 날짜에 추가하는 칸
  async function showExistingStayForm() {
    itemDialog.type = 'stayExisting';
    itemDialog.slots = await DB.getAllBy('staySlots', 'tripId', itemDialog.trip.id);
    // 미리 골라 둘 숙소: 이 날짜가 기간 안인 숙소 → 이 날짜 전에 체크인한 가장 최근 숙소 → 첫 숙소
    const stays = itemDialog.stays;
    const first = stays.find((s) => selectedDate >= s.checkIn && selectedDate <= s.checkOut)
      || stays.filter((s) => s.checkIn <= selectedDate).pop()
      || stays[0];
    $('item-dialog-title').textContent = `기존 숙소 추가 · ${Utils.formatTab(selectedDate)}`;
    $('item-fields').innerHTML = Cards.existingStayFormHtml(itemDialog.stays, {
      stayId: first.id, kind: suggestSlotKind(first),
    });
    setDialogButtons({ back: true, save: true });
    hideItemError();
  }

  // 기존 숙소 추가 때 미리 골라 둘 카드 종류:
  // 이 날 원래 있어야 할 카드 중 (삭제해서) 없는 것이 있으면 그것, 아니면 '숙소 복귀'
  function suggestSlotKind(stay) {
    const has = (kind) => itemDialog.slots.some((sl) => sl.stayId === stay.id && sl.date === selectedDate && sl.kind === kind);
    const missing = Cards.autoSlotsFor(stay).find((w) => w.date === selectedDate && !has(w.kind));
    return missing ? missing.kind : 'return';
  }

  // 2단계 화면: 종류별 입력 칸
  function showItemFields(type) {
    const { trip, record, slot } = itemDialog;
    itemDialog.type = type;
    const dates = Utils.dateRange(trip.startDate, trip.endDate);
    const values = record ? { ...record, _slot: slot } : Cards.defaults(type, selectedDate, dates);
    values._currency = trip.currency || 'KRW'; // 비용 칸에 미리 골라 둘 통화 = 여행의 대표 통화
    values._canSearch = TravelMap.hasKey();   // 지도 키가 있으면 '구글에서 위치 찾기' 버튼
    $('item-dialog-title').textContent = `${Cards.TYPES[type].label} ${record ? '수정' : '추가'}`;
    $('item-type-picker').hidden = true;
    $('item-fields').innerHTML = Cards.formHtml(type, values, dates);
    Cards.initForm($('item-form'));
    // 수정할 때는 종류를 바꾸지 않는다. 숙소 수정 창에만 '숙소 전체 삭제'
    setDialogButtons({ back: !record, save: true, deleteAll: !!record && type === 'stay' });
    $('item-form').scrollTop = 0;
  }

  function focusFirstField() {
    const first = $('item-fields').querySelector('input:not([type=checkbox]), select, textarea');
    if (first) first.focus();
  }

  // 저장 버튼: 입력 확인 → 저장 → 저장한 날짜로 이동해 다시 그리기
  async function saveItem(event) {
    event.preventDefault();
    if (!itemDialog || !itemDialog.type) return;
    const { trip, type, record, slot } = itemDialog;
    const form = $('item-form');
    const result = type === 'stayExisting' ? Cards.readExistingStayForm(form) : Cards.readForm(type, form);
    const { data, error } = result;
    if (error) return showItemError(error);

    const now = new Date().toISOString();
    let showDate;
    try {
      if (type === 'stayExisting') {
        // 기존 숙소: 이 날짜에 카드 하나만 추가
        const stay = itemDialog.stays.find((s) => s.id === data.stayId);
        const slots = await DB.getAllBy('staySlots', 'stayId', stay.id);
        if (slots.some((sl) => sl.date === selectedDate && sl.kind === data.kind)) {
          return showItemError(`이 날짜에 이 숙소의 '${Cards.STAY_SLOTS[data.kind]}' 카드가 이미 있어요.`);
        }
        // 숙소 기간에 원래 있던 카드를 되살리는 경우는 자동 카드로, 그 밖은 직접 추가한 카드로
        const isAuto = Cards.autoSlotsFor(stay).some((w) => w.date === selectedDate && w.kind === data.kind);
        const newSlot = makeSlot(stay, selectedDate, data.kind, data.time, !isAuto, now);
        // 시간을 적었으면 시간 순서 자리에, 없으면 숙소 카드 기본 자리에
        if (newSlot.time) await DB.commit(await placementChanges(trip, { kind: 'stay', slot: newSlot }));
        else await DB.put('staySlots', newSlot);
        showDate = selectedDate;
      } else if (type === 'stay') {
        if (record) {
          // 숙소 정보(모든 날짜 공통) + 이 날 카드의 시간(이 카드만)
          const stay = { ...record, ...data, slotsMade: true, updatedAt: now };
          const changes = [{ store: 'stays', put: stay }];
          if (record.checkIn !== stay.checkIn || record.checkOut !== stay.checkOut) {
            const oldSlots = await DB.getAllBy('staySlots', 'stayId', stay.id);
            changes.push(...slotChangesForPeriod(stay, trip, oldSlots, now));
          }
          const slotRemoved = slot && changes.some((c) => c.remove === slot.id);
          if (slot && !slotRemoved && (slot.time || '') !== result.slotTime) {
            const changed = { ...slot, time: result.slotTime, updatedAt: now };
            // 이 카드에 새 시간을 적었으면 시간 순서 자리로 옮긴다
            if (changed.time) {
              // 숙소 기간 변경으로 지울 카드는 순서 번호 다시 매기기에서 빼서 되살아나지 않게 한다
              const removing = new Set(changes.filter((c) => 'remove' in c).map((c) => c.remove));
              const placed = await placementChanges(trip, { kind: 'stay', slot: changed });
              changes.push(...placed.filter((c) => !removing.has(c.put.id)));
            } else changes.push({ store: 'staySlots', put: changed });
          }
          await DB.commit(changes);
          showDate = slot && !slotRemoved ? selectedDate : stay.checkIn;
        } else {
          // 새 숙소: 숙소 정보 + 기간 내 날짜별 카드를 한 번에 저장
          const stay = {
            id: Utils.newId(), tripId: trip.id, placeId: null, lat: null, lng: null,
            ...data, slotsMade: true, createdAt: now, updatedAt: now,
          };
          await DB.commit([
            { store: 'stays', put: stay },
            ...wantedSlots(stay, trip).map((w) => ({ store: 'staySlots', put: makeSlot(stay, w.date, w.kind, '', false, now) })),
          ]);
          showDate = stay.checkIn;
        }
        // 지금 날짜가 숙소 기간 안이면 그대로 둔다
        if (selectedDate >= data.checkIn && selectedDate <= data.checkOut) showDate = selectedDate;
      } else {
        const base = type === 'place' ? { placeId: null, lat: null, lng: null } : {};
        const item = record
          ? { ...record, ...data, updatedAt: now }
          : { id: Utils.newId(), tripId: trip.id, type, ...base, ...data, order: 0, createdAt: now, updatedAt: now };
        // 새 카드, 날짜를 옮긴 카드, 시간을 새로 적거나 바꾼 카드는 자리를 다시 정한다 (시간 순서 / 시간 없으면 맨 끝)
        const moved = !record || record.date !== item.date || (item.time && item.time !== (record.time || ''));
        if (moved) await DB.commit(await placementChanges(trip, { kind: 'item', item }));
        else await DB.put('items', item);
        showDate = item.date;
      }
    } catch (e) {
      return showItemError('저장하지 못했어요: ' + e.message);
    }

    $('item-dialog').close();
    itemDialog = null;
    if (showDate !== selectedDate) {
      selectedDate = showDate;
      await renderDateTabs(trip); // 탭 표시도 그 날짜로 옮긴다
    } else {
      await renderCourse(trip);
    }
  }

  function showItemError(msg) {
    const el = $('item-form-error');
    el.textContent = msg;
    el.hidden = false;
  }
  function hideItemError() {
    $('item-form-error').hidden = true;
  }

  // ===== 카드 수정·삭제·방문 체크 =====

  // 카드의 '수정' 버튼
  async function editEntry(key) {
    const { type, record, slot } = await findEntry(key);
    if (record) openItemDialog(type, record, slot);
  }

  // 카드의 '삭제' 버튼 (숙소 카드는 그 날의 그 카드만 지워지고 숙소 정보·다른 날짜는 남는다)
  async function deleteEntry(key) {
    const { type, record, slot } = await findEntry(key);
    if (!record) return;
    try {
      if (type === 'stay') {
        const msg =
          `${Utils.formatTab(slot.date)}의 '${Cards.STAY_SLOTS[slot.kind]} · ${record.name}' 카드만 삭제할까요?\n` +
          '숙소 정보와 다른 날짜의 카드는 그대로 남아요.\n(다시 넣으려면 + 일정 추가 → 숙소 → 기존 숙소)';
        if (!confirm(msg)) return;
        await DB.remove('staySlots', slot.id);
      } else {
        if (!confirm('정말 삭제할까요?')) return;
        await DB.remove('items', record.id);
      }
    } catch (e) {
      return alert('삭제하지 못했어요: ' + e.message);
    }
    expandedKeys.delete(key);
    await refreshCourse();
  }

  // ===== 카드 복사 =====

  // 복사 창을 연다: 복사할 날짜를 고른다 (기본 = 지금 보고 있는 날짜)
  async function openCopyDialog(key) {
    const { record } = await findEntry(key);
    const trip = await DB.get('trips', currentTripId);
    if (!record || !trip) return;
    copyTarget = record;
    const dates = Utils.dateRange(trip.startDate, trip.endDate);
    $('copy-date').innerHTML = dates.map((d, i) =>
      `<option value="${d}"${d === selectedDate ? ' selected' : ''}>${i + 1}일차 · ${Utils.formatTab(d)}${d === record.date ? ' (원래 날짜)' : ''}</option>`).join('');
    $('copy-dialog').showModal();
  }

  // 고른 날짜에 카드 복사본을 만든다. 장소 방문 체크는 해제, 교통의 도착 날짜는 같은 간격만큼 옮긴다
  async function saveCopy(event) {
    event.preventDefault();
    const record = copyTarget;
    const trip = await DB.get('trips', currentTripId);
    if (!record || !trip) return $('copy-dialog').close();
    const date = $('copy-date').value;
    const now = new Date().toISOString();
    const copy = { ...record, id: Utils.newId(), date, order: 0, createdAt: now, updatedAt: now };
    if (copy.type === 'place') copy.visited = false;
    if (copy.type === 'transport' && record.endDate) {
      const end = Utils.parseDate(date);
      end.setDate(end.getDate() + Utils.daysBetween(record.date, record.endDate));
      copy.endDate = Utils.toDateStr(end);
    }
    try {
      // 자리 정하기는 새 카드와 같다: 시간이 있으면 시간 순서, 없으면 그날 일반 일정 맨 끝
      await DB.commit(await placementChanges(trip, { kind: 'item', item: copy }));
    } catch (e) {
      return alert('복사하지 못했어요: ' + e.message);
    }
    $('copy-dialog').close();
    copyTarget = null;
    if (date !== selectedDate) {
      selectedDate = date;
      await renderDateTabs(trip);
    } else {
      await renderCourse(trip);
    }
  }

  // 숙소 수정 창의 '숙소 전체 삭제': 숙소 정보와 모든 날짜의 숙소 카드를 지운다
  async function deleteWholeStay() {
    const stay = itemDialog && itemDialog.record;
    if (!stay) return;
    const msg = `숙소 '${stay.name}'을(를) 통째로 삭제할까요?\n모든 날짜에서 이 숙소 카드가 사라지고, 숙소 정보도 지워져요.`;
    if (!confirm(msg)) return;
    try {
      const slots = await DB.getAllBy('staySlots', 'stayId', stay.id);
      await DB.commit([
        { store: 'stays', remove: stay.id },
        ...slots.map((s) => ({ store: 'staySlots', remove: s.id })),
      ]);
    } catch (e) {
      return showItemError('삭제하지 못했어요: ' + e.message);
    }
    $('item-dialog').close();
    itemDialog = null;
    await refreshCourse();
  }

  // 장소 카드의 방문 체크 켜기/끄기
  async function toggleVisited(key) {
    const { record } = await findEntry(key);
    if (!record) return;
    await DB.put('items', { ...record, visited: !record.visited, updatedAt: new Date().toISOString() });
    await refreshCourse();
  }

  // ===== 여행 목록 =====

  // 저장된 여행을 다가오는/지난 여행으로 나눠 그린다
  async function renderTripList() {
    const trips = await DB.getAll('trips');
    const today = Utils.todayStr();

    // 종료일이 오늘 이후(오늘 포함)면 다가오는 여행
    const upcoming = trips
      .filter((t) => t.endDate >= today)
      .sort((a, b) => a.startDate.localeCompare(b.startDate)); // 가까운 순
    const past = trips
      .filter((t) => t.endDate < today)
      .sort((a, b) => b.startDate.localeCompare(a.startDate)); // 최근 순

    $('list-upcoming').innerHTML = upcoming.map((t) => tripCardHtml(t, today)).join('');
    $('list-past').innerHTML = past.map((t) => tripCardHtml(t, today)).join('');
    $('group-upcoming').hidden = upcoming.length === 0;
    $('group-past').hidden = past.length === 0;
    $('group-past').classList.add('past');
    $('list-empty').hidden = trips.length > 0;
    await renderBackupBanner();
  }

  // 여행 카드 하나의 HTML
  function tripCardHtml(trip, today) {
    const esc = Utils.escapeHtml;
    const d = Utils.dday(trip.startDate, trip.endDate, today);
    const lines = [Utils.formatPeriod(trip.startDate, trip.endDate)];
    if (trip.destination) lines.push('📍 ' + trip.destination);
    if (trip.companions) lines.push('👥 ' + trip.companions);

    return `
      <li>
        <button type="button" class="trip-card" data-id="${esc(trip.id)}">
          <div class="trip-card-top">
            <span class="trip-card-name">${esc(trip.name)}</span>
            ${d ? `<span class="dday ${d.kind}">${d.text}</span>` : ''}
          </div>
          <div class="trip-card-info">${lines.map(esc).join('<br>')}</div>
        </button>
      </li>`;
  }

  // ===== 상단 메뉴(⋯) =====

  function toggleMenu() {
    const open = $('menu-panel').hidden;
    $('menu-panel').hidden = !open;
    $('btn-menu').setAttribute('aria-expanded', String(open));
  }
  function closeMenu() {
    $('menu-panel').hidden = true;
    $('btn-menu').setAttribute('aria-expanded', 'false');
  }

  // ===== 설정 (목록 화면 ⚙) =====

  // 설정 창을 연다: 구글 지도 API 키 (이 기기 브라우저에만 저장, 코드·GitHub에는 없음)
  async function openSettings() {
    const key = (await DB.getMeta('mapsApiKey')) || '';
    const f = $('settings-form').elements;
    f.mapsKey.value = key;
    setKeyVisible(false); // 열 때는 항상 가린 상태로
    $('settings-origin').textContent = location.protocol === 'file:'
      ? '지금은 PC 파일로 열려 있어요. 지도는 인터넷 주소(GitHub Pages)로 열었을 때만 보여요.'
      : `구글 클라우드의 '웹사이트 제한'에 이 주소를 넣어 주세요: ${location.origin}/*`;
    $('settings-error').hidden = true;
    showShareButtons($('settings-dialog'));
    updateInstallUi();
    await updateLastBackupText();
    $('settings-dialog').showModal();
  }

  // ===== 홈 화면 설치 (PWA, 1-4단계 ②) =====

  // 크롬이 '설치할 수 있어요'라고 알려 주면 그 신호를 받아 두었다가 설정 창의 버튼으로 쓴다
  function setupInstall() {
    // 인터넷 주소(https)로 열었을 때만: 앱 파일을 기기에 저장해 인터넷 없이도 열리게 (sw.js)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // 크롬의 자동 안내 대신 설정 창 버튼으로
      installPrompt = e;
      updateInstallUi();
    });
    window.addEventListener('appinstalled', () => { installPrompt = null; updateInstallUi(); });
  }

  // 설정 창의 '홈 화면에 설치' 버튼·안내
  function updateInstallUi() {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    $('btn-install').hidden = !installPrompt || standalone;
    $('install-hint').textContent = standalone
      ? '지금 홈 화면에 설치된 앱으로 열려 있어요.'
      : location.protocol === 'file:'
        ? '설치는 인터넷 주소(GitHub Pages)로 열었을 때만 할 수 있어요.'
        : installPrompt
          ? '설치하면 홈 화면 아이콘으로 바로 열리고, 인터넷이 없어도 일정을 볼 수 있어요.'
          : "버튼이 없으면 크롬 오른쪽 위 ⋮ → '홈 화면에 추가' 또는 '앱 설치'를 눌러 주세요. 이미 설치했다면 홈 화면의 '여행기록' 아이콘으로 열어 주세요.";
  }

  // '홈 화면에 설치' 버튼: 크롬의 설치 창을 띄운다
  async function installApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null; // 한 번만 쓸 수 있다
    updateInstallUi();
  }

  // 키 칸 가리기(●●●)·보기 (사용자 요청: 화면에 키가 그대로 보이지 않게)
  function setKeyVisible(show) {
    $('settings-form').elements.mapsKey.classList.toggle('masked', !show);
    $('btn-key-show').textContent = show ? '가리기' : '보기';
  }

  // 설정 저장: 키가 바뀌면 지도 프로그램을 새 키로 다시 불러와야 해서 화면을 새로 연다
  async function saveSettings(event) {
    event.preventDefault();
    const key = $('settings-form').elements.mapsKey.value.trim();
    if (key && !/^[A-Za-z0-9_-]{30,60}$/.test(key)) {
      $('settings-error').textContent = '키 모양이 이상해요. 구글 클라우드에서 복사한 키(보통 AIza로 시작)를 그대로 붙여 넣어 주세요.';
      $('settings-error').hidden = false;
      return;
    }
    const old = (await DB.getMeta('mapsApiKey')) || '';
    await DB.setMeta('mapsApiKey', key);
    $('settings-dialog').close();
    if (key !== old) location.reload();
  }

  // 장소·숙소 입력 창의 '구글에서 위치 찾기': 이름으로 찾아 후보를 보여 준다
  async function searchPlaceInForm() {
    const form = $('item-form');
    const box = form.querySelector('.place-search');
    const list = box.querySelector('.place-results');
    const name = form.elements.name.value.trim();
    if (!name) { list.innerHTML = '<li class="place-msg">먼저 이름을 적어 주세요.</li>'; return; }
    list.innerHTML = '<li class="place-msg">찾는 중…</li>';
    try {
      // 이 여행에서 이미 위치를 찾은 곳 근처를 먼저 찾는다
      const [items, stays] = await Promise.all([
        DB.getAllBy('items', 'tripId', currentTripId),
        DB.getAllBy('stays', 'tripId', currentTripId),
      ]);
      const near = [...items, ...stays].find((r) => typeof r.lat === 'number' && typeof r.lng === 'number');
      const results = await TravelMap.searchPlaces(name, near ? { lat: near.lat, lng: near.lng } : null);
      itemDialog.placeResults = results;
      list.innerHTML = results.length
        ? results.map((r, i) => `
            <li><button type="button" data-place-pick="${i}">
              <b>${Utils.escapeHtml(r.name)}</b><small>${Utils.escapeHtml(r.address)}</small>
            </button></li>`).join('')
        : '<li class="place-msg">찾지 못했어요. 이름을 조금 바꿔(예: 현지어, 지역명 붙이기) 다시 찾아 보세요.</li>';
    } catch (e) {
      list.innerHTML = `<li class="place-msg">${Utils.escapeHtml(e.message || '찾지 못했어요')}</li>`;
    }
  }

  // 찾은 후보 하나를 고르면: 위치(장소 ID·위도·경도)를 칸에 넣는다. 링크·주소가 비어 있으면 채워 준다
  function pickPlaceInForm(index) {
    const r = itemDialog && itemDialog.placeResults && itemDialog.placeResults[index];
    if (!r) return;
    const f = $('item-form').elements;
    f.placeId.value = r.placeId;
    f.lat.value = r.lat;
    f.lng.value = r.lng;
    f.placeLabel.value = [r.name, r.address].filter(Boolean).join(' · ');
    if (!f.mapUrl.value.trim()) {
      f.mapUrl.value = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(r.name) +
        '&query_place_id=' + encodeURIComponent(r.placeId);
    }
    if (f.address && !f.address.value.trim()) f.address.value = r.address;
    Cards.syncPlacePicked($('item-form'));
  }

  // 저장된 위치 지우기 (잘못 골랐을 때)
  function clearPlaceInForm() {
    const f = $('item-form').elements;
    ['placeId', 'lat', 'lng', 'placeLabel'].forEach((n) => { f[n].value = ''; });
    Cards.syncPlacePicked($('item-form'));
  }

  // ===== 내보내기·불러오기·백업 (1-4단계) =====

  // 여행 목록 위 백업 알림: 백업한 적이 없거나 7일이 지났을 때만
  async function renderBackupBanner() {
    const text = await Backup.reminderText();
    $('backup-banner-text').textContent = text;
    $('backup-banner').hidden = !text;
  }

  // '메일로 보내기'(휴대폰 공유) 버튼과 안내는 휴대폰처럼 파일 공유가 되는 기기에서만 보인다
  // 공유는 메일 앱으로만 파일이 제대로 갔다(카카오톡은 빈 글, 구글 드라이브는 안 올라감, 사용자 확인) → 이름을 '메일로 보내기'로
  function showShareButtons(root) {
    const ok = Backup.canShareFile();
    root.querySelectorAll('[data-backup="share"], [data-export="share"], .share-hint').forEach((b) => { b.hidden = !ok; });
  }

  // 모든 여행 백업 (알림·설정 창의 버튼)
  async function backupAll(how) {
    try {
      const n = await Backup.exportTrips(null, '전체백업', how);
      if (!n) return; // 공유를 취소함
      await renderBackupBanner();
      await updateLastBackupText();
      alert(how === 'share'
        ? `여행 ${n}개를 백업 파일로 보냈어요. 메일함에 파일이 왔는지 확인해 주세요.`
        : `여행 ${n}개를 백업 파일로 저장했어요.\n휴대폰은 '다운로드' 폴더에 있어요. 구글 드라이브 등 다른 곳에도 한 부 옮겨 두면 더 안전해요.`);
    } catch (e) {
      alert('백업하지 못했어요: ' + e.message);
    }
  }

  // 설정 창의 '마지막 백업' 글자
  async function updateLastBackupText() {
    const last = await DB.getMeta('lastBackupAt');
    $('settings-last-backup').textContent = last
      ? `마지막 백업: ${Utils.formatDate(Utils.toDateStr(new Date(last)))}`
      : '아직 백업한 적이 없어요.';
  }

  // 일정 맨 아래 '내보내기' → 내보내기 창
  function openExport() {
    showShareButtons($('export-dialog'));
    $('export-dialog').showModal();
  }

  // PDF 인쇄 화면을 연다: 날짜마다 화면과 같은 카드 순서로 (buildDayEntries)
  async function openPrint() {
    const trip = await DB.get('trips', currentTripId);
    if (!trip) return;
    const [items, stays, slots] = await Promise.all([
      DB.getAllBy('items', 'tripId', trip.id),
      DB.getAllBy('stays', 'tripId', trip.id),
      DB.getAllBy('staySlots', 'tripId', trip.id),
    ]);
    const days = Utils.dateRange(trip.startDate, trip.endDate)
      .map((date) => ({ date, entries: buildDayEntries(date, items, stays, slots) }));
    PrintView.render({ trip, items, stays, days });
    $('export-dialog').close();
    $('screen-detail').hidden = true;
    $('screen-print').hidden = false;
    window.scrollTo(0, 0);
  }

  // 인쇄 화면 닫기 → 보던 일정으로
  function closePrint() {
    $('screen-print').hidden = true;
    $('print-pages').innerHTML = '';
    $('screen-detail').hidden = false;
  }

  // 이 여행을 앱 저장 파일로 내보낸다
  async function exportCurrentTrip(how) {
    const trip = await DB.get('trips', currentTripId);
    if (!trip) return;
    try {
      const n = await Backup.exportTrips([trip.id], trip.name, how);
      if (!n) return;
      $('export-dialog').close();
      if (how === 'download') alert("저장했어요. 휴대폰은 '다운로드' 폴더에 있어요.");
    } catch (e) {
      alert('내보내지 못했어요: ' + e.message);
    }
  }

  // '불러오기'로 고른 파일을 읽어 불러오기 창을 연다
  async function onImportFile(event) {
    const file = event.target.files[0];
    event.target.value = ''; // 같은 파일을 다시 골라도 동작하게
    if (!file) return;
    let packs;
    try {
      packs = await Backup.readFile(file);
    } catch (e) {
      return alert(e.message);
    }
    const existing = new Map((await DB.getAll('trips')).map((t) => [t.id, t]));
    importPacks = packs;
    const esc = Utils.escapeHtml;
    $('import-list').innerHTML = packs.map((p, i) => {
      const old = existing.get(p.trip.id);
      const options = old
        ? [['copy', '사본으로 추가 (둘 다 남김)'], ['replace', '이 파일 내용으로 바꾸기'], ['skip', '건너뛰기']]
        : [['new', '추가'], ['skip', '건너뛰기']];
      return `
        <li>
          <b>${esc(p.trip.name)}</b>
          <small>${esc(Utils.formatPeriod(p.trip.startDate, p.trip.endDate))} · 일정 ${p.items.length}개 · 숙소 ${p.stays.length}곳</small>
          ${old ? `<small class="import-warn">이 기기에 이미 있는 여행이에요${old.updatedAt ? ` (이 기기 마지막 수정 ${esc(Utils.formatTab(Utils.toDateStr(new Date(old.updatedAt))))})` : ''}</small>` : ''}
          <select data-import="${i}">${options.map(([v, label]) => `<option value="${v}">${label}</option>`).join('')}</select>
        </li>`;
    }).join('');
    $('import-error').hidden = true;
    $('import-dialog').showModal();
  }

  // 불러오기 창의 '불러오기': 고른 방법대로 여행을 넣는다
  async function saveImport(event) {
    event.preventDefault();
    const choices = [...$('import-list').querySelectorAll('select[data-import]')]
      .map((sel) => ({ pack: importPacks[Number(sel.dataset.import)], mode: sel.value }))
      .filter((c) => c.mode !== 'skip');
    const replacing = choices.filter((c) => c.mode === 'replace');
    if (replacing.length && !confirm(
      `${replacing.map((c) => `'${c.pack.trip.name}'`).join(', ')}의 이 기기 기록을 파일 내용으로 바꿔요.\n이 기기에서만 고친 내용은 사라져요. 계속할까요?`)) return;
    let done = 0;
    try {
      for (const c of choices) { await Backup.importPack(c.pack, c.mode); done++; }
    } catch (e) {
      $('import-error').textContent = `불러오는 중 문제가 생겼어요 (${done}개는 불러옴): ${e.message}`;
      $('import-error').hidden = false;
      return;
    }
    $('import-dialog').close();
    importPacks = null;
    await renderTripList();
    if (done) alert(`여행 ${done}개를 불러왔어요.`);
  }

  // ===== 가계부 (⋯ 메뉴) =====

  // 일자별로 비용이 있는 항목을 정리하고, 날짜별 소계와 여행 총경비를 보여 준다
  // 교통 등 일정은 그 카드의 날짜(교통은 출발 날짜), 숙소는 체크인 날에 센다. 통화별로 따로 더하고 환율 환산은 없다
  async function openLedger() {
    closeMenu();
    const trip = await DB.get('trips', currentTripId);
    if (!trip) return;
    const [items, stays, slots] = await Promise.all([
      DB.getAllBy('items', 'tripId', trip.id),
      DB.getAllBy('stays', 'tripId', trip.id),
      DB.getAllBy('staySlots', 'tripId', trip.id),
    ]);
    const esc = Utils.escapeHtml;
    const hasCost = (r) => r.cost && r.cost.amount != null;
    const all = [];
    const days = Utils.dateRange(trip.startDate, trip.endDate).map((date, i) => {
      // 그날 화면에 보이는 순서대로 일정을 놓고, 그날 체크인한 숙소는 맨 앞에
      const dayItems = daySequence(date, items, stays, slots).filter((e) => e.kind === 'item').map((e) => e.item);
      const rows = [
        ...stays.filter((st) => Cards.stayCostDate(st, trip) === date && hasCost(st)).map((st) => ({ r: st, stay: true })),
        ...dayItems.filter(hasCost).map((it) => ({ r: it, stay: false })),
      ];
      if (!rows.length) return '';
      all.push(...rows.map((x) => x.r));
      return `
        <section class="ledger-day">
          <h3>${i + 1}일차 · ${Utils.formatTab(date)}</h3>
          <ul>${rows.map((x) => `
            <li><span>${esc(Cards.ledgerLabel(x.r, x.stay))}</span><b>${esc(Cards.formatCost(x.r.cost))}</b></li>`).join('')}
          </ul>
          <p class="ledger-sub">소계 <b>${esc(Cards.sumCostText(rows.map((x) => x.r)))}</b></p>
        </section>`;
    }).join('');
    const total = Cards.sumCostText(all);
    $('ledger-body').innerHTML = total
      ? `${days}<p class="ledger-total">총 여행 경비 <b>${esc(total).replace(/ · /g, '<br>')}</b></p>
         <p class="field-hint">통화별로 따로 더해요(환율 환산 없음). 숙소 비용은 체크인 날에 들어가요.</p>`
      : '<p class="empty-day">아직 비용을 적은 일정이 없어요.<br>교통·숙소 입력 창의 비용 칸에 적으면 여기 모여요.</p>';
    $('ledger-dialog').showModal();
  }

  // ===== 여행 만들기·수정 =====

  // 입력 창을 연다. trip을 주면 그 여행을 고치는 창, 없으면 새 여행 창
  function openTripDialog(trip = null) {
    editingTrip = trip;
    const form = $('trip-form');
    const f = form.elements;
    form.reset();
    hideFormError();
    $('trip-dialog-title').textContent = trip ? '여행 정보 수정' : '새 여행 만들기';
    if (trip) {
      f.name.value = trip.name;
      f.startDate.value = trip.startDate;
      f.endDate.value = trip.endDate;
      f.destination.value = trip.destination || '';
      f.companions.value = trip.companions || '';
    }
    f.currency.value = (trip && trip.currency) || 'KRW'; // 예전 여행(대표 통화 없음)은 원
    f.endDate.min = f.startDate.value;
    $('trip-dialog').showModal();
    f.name.focus();
  }

  // 지금 보고 있는 여행의 수정 창을 연다
  async function editCurrentTrip() {
    closeMenu();
    const trip = await DB.get('trips', currentTripId);
    if (trip) openTripDialog(trip);
  }

  // 입력값을 확인해서 문제가 있으면 안내 글자를, 없으면 null을 돌려준다
  function validateTrip(data) {
    if (!data.name) return '여행 이름을 적어 주세요.';
    if (!data.startDate || !data.endDate) return '시작일과 종료일을 골라 주세요.';
    if (data.endDate < data.startDate) return '종료일이 시작일보다 빠를 수 없어요.';
    if (Utils.daysBetween(data.startDate, data.endDate) > 365) return '여행 기간은 1년 이내로 정해 주세요.';
    return null;
  }

  // 저장 버튼을 눌렀을 때: 확인 → 저장 → 목록 새로 그리기
  async function saveTrip(event) {
    event.preventDefault();
    const f = $('trip-form').elements;
    const data = {
      name: f.name.value.trim(),
      startDate: f.startDate.value,
      endDate: f.endDate.value,
      destination: f.destination.value.trim(),
      companions: f.companions.value.trim(),
      currency: f.currency.value, // 대표 통화: 일정 비용 칸에 미리 골라 둔다
    };

    const error = validateTrip(data);
    if (error) return showFormError(error);

    const now = new Date().toISOString();
    try {
      if (editingTrip) {
        const trip = { ...editingTrip, ...data, updatedAt: now };
        const ok = await saveEditedTrip(trip);
        if (!ok) return; // 사용자가 '취소'를 누름 → 창은 그대로 둔다
        $('trip-dialog').close();
        await showDetail(trip.id);
      } else {
        await DB.put('trips', { id: Utils.newId(), ...data, createdAt: now, updatedAt: now });
        $('trip-dialog').close();
        await renderTripList();
      }
    } catch (e) {
      showFormError('저장하지 못했어요: ' + e.message);
    }
  }

  // 고친 여행을 저장한다. 기간을 줄여 일정이 있는 날짜가 빠지면 먼저 물어본다
  // 저장했으면 true, 사용자가 취소했으면 false
  async function saveEditedTrip(trip) {
    const isOutside = (r) => r.date < trip.startDate || r.date > trip.endDate;
    const [items, slots] = await Promise.all([
      DB.getAllBy('items', 'tripId', trip.id),
      DB.getAllBy('staySlots', 'tripId', trip.id),
    ]);
    const goneItems = items.filter(isOutside);
    const goneSlots = slots.filter(isOutside); // 숙소 자동 카드 표시(숙소 정보 자체는 남음)

    if (goneItems.length > 0) {
      const dates = [...new Set(goneItems.map((i) => i.date))].sort();
      const msg =
        '기간을 바꾸면 아래 날짜가 여행에서 빠져요.\n' +
        dates.map((d) => '· ' + Utils.formatDate(d)).join('\n') +
        `\n\n이 날짜의 일정 카드 ${goneItems.length}개도 함께 삭제돼요. 계속할까요?`;
      if (!confirm(msg)) return false;
    }

    await DB.commit([
      { store: 'trips', put: trip },
      ...goneItems.map((i) => ({ store: 'items', remove: i.id })),
      ...goneSlots.map((s) => ({ store: 'staySlots', remove: s.id })),
    ]);
    return true;
  }

  // ===== 여행 삭제 =====

  // 지금 보고 있는 여행을 확인 후 삭제한다 (딸린 일정·숙소·체크리스트까지)
  async function deleteCurrentTrip() {
    closeMenu();
    const trip = await DB.get('trips', currentTripId);
    if (!trip) return;
    const [items, stays] = await Promise.all([
      DB.getAllBy('items', 'tripId', trip.id),
      DB.getAllBy('stays', 'tripId', trip.id),
    ]);
    const count = items.length + stays.length;
    const msg =
      `'${trip.name}' 여행을 정말 삭제할까요?\n` +
      (count > 0 ? `일정 ${count}개도 함께 삭제돼요.\n` : '') +
      '삭제하면 되돌릴 수 없어요.';
    if (!confirm(msg)) return;
    try {
      await DB.removeTrip(trip.id);
    } catch (e) {
      return alert('삭제하지 못했어요: ' + e.message);
    }
    await showList();
  }

  function showFormError(msg) {
    const el = $('trip-form-error');
    el.textContent = msg;
    el.hidden = false;
  }
  function hideFormError() {
    $('trip-form-error').hidden = true;
  }

  // ===== 시작 =====

  // 버튼에 동작을 연결하고 첫 화면을 그린다
  function init() {
    $('btn-new-trip').addEventListener('click', () => openTripDialog());
    $('btn-menu').addEventListener('click', toggleMenu);
    $('btn-ledger').addEventListener('click', openLedger);
    $('btn-checklist').addEventListener('click', () => { closeMenu(); Checklist.open(currentTripId); });
    Checklist.init();
    $('btn-ledger-close').addEventListener('click', () => $('ledger-dialog').close());
    $('btn-edit-trip').addEventListener('click', editCurrentTrip);
    $('btn-delete-trip').addEventListener('click', deleteCurrentTrip);
    $('date-tabs').addEventListener('click', (e) => {
      const tab = e.target.closest('.date-tab');
      if (tab) selectDate(tab.dataset.date);
    });
    // 일정 카드
    $('course').addEventListener('click', onCourseClick);
    $('item-type-picker').addEventListener('click', (e) => {
      const b = e.target.closest('[data-type]');
      if (b) pickType(b.dataset.type);
    });
    // 숙소: 기존 숙소 / 새 숙소 고르기
    $('item-fields').addEventListener('click', (e) => {
      if (e.target.closest('[data-place-search]')) return searchPlaceInForm();
      const pick = e.target.closest('[data-place-pick]');
      if (pick) return pickPlaceInForm(Number(pick.dataset.placePick));
      if (e.target.closest('[data-place-clear]')) return clearPlaceInForm();
      const b = e.target.closest('[data-stay-choice]');
      if (!b) return;
      if (b.dataset.stayChoice === 'existing') showExistingStayForm();
      else { showItemFields('stay'); focusFirstField(); }
    });
    $('item-form').addEventListener('change', (e) => {
      Cards.syncForm($('item-form'));
      // 기존 숙소 추가: 숙소를 바꾸면 카드 종류 추천도 다시
      if (itemDialog && itemDialog.type === 'stayExisting' && e.target.name === 'stayId') {
        const stay = itemDialog.stays.find((s) => s.id === e.target.value);
        if (stay) $('item-form').elements.slotKind.value = suggestSlotKind(stay);
      }
    });
    $('btn-stay-delete-all').addEventListener('click', deleteWholeStay);
    $('item-form').addEventListener('input', (e) => {
      if (e.target.classList.contains('time-input')) Cards.filterTimeTyping(e.target);
    });
    $('item-form').addEventListener('submit', saveItem);
    $('copy-form').addEventListener('submit', saveCopy);
    $('btn-copy-cancel').addEventListener('click', () => $('copy-dialog').close());
    $('btn-item-back').addEventListener('click', showTypePicker);
    $('btn-item-cancel').addEventListener('click', () => $('item-dialog').close());

    // PC: 화살표 버튼으로 옆으로 이동
    $('tab-prev').addEventListener('click', () => scrollTabs(-1));
    $('tab-next').addEventListener('click', () => scrollTabs(1));
    $('date-tabs').addEventListener('scroll', updateTabArrows);
    window.addEventListener('resize', updateTabArrows);
    // PC: 탭 줄 위에서 마우스 휠을 굴리면 옆으로 이동
    $('date-tabs').addEventListener('wheel', (e) => {
      const bar = $('date-tabs');
      if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      bar.scrollLeft += e.deltaY;
    }, { passive: false });
    // 메뉴 바깥을 누르면 메뉴를 닫는다
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.detail-menu')) closeMenu();
    });
    $('btn-trip-cancel').addEventListener('click', () => $('trip-dialog').close());
    $('trip-form').addEventListener('submit', saveTrip);
    $('btn-back').addEventListener('click', showList);
    $('btn-settings').addEventListener('click', openSettings);
    $('btn-install').addEventListener('click', installApp);
    setupInstall();
    $('settings-form').addEventListener('submit', saveSettings);
    $('btn-key-show').addEventListener('click', () =>
      setKeyVisible($('settings-form').elements.mapsKey.classList.contains('masked')));
    $('btn-settings-cancel').addEventListener('click', () => $('settings-dialog').close());
    $('btn-settings-clear').addEventListener('click', () => { $('settings-form').elements.mapsKey.value = ''; });
    $('btn-import').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', onImportFile);
    $('import-form').addEventListener('submit', saveImport);
    $('btn-import-cancel').addEventListener('click', () => $('import-dialog').close());
    $('export-dialog').addEventListener('click', (e) => {
      const b = e.target.closest('[data-export]');
      if (b) exportCurrentTrip(b.dataset.export);
    });
    $('btn-export-close').addEventListener('click', () => $('export-dialog').close());
    $('btn-export-pdf').addEventListener('click', openPrint);
    $('btn-print-close').addEventListener('click', closePrint);
    $('btn-print-go').addEventListener('click', () => PrintView.print());
    // '모든 여행 백업' 버튼: 목록 위 알림과 설정 창에 있다
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-backup]');
      if (b) backupAll(b.dataset.backup);
    });
    showShareButtons($('backup-banner'));

    // 시작일을 고르면 종료일 달력이 그 날부터 열리게 한다
    const f = $('trip-form').elements;
    f.startDate.addEventListener('change', () => {
      f.endDate.min = f.startDate.value;
      if (!f.endDate.value || f.endDate.value < f.startDate.value) f.endDate.value = f.startDate.value;
    });

    // 여행 카드를 누르면 상세 화면으로
    $('screen-list').addEventListener('click', (e) => {
      const card = e.target.closest('.trip-card');
      if (card) showDetail(card.dataset.id);
    });

    Promise.all([DB.getMeta('mapsApiKey'), TravelMap.restore()])
      .then(([key]) => TravelMap.setKey(key))
      .catch(() => {}) // 키를 못 읽으면 '지도 키가 아직 없어요'로 보인다
      .then(showList)
      .catch((e) => {
        alert('저장된 데이터를 읽지 못했어요: ' + e.message);
      });
  }

  return { init, showList, showDetail };
})();

App.init();
