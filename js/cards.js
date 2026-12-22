// 일정 카드 4종(교통·숙소·장소·메모)을 담당하는 파일
// - 입력 창의 칸 만들기(formHtml), 입력값 읽고 확인하기(readForm)
// - 카드 모양 그리기(cardHtml)
// 저장·화면 이동은 app.js가 하고, 이 파일은 "모양"과 "글자"만 다룬다.

const Cards = (() => {
  const esc = Utils.escapeHtml;

  // ===== 고정 목록 =====

  const TYPES = {
    transport: { label: '교통', icon: '🚆', desc: '비행기·기차·버스 등' },
    stay: { label: '숙소', icon: '🏠', desc: '기간 동안 매일 표시' },
    place: { label: '장소', icon: '📍', desc: '관광지·식당·가게' },
    memo: { label: '메모', icon: '📝', desc: '자유롭게 적기' },
  };

  // [저장값, 화면 글자, 아이콘]
  const MODES = [
    ['plane', '비행기', '✈️'], ['train', '기차', '🚆'], ['bus', '버스', '🚌'], ['subway', '지하철', '🚇'],
    ['taxi', '택시', '🚕'], ['walk', '도보', '🚶'], ['etc', '기타', '🚩'],
  ];
  const CURRENCIES = [['KRW', '원'], ['JPY', '엔'], ['USD', '달러'], ['EUR', '유로']];
  const BOOKING_KINDS = [['', '선택 안 함'], ['site', '예약사이트'], ['mail', '메일'], ['gallery', '갤러리'], ['app', '앱'], ['etc', '기타']];
  const RESERVATIONS = [['none', '예약 불필요'], ['needed', '예약 필요'], ['done', '예약 완료']];
  // 한국과의 시차: -21시간 ~ +5시간 (한국보다 느린 곳이 대부분이라 음수가 많음)
  const TIME_DIFFS = [['', '선택 안 함']].concat(
    Array.from({ length: 27 }, (_, i) => {
      const h = i - 21;
      return [String(h), h === 0 ? '시차 없음' : `${h > 0 ? '+' : ''}${h}시간`];
    })
  );
  // 숙소 자동 카드 종류
  const STAY_SLOTS = { checkin: '체크인', depart: '숙소 출발', return: '숙소 복귀', checkout: '체크아웃' };

  // 목록에서 저장값에 맞는 화면 글자 찾기
  const labelOf = (list, value) => (list.find((x) => x[0] === value) || [])[1] || '';

  // ===== 입력 칸 도구 =====

  // opts: req(필수 표시), cls(추가 class), hidden, hideFor(이 칸을 숨길 교통 종류 목록)
  function field(label, inner, opts = {}) {
    const cls = ['field', opts.cls || ''].join(' ').trim();
    const hideFor = opts.hideFor ? ` data-hide-modes="${opts.hideFor.join(' ')}"` : '';
    return `<label class="${cls}"${opts.hidden ? ' hidden' : ''}${hideFor}>
      <span>${label}${opts.req ? ' <em>*</em>' : ''}</span>${inner}</label>`;
  }

  // 교통 종류별로 필요 없어서 숨기는 칸 (사용자 요청)
  // 택시: 편명·예약 확인 위치 / 도보: 편명·비용·예약 확인 위치 (출발지·도착지는 모든 종류에 둔다)
  const HIDE_BY_MODE = {
    route: [],
    number: ['taxi', 'walk'],
    cost: ['walk'],
    booking: ['taxi', 'walk'],
  };
  const isHidden = (part, mode) => HIDE_BY_MODE[part].includes(mode);
  function input(name, value, attrs = '') {
    return `<input name="${name}" value="${esc(value ?? '')}" ${attrs}>`;
  }
  function select(name, options, value) {
    const v = value == null ? '' : String(value);
    return `<select name="${name}">${options
      .map(([val, label]) => `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;
  }
  function textarea(name, value, placeholder, rows = 3) {
    return `<textarea name="${name}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(value || '')}</textarea>`;
  }
  // 여행 날짜 고르기 (1일차 · 12.02 (수))
  function dateSelect(name, value, dates) {
    return select(name, dates.map((d, i) => [d, `${i + 1}일차 · ${Utils.formatTab(d)}`]), value);
  }
  // 비용: 금액 + 통화. 비용을 아직 안 적었으면 여행의 대표 통화(defCurrency)가 미리 골라져 있다 (사용자 요청)
  function costFields(cost, opts = {}, defCurrency = 'KRW') {
    return field('비용', `<div class="inline-row">
      ${input('costAmount', cost ? cost.amount : '', 'type="number" min="0" step="any" inputmode="decimal" placeholder="금액"')}
      ${select('costCurrency', CURRENCIES, cost ? cost.currency : defCurrency)}
    </div>`, opts);
  }
  // 예약 확인 위치: 종류 + 짧은 메모
  function bookingFields(booking, opts = {}) {
    return field('예약 확인 위치', `<div class="inline-row">
      ${select('bookingKind', BOOKING_KINDS, booking ? booking.kind : '')}
      ${input('bookingNote', booking ? booking.note : '', 'maxlength="60" placeholder="예: 네이버 메일 11/20자"')}
    </div>`, opts);
  }
  // 위치 칸: 구글지도 링크 (숙소는 주소 칸도 함께, 장소는 사용자 요청으로 주소 칸 없음)
  function locationFields(d, withAddress) {
    return (withAddress ? field('주소', input('address', d.address, 'maxlength="120" placeholder="예: 北海道札幌市中央区..."')) : '') +
      field('구글지도 링크', input('mapUrl', d.mapUrl, 'type="url" inputmode="url" placeholder="https://maps.app.goo.gl/..."'));
  }
  const row = (...fields) => `<div class="field-row">${fields.join('')}</div>`;

  // 지도 위치 (장소·숙소): 숨은 칸(장소 ID·위도·경도·찾은 이름) + '구글에서 위치 찾기' 버튼 + 찾은 후보 목록
  // d._canSearch = 지도 키가 있어 찾기를 쓸 수 있는지
  function placeSearchHtml(d) {
    const num = (x) => (typeof x === 'number' ? String(x) : '');
    const has = typeof d.lat === 'number' && typeof d.lng === 'number';
    return `
      <div class="place-search">
        <input type="hidden" name="placeId" value="${esc(d.placeId || '')}">
        <input type="hidden" name="lat" value="${num(d.lat)}">
        <input type="hidden" name="lng" value="${num(d.lng)}">
        <input type="hidden" name="placeLabel" value="${esc(d.placeLabel || '')}">
        <div class="place-picked"${has ? '' : ' hidden'}>
          <span>📍 지도 위치: <b class="place-picked-text">${esc(d.placeLabel || '저장됨')}</b></span>
          <button type="button" class="link-btn" data-place-clear>지우기</button>
        </div>
        ${d._canSearch
          ? '<button type="button" class="btn btn-ghost btn-sm" data-place-search>🔍 구글에서 위치 찾기</button>'
          : '<small class="field-hint">⚙ 설정에 지도 키를 넣으면, 이름으로 위치를 찾아 지도에 핀을 찍을 수 있어요.</small>'}
        <ul class="place-results"></ul>
      </div>`;
  }

  // 위치를 고르거나 지웠을 때: '지도 위치' 줄을 보이거나 숨기고, 후보 목록을 닫는다
  function syncPlacePicked(form) {
    const el = form.elements;
    const box = form.querySelector('.place-search');
    if (!box) return;
    const has = el.lat.value !== '' && el.lng.value !== '';
    box.querySelector('.place-picked').hidden = !has;
    box.querySelector('.place-picked-text').textContent = el.placeLabel.value || '저장됨';
    box.querySelector('.place-results').innerHTML = '';
  }

  // 숨은 칸에서 위치를 읽는다 (없으면 모두 null)
  function readPlaceFields(el) {
    const lat = el.lat && el.lat.value !== '' ? Number(el.lat.value) : null;
    const lng = el.lng && el.lng.value !== '' ? Number(el.lng.value) : null;
    const ok = Number.isFinite(lat) && Number.isFinite(lng);
    return {
      placeId: ok && el.placeId.value ? el.placeId.value : null,
      lat: ok ? lat : null,
      lng: ok ? lng : null,
      placeLabel: ok ? el.placeLabel.value : '',
    };
  }

  // 시간 입력 칸: 오전/오후 없이 24시간제 'HH:MM' 글자로 받는다 (숫자 자판)
  function timeInput(name, value) {
    return `<input name="${name}" class="time-input" value="${esc(value || '')}" inputmode="numeric"
      maxlength="5" placeholder="예: 21:30" autocomplete="off">`;
  }

  // 사용자가 적은 시간을 'HH:MM'으로 바꾼다. 빈칸은 '', 잘못된 값은 null
  // 예: '930' → '09:30', '2130' → '21:30', '9:5' → '09:05', '21' → '21:00'
  function normalizeTime(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    let h, m;
    const withColon = s.match(/^(\d{1,2})[:.](\d{1,2})$/);
    if (withColon) {
      h = Number(withColon[1]);
      m = Number(withColon[2]);
    } else if (/^\d{1,4}$/.test(s)) {
      h = Number(s.length <= 2 ? s : s.slice(0, -2));
      m = s.length <= 2 ? 0 : Number(s.slice(-2));
    } else {
      return null;
    }
    if (h > 23 || m > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // 시간 칸을 다 적고 나왔을 때(change) 'HH:MM' 모양으로 정리
  function tidyTimeInputs(form) {
    form.querySelectorAll('.time-input').forEach((el) => {
      const t = normalizeTime(el.value);
      if (t !== null) el.value = t;
    });
  }

  // 숙소의 예약 확인 위치. 예전에 '예약 사이트' 칸에만 적어 둔 숙소는 '예약사이트 · (적은 글)'로 보여 준다
  // 둘 다 적혀 있으면 사이트 이름을 예약 확인 메모 뒤에 붙여 잃어버리지 않게 한다
  function stayBooking(s) {
    if (!s.site) return s.booking || null;
    if (!s.booking) return { kind: 'site', note: s.site };
    const note = s.booking.note || '';
    return note.includes(s.site) ? s.booking : { ...s.booking, note: note ? `${note} (${s.site})` : s.site };
  }

  // ===== 입력 창 =====

  // 새 카드의 기본값
  function defaults(type, date, dates) {
    if (type === 'stay') {
      const next = dates[dates.indexOf(date) + 1] || date;
      return { checkIn: date, checkOut: next };
    }
    if (type === 'transport') return { date, endDate: date, mode: 'plane' };
    if (type === 'place') return { date, reservation: 'none' };
    return { date };
  }

  // 종류별 입력 칸 HTML. d = 기존 값(수정) 또는 기본값(새로 만들기), dates = 여행 날짜 목록
  function formHtml(type, d, dates) {
    if (type === 'transport') {
      return (
        field('종류', select('mode', MODES, d.mode)) +
        row(field('출발 날짜', dateSelect('date', d.date, dates)), field('출발 시간', timeInput('time', d.time))) +
        row(field('도착 날짜', dateSelect('endDate', d.endDate || d.date, dates)), field('도착 시간', timeInput('endTime', d.endTime))) +
        row(field('출발지', input('from', d.from, 'maxlength="40" placeholder="예: 인천"'), { hideFor: HIDE_BY_MODE.route }),
          field('도착지', input('to', d.to, 'maxlength="40" placeholder="예: 신치토세"'), { hideFor: HIDE_BY_MODE.route })) +
        field('편명', input('number', d.number, 'maxlength="40" placeholder="항공편·열차편·버스 번호·지하철 노선"'),
          { hideFor: HIDE_BY_MODE.number }) +
        field('한국과의 시차', select('timeDiff', TIME_DIFFS, d.timeDiff) +
          '<small class="field-hint">시간은 표에 적힌 대로 입력하세요. 카드 왼쪽 도착 시간에만 시차가 반영돼요.</small>',
          { cls: 'only-plane' }) +
        costFields(d.cost, { hideFor: HIDE_BY_MODE.cost }, d._currency) +
        bookingFields(d.booking, { hideFor: HIDE_BY_MODE.booking }) +
        field('메모', textarea('memo', d.memo, '좌석, 수하물, 탑승구 등'))
      );
    }
    if (type === 'stay') {
      // 날짜별 숙소 카드에서 '수정'을 눌렀으면: 그 날 그 카드에만 들어가는 시간 칸을 맨 위에
      const slotField = d._slot
        ? field(`${STAY_SLOTS[d._slot.kind]} 시간 · ${Utils.formatTab(d._slot.date)}만`,
          timeInput('slotTime', d._slot.time) +
          '<small class="field-hint">이 날의 이 카드에만 적혀요. 아래 숙소 정보는 모든 날짜에 함께 바뀌어요.</small>')
        : '';
      return (
        slotField +
        field('숙소명', input('name', d.name, 'maxlength="60" placeholder="예: 삿포로 그랜드 호텔"'), { req: true }) +
        placeSearchHtml(d) +
        locationFields(d, true) +
        row(field('체크인', dateSelect('checkIn', d.checkIn, dates), { req: true }),
          field('체크아웃', dateSelect('checkOut', d.checkOut, dates), { req: true })) +
        costFields(d.cost, {}, d._currency) +
        bookingFields(stayBooking(d)) +
        field('메모', textarea('memo', d.memo, '체크인 시간, 조식, 주차 등'))
      );
    }
    if (type === 'place') {
      return (
        row(field('날짜', dateSelect('date', d.date, dates)), field('시간', timeInput('time', d.time))) +
        field('장소 이름', input('name', d.name, 'maxlength="60" placeholder="예: 오타루 운하"'), { req: true }) +
        placeSearchHtml(d) +
        locationFields(d, false) +
        field('예약 상태', select('reservation', RESERVATIONS, d.reservation)) +
        bookingFields(d.booking, { cls: 'only-booked' }) +
        costFields(d.cost, {}, d._currency) + // 입장료·식비 등 (가계부에 모임, 사용자 요청)
        field('메모', textarea('memo', d.memo, '영업시간, 추천 메뉴 등')) +
        `<label class="field-check"><input type="checkbox" name="visited"${d.visited ? ' checked' : ''}> 방문했어요</label>`
      );
    }
    // memo
    return (
      row(field('날짜', dateSelect('date', d.date, dates)), field('시간', timeInput('time', d.time))) +
      field('내용', textarea('memo', d.memo, '자유롭게 적어 주세요', 6), { req: true }) +
      costFields(d.cost, {}, d._currency) // 장보기·교통카드 충전 등 (가계부에 모임, 사용자 요청)
    );
  }

  // 입력 창을 처음 열었을 때 한 번 (지난번 창의 기억을 지우고 칸 상태 맞추기)
  function initForm(form) {
    delete form.dataset.prevDate;
    syncForm(form);
  }

  // 값이 바뀔 때마다: 보였다 숨겼다 하는 칸(비행기 → 시차, 예약 완료 → 예약 확인 위치),
  // 시간 모양 정리, 교통의 도착 날짜 맞추기
  function syncForm(form) {
    const el = form.elements;
    form.querySelectorAll('.only-plane').forEach((f) => { f.hidden = !(el.mode && el.mode.value === 'plane'); });
    form.querySelectorAll('.only-booked').forEach((f) => { f.hidden = !(el.reservation && el.reservation.value === 'done'); });
    form.querySelectorAll('[data-hide-modes]').forEach((f) => {
      f.hidden = !!el.mode && f.dataset.hideModes.split(' ').includes(el.mode.value);
    });
    tidyTimeInputs(form);
    if (el.endDate) {
      // 출발 날짜를 바꾸면, 같은 날이던 도착 날짜도 따라 옮긴다. 도착이 출발보다 앞서지 않게 한다
      const prev = form.dataset.prevDate;
      if (prev && el.endDate.value === prev) el.endDate.value = el.date.value;
      if (el.endDate.value < el.date.value) el.endDate.value = el.date.value;
      form.dataset.prevDate = el.date.value;
    }
  }

  // 입력값을 읽어 { data } 또는 { error }를 돌려준다
  function readForm(type, form) {
    const el = form.elements;
    const v = (name) => (el[name] ? el[name].value.trim() : '');

    let cost = null;
    const costHidden = type === 'transport' && isHidden('cost', v('mode'));
    if (v('costAmount') !== '' && !costHidden) {
      const amount = Number(v('costAmount'));
      if (!isFinite(amount) || amount < 0) return { error: '비용은 0 이상의 숫자로 적어 주세요.' };
      cost = { amount, currency: v('costCurrency') };
    }
    const booking = v('bookingKind') || v('bookingNote') ? { kind: v('bookingKind'), note: v('bookingNote') } : null;
    const mapUrl = v('mapUrl');
    if (mapUrl && !/^https?:\/\//i.test(mapUrl)) {
      return { error: '구글지도 링크는 https:// 로 시작하는 주소를 붙여 넣어 주세요.' };
    }
    const time = normalizeTime(v('time'));
    const endTime = normalizeTime(v('endTime'));
    if (time === null || endTime === null) {
      return { error: '시간은 24시간제로 00:00 ~ 23:59 사이로 적어 주세요. (예: 09:30, 2130)' };
    }

    if (type === 'transport') {
      const mode = v('mode');
      const endDate = v('endDate') || v('date');
      if (endDate < v('date')) return { error: '도착 날짜는 출발 날짜와 같거나 뒤여야 해요.' };
      // 이 종류에서 숨긴 칸은 저장하지 않는다(예전에 적어 둔 값도 비운다)
      const hide = (part) => isHidden(part, mode);
      return { data: {
        date: v('date'), endDate, time, endTime, mode,
        from: hide('route') ? '' : v('from'),
        to: hide('route') ? '' : v('to'),
        number: hide('number') ? '' : v('number'),
        timeDiff: mode === 'plane' && v('timeDiff') !== '' ? Number(v('timeDiff')) : null,
        cost: hide('cost') ? null : cost,
        booking: hide('booking') ? null : booking,
        memo: v('memo'),
      } };
    }
    if (type === 'stay') {
      if (!v('name')) return { error: '숙소명을 적어 주세요.' };
      if (v('checkOut') <= v('checkIn')) return { error: '체크아웃은 체크인 다음 날 이후로 골라 주세요.' };
      const slotTime = normalizeTime(v('slotTime'));
      if (slotTime === null) return { error: '시간은 24시간제로 00:00 ~ 23:59 사이로 적어 주세요. (예: 09:30, 2130)' };
      return {
        data: {
          name: v('name'), address: v('address'), mapUrl, checkIn: v('checkIn'), checkOut: v('checkOut'),
          cost, site: '', booking, memo: v('memo'), // site: 예전 '예약 사이트' 칸 (없앰, 예약 확인 위치로 옮겨짐)
          ...readPlaceFields(el),
        },
        slotTime, // 이 날 이 카드의 시간 (숙소 정보와 따로 저장)
      };
    }
    if (type === 'place') {
      if (!v('name')) return { error: '장소 이름을 적어 주세요.' };
      const reservation = v('reservation');
      return { data: {
        // address는 읽지 않는다: 입력 칸이 없어졌고, 예전에 적은 주소는 저장값에 그대로 남겨 지도 검색에만 쓴다
        date: v('date'), time, name: v('name'), mapUrl,
        reservation, booking: reservation === 'done' ? booking : null,
        cost, memo: v('memo'), visited: el.visited.checked,
        ...readPlaceFields(el),
      } };
    }
    if (!v('memo')) return { error: '메모 내용을 적어 주세요.' };
    return { data: { date: v('date'), time, memo: v('memo'), cost } };
  }

  // ===== 기존 숙소를 이 날짜에 추가 =====

  // 숙소의 기간을 보고 날짜별 자동 카드 종류를 만든다 → [{ date, kind }]
  // 체크인일: 체크인 + 숙소 복귀 / 중간 날: 숙소 출발 + 숙소 복귀 / 체크아웃일: 체크아웃
  function autoSlotsFor(stay) {
    const list = [];
    Utils.dateRange(stay.checkIn, stay.checkOut).forEach((date) => {
      if (date === stay.checkIn) list.push({ date, kind: 'checkin' }, { date, kind: 'return' });
      else if (date === stay.checkOut) list.push({ date, kind: 'checkout' });
      else list.push({ date, kind: 'depart' }, { date, kind: 'return' });
    });
    return list;
  }

  // 입력 칸: 어느 숙소 / 어떤 카드 / 시간
  function existingStayFormHtml(stays, value) {
    const stayOptions = stays.map((s) => [s.id, `${s.name} (${Utils.formatTab(s.checkIn)} ~ ${Utils.formatTab(s.checkOut)})`]);
    return (
      field('숙소', select('stayId', stayOptions, value.stayId), { req: true }) +
      row(field('카드 종류', select('slotKind', Object.entries(STAY_SLOTS), value.kind)),
        field('시간', timeInput('slotTime', ''))) +
      '<p class="field-hint">숙소 정보는 그대로 두고, 이 날짜에 카드 하나만 추가해요.</p>'
    );
  }

  // 위 칸의 값을 읽는다 → { data: { stayId, kind, time } } 또는 { error }
  function readExistingStayForm(form) {
    const el = form.elements;
    const time = normalizeTime(el.slotTime.value);
    if (time === null) return { error: '시간은 24시간제로 00:00 ~ 23:59 사이로 적어 주세요. (예: 09:30, 2130)' };
    return { data: { stayId: el.stayId.value, kind: el.slotKind.value, time } };
  }

  // ===== 카드 표시 =====

  // 비용 글자: 320,000원 / 12,000엔
  function formatCost(cost) {
    if (!cost || cost.amount == null) return '';
    return cost.amount.toLocaleString('ko-KR') + labelOf(CURRENCIES, cost.currency);
  }
  function formatBooking(b) {
    if (!b) return '';
    return [labelOf(BOOKING_KINDS, b.kind), b.note].filter(Boolean).join(' · ');
  }
  function formatTimeDiff(h) {
    return h == null ? '' : labelOf(TIME_DIFFS, String(h));
  }

  // '구글 지도로 열기' 주소: 링크가 있으면 그 링크, 없으면 이름+주소로 검색
  function mapLink(x) {
    if (x.mapUrl && /^https?:\/\//i.test(x.mapUrl)) return x.mapUrl;
    const q = [x.name, x.address].filter(Boolean).join(' ');
    // 구글에서 찾은 장소면 그 장소 ID로 정확히 연다
    const id = x.placeId ? '&query_place_id=' + encodeURIComponent(x.placeId) : '';
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q) + id;
  }

  // 펼친 카드의 '항목: 내용' 줄들 (빈 항목은 건너뜀)
  function rows(list) {
    const filled = list.filter(([, value]) => value);
    if (!filled.length) return '';
    return `<dl class="detail-rows">${filled.map(([k, value]) => `<dt>${k}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;
  }

  const badge = (text, cls) => `<span class="badge ${cls}">${esc(text)}</span>`;
  const btn = (action, label, key, cls = '') =>
    `<button type="button" class="btn btn-ghost btn-sm ${cls}" data-action="${action}" data-key="${esc(key)}">${label}</button>`;
  const mapBtn = (x) =>
    `<a class="btn btn-ghost btn-sm" href="${esc(mapLink(x))}" target="_blank" rel="noopener">🗺️ 구글 지도로 열기</a>`;

  // 날짜가 며칠 차이 나는지 짧은 글자로 (1 → '전날'/'다음날', 2 → '2일 전'/'2일 뒤')
  const shiftLabel = (n, before) => (n === 1 ? (before ? '전날' : '다음날') : `${n}일 ${before ? '전' : '뒤'}`);

  // 간략 화면(왼쪽 시간 칸)에 보일 도착 날짜·시간
  // 시차를 입력했으면 사용자가 적은 도착 시간에 시차를 더한다 (예: 16:00, 시차 -1시간 → 15:00)
  // 펼친 카드·수정 창에는 사용자가 적은 값 그대로 보인다
  function shownArrival(it) {
    const endDate = it.endDate || it.date;
    if (!it.endTime || !it.timeDiff || !/^\d{2}:\d{2}$/.test(it.endTime)) {
      return { date: endDate, time: it.endTime || '' };
    }
    const [h, m] = it.endTime.split(':').map(Number);
    let mins = h * 60 + m + it.timeDiff * 60;
    const dayMove = Math.floor(mins / 1440); // 시차 때문에 날짜가 바뀌는 만큼
    mins -= dayMove * 1440;
    const d = Utils.parseDate(endDate);
    d.setDate(d.getDate() + dayMove);
    const date = Utils.toDateStr(d);
    const time = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    return { date: date < it.date ? it.date : date, time }; // 출발 날짜보다 앞서지는 않게
  }

  // 카드 왼쪽 시간 칸. 교통은 출발 시간 / - / 도착 시간(시차 반영)을 세로로,
  // 날짜를 넘는 교통은 보고 있는 날짜(day) 기준으로 '전날'·'다음날' 표시
  function timeColumnHtml(it, day) {
    if (it.type !== 'transport') return esc(it.time || '');
    const arrival = shownArrival(it);
    const depShift = Utils.daysBetween(it.date, day);      // 출발이 며칠 전인지
    const arrShift = Utils.daysBetween(day, arrival.date); // 도착이 며칠 뒤인지
    const tag = (text) => `<small class="day-shift">${text}</small>`;
    // 모양: 첫 줄 '14:00-', 둘째 줄 '15:00' (도착만 있으면 '-15:00')
    let html = '';
    if (it.time) {
      html += (depShift > 0 ? tag(shiftLabel(depShift, true)) : '') +
        `<span>${esc(it.time)}${arrival.time ? '-' : ''}</span>`;
    }
    if (arrival.time) {
      html += `<span>${it.time ? '' : '-'}${esc(arrival.time)}</span>` +
        (arrShift > 0 ? tag(shiftLabel(arrShift, false)) : '');
    }
    return html;
  }

  // 총 이동시간 글자: 사용자가 입력한 출발·도착 날짜와 시간 그대로 계산 (시차는 빼지 않음)
  // 출발·도착 시간이 둘 다 있을 때만. 예: '2시간 30분', '45분', '3시간'
  function durationText(it) {
    if (it.type !== 'transport' || !it.time || !it.endTime) return '';
    const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    if (!/^\d{2}:\d{2}$/.test(it.time) || !/^\d{2}:\d{2}$/.test(it.endTime)) return '';
    const days = Utils.daysBetween(it.date, it.endDate || it.date);
    const total = days * 1440 + toMin(it.endTime) - toMin(it.time);
    if (total <= 0) return ''; // 도착이 출발보다 빠르게 입력된 경우는 표시하지 않음
    const h = Math.floor(total / 60), m = total % 60;
    return [h ? `${h}시간` : '', m ? `${m}분` : ''].filter(Boolean).join(' ');
  }

  // 펼친 교통 카드의 '시간' 줄. 날짜를 넘으면 날짜도 함께
  function transportTimeText(it) {
    const endDate = it.endDate || it.date;
    if (endDate === it.date) return [it.time, it.endTime].filter(Boolean).join(' → ');
    const dep = `${Utils.formatTab(it.date)} ${it.time || ''}`.trim();
    const arr = `${Utils.formatTab(endDate)} ${it.endTime || ''}`.trim();
    return `${dep} → ${arr}`;
  }

  // 카드 하나의 HTML. day = 지금 보고 있는 날짜
  // entry = { kind: 'item', item } 또는 { kind: 'stay', stay, slot: 날짜별 숙소 카드 기록(staySlots) }
  function cardHtml(entry, expanded, day) {
    let key, band, time = '', title = '', memo = '', detail = '', actions = '', flowHtml = '';

    if (entry.kind === 'stay') {
      const s = entry.stay;
      key = `slot:${entry.slot.id}`;
      band = 'stay';
      time = esc(entry.slot.time || '');
      title = `🏠 ${STAY_SLOTS[entry.slot.kind]} · ${esc(s.name)}`;
      memo = s.memo;
      const nights = Utils.daysBetween(s.checkIn, s.checkOut);
      detail = rows([
        ['주소', s.address],
        ['기간', `${Utils.formatTab(s.checkIn)} ~ ${Utils.formatTab(s.checkOut)} · ${nights}박`],
        ['비용', formatCost(s.cost)],
        ['예약 확인', formatBooking(stayBooking(s))],
      ]);
      actions = mapBtn(s) + btn('edit', '수정', key) + btn('delete', '이 날 카드 삭제', key, 'danger-text');
    } else {
      const it = entry.item;
      key = `item:${it.id}`;
      time = timeColumnHtml(it, day || it.date);
      memo = it.memo;

      if (it.type === 'transport') {
        band = 'transport';
        const icon = MODES.find((m) => m[0] === it.mode)?.[2] || '🚩';
        const route = it.from && it.to ? `${it.from}→${it.to}` : it.from || it.to || '';
        const cost = formatCost(it.cost);
        // 접은 화면 (사용자 요청): 맨 윗줄 = 아이콘·편명·출발지→도착지 (길면 …로 줄임)
        // 그 뒤 시차(있을 때만)·(소요시간)·메모는 이어 쓰고, 자리가 모자라면 항목째 다음 줄로. 비용은 펼친 화면에만
        const numberChip = it.number ? `<span class="code-chip">${esc(it.number)}</span>` : '';
        const routeText = route || (it.number ? '' : labelOf(MODES, it.mode));
        const parts = [`<span class="flow-item flow-head">${icon} ${numberChip}${esc(routeText)}</span>`];
        if (it.timeDiff) parts.push(`<span class="flow-item">${badge('시차 ' + formatTimeDiff(it.timeDiff), 'badge-diff')}</span>`);
        const duration = durationText(it);
        if (duration) parts.push(`<span class="flow-item flow-sub flow-duration">(${duration})</span>`);
        if (it.memo) parts.push(`<span class="flow-item flow-sub flow-memo">${esc(it.memo)}</span>`);
        flowHtml = `<span class="card-flow">${parts.join('')}</span>`;
        memo = '';
        detail = rows([
          ['종류', labelOf(MODES, it.mode)],
          ['시간', transportTimeText(it)],
          ['출발지', it.from],
          ['도착지', it.to],
          ['편명', it.number],
          ['시차', formatTimeDiff(it.timeDiff)],
          ['비용', cost],
          ['예약 확인', formatBooking(it.booking)],
        ]);
      } else if (it.type === 'place') {
        band = it.visited ? 'visited' : 'place';
        title = `📍 ${esc(it.name)}` +
          (it.reservation === 'needed' ? badge('예약 필요', 'badge-needed') : '') +
          (it.reservation === 'done' ? badge('예약 완료', 'badge-done') : '') +
          (it.visited ? badge('방문 ✓', 'badge-visited') : '');
        detail = rows([
          ['예약', labelOf(RESERVATIONS, it.reservation)],
          ['예약 확인', formatBooking(it.booking)],
          ['비용', formatCost(it.cost)],
        ]);
        actions = mapBtn(it) + btn('visit', it.visited ? '방문 취소' : '✓ 방문 체크', key);
      } else {
        band = 'memo';
        title = '';
        detail = rows([['비용', formatCost(it.cost)]]);
      }
      actions += btn('copy', '복사', key) + btn('edit', '수정', key) + btn('delete', '삭제', key, 'danger-text');
    }
    // 전날 출발해 이 날 도착하는 교통은 맨 위에 고정 (순서는 출발한 날에서 바꾼다)
    const fixed = entry.kind === 'item' && day && entry.item.date !== day;

    const isMemoCard = entry.kind === 'item' && entry.item.type === 'memo';
    // 메모 줄: 교통은 '(총 이동시간)' 다음에 바로 메모
    const duration = entry.kind === 'item' && !flowHtml ? durationText(entry.item) : ''; // 교통은 flowHtml 안에
    const memoHtml = [duration ? `<span class="duration">(${duration})</span>` : '', memo ? esc(memo) : '']
      .filter(Boolean).join(' ');
    return `
      <article class="card band-${band}${expanded ? ' expanded' : ''}${fixed ? ' card-fixed' : ''}" data-key="${esc(key)}">
        <div class="card-row">
          <button type="button" class="card-summary" aria-expanded="${expanded}">
            <span class="card-time">${time}</span>
            <span class="card-main">
              ${flowHtml}
              ${title ? `<span class="card-title">${title}</span>` : ''}
              ${memoHtml ? `<span class="card-memo${isMemoCard ? ' main' : ''}">${memoHtml}</span>` : ''}
            </span>
          </button>
          ${fixed ? '' : '<span class="drag-handle" title="끌어서 순서 바꾸기" aria-label="끌어서 순서 바꾸기">≡</span>'}
        </div>
        <div class="card-detail">
          ${detail}
          <div class="card-actions">${actions}</div>
        </div>
      </article>`;
  }

  // 비용 기록들을 통화별로 더한 글자 (환율 환산 없음). 예: '350,000원 · 42,000엔'. 비용이 하나도 없으면 ''
  function sumCostText(records) {
    const sums = {};
    records.forEach((r) => {
      if (!r.cost || r.cost.amount == null) return;
      sums[r.cost.currency] = (sums[r.cost.currency] || 0) + r.cost.amount;
    });
    return CURRENCIES
      .filter(([code]) => sums[code] != null)
      .map(([code]) => formatCost({ amount: Math.round(sums[code] * 100) / 100, currency: code }))
      .join(' · ');
  }

  // 숙소 비용을 셀 날짜: 체크인 날 (여행 기간 밖이면 가장 가까운 여행 날짜)
  function stayCostDate(stay, trip) {
    if (stay.checkIn < trip.startDate) return trip.startDate;
    if (stay.checkIn > trip.endDate) return trip.endDate;
    return stay.checkIn;
  }

  // 가계부 한 줄의 이름 (교통: 아이콘·편명·구간, 숙소: 이름·N박)
  function ledgerLabel(record, isStay) {
    if (isStay) return `🏠 ${record.name} (${Utils.daysBetween(record.checkIn, record.checkOut)}박)`;
    if (record.type === 'transport') {
      const icon = MODES.find((m) => m[0] === record.mode)?.[2] || '🚩';
      const route = record.from && record.to ? `${record.from}→${record.to}` : record.from || record.to || '';
      return `${icon} ${[record.number, route].filter(Boolean).join(' ') || labelOf(MODES, record.mode)}`;
    }
    if (record.type === 'place') return `📍 ${record.name}`;
    return `📝 ${(record.memo || '').split('\n')[0]}`;
  }

  // 시간 칸에 적는 동안: 숫자와 ':'만 남긴다
  function filterTimeTyping(el) {
    const clean = el.value.replace(/[^\d:]/g, '');
    if (clean !== el.value) el.value = clean;
  }

  return {
    TYPES, STAY_SLOTS, CURRENCIES, syncPlacePicked, defaults, formHtml, initForm, syncForm, readForm, cardHtml, filterTimeTyping, normalizeTime,
    shownArrival, autoSlotsFor, existingStayFormHtml, readExistingStayForm, sumCostText, stayCostDate, ledgerLabel, formatCost,
  };
})();
