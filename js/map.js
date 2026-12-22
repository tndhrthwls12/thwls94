// 구글 지도 담당 파일
// 그날 장소·숙소 카드를 순서대로 핀으로 찍고 점선으로 잇는다. 장소 이름으로 구글에서 위치(좌표)를 찾는 일도 여기서 한다.
//
// ⚠ 구글 지도 API 키를 이 파일(코드)에 적지 마세요. 코드는 GitHub에 공개돼요.
//   (사용자 결정) 키는 앱 '설정' 창에서 기기마다 입력해 그 기기 브라우저(IndexedDB meta 'mapsApiKey')에만 저장하고,
//   2단계에서는 초대받아 구글 로그인한 멤버에게만 Firebase에서 건넨다.

const TravelMap = (() => {
  let apiKey = '';          // 설정 창에서 저장한 키 (App.init이 setKey로 넣어 준다)
  let loadPromise = null;   // 구글 지도 프로그램을 한 번만 불러오기 위한 약속
  let authFailed = false;   // 키가 틀렸거나 이 주소에서 쓸 수 없는 키
  let container = null;     // 지도 구역 (#map-area)
  let map = null;           // 구글 지도
  let overlays = [];        // 지금 지도에 그린 핀·점선 (날짜를 바꾸면 지운다)
  let fitKey = '';          // 마지막으로 화면을 맞춘 '여행|날짜' (같은 날짜에서 순서만 바꾸면 다시 맞추지 않는다)
  let lastDay = null;       // 마지막으로 그린 날 (온라인이 되거나 지도가 늦게 준비되면 다시 그린다)
  let handlers = {};        // App이 넘겨주는 동작: onPinClick(이름표), onSettings()
  let collapsed = false;    // 지도 접기

  const DEFAULT_CENTER = { lat: 37.5665, lng: 126.978 }; // 핀이 하나도 없을 때 (서울)
  const MAP_ID = 'DEMO_MAP_ID'; // 숫자 핀(고급 마커)에 필요한 지도 ID. 구글이 제공하는 기본값

  // 설정 창에서 저장한 키를 넣는다
  function setKey(key) {
    apiKey = (key || '').trim();
  }
  function hasKey() {
    return !!apiKey && !authFailed;
  }

  // 구글 지도 프로그램을 불러온다 (처음 한 번만, 인터넷 필요)
  function load() {
    if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
    if (!loadPromise) {
      loadPromise = new Promise((resolve, reject) => {
        // 키가 틀렸거나, 구글 클라우드에서 허락한 주소가 아니면 구글이 이 함수를 부른다
        window.gm_authFailure = () => {
          authFailed = true;
          placeholder('지도 키를 쓸 수 없어요',
            '키가 맞는지, 구글 클라우드에서 이 주소를 허락했는지 확인해 주세요', true);
        };
        window.__travelMapReady = () => resolve();
        const s = document.createElement('script');
        s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(apiKey) +
          '&v=weekly&loading=async&language=ko&callback=__travelMapReady';
        s.async = true;
        s.onerror = () => { loadPromise = null; s.remove(); reject(new Error('지도를 불러오지 못했어요')); };
        document.head.appendChild(s);
      });
    }
    return loadPromise;
  }

  // ===== 지도 구역 =====

  // 여행 상세 화면을 열 때: 지도 구역을 준비한다. opts = { onPinClick, onSettings }
  function show(el, trip, opts = {}) {
    handlers = opts;
    if (container !== el) {
      container = el;
      container.innerHTML = `
        <div class="map-canvas"></div>
        <div class="map-cover" hidden></div>
        <p class="map-note" hidden></p>
        <button type="button" class="map-toggle" aria-label="지도 접기"></button>`;
      container.querySelector('.map-toggle').addEventListener('click', () => setCollapsed(!collapsed, true));
      container.querySelector('.map-cover').addEventListener('click', (e) => {
        if (e.target.closest('[data-map-settings]') && handlers.onSettings) handlers.onSettings();
      });
      window.addEventListener('online', () => { if (lastDay) showDay(...lastDay); });
      window.addEventListener('offline', () => { if (lastDay) showDay(...lastDay); });
    }
    setCollapsed(collapsed, false);
    fitKey = ''; // 다른 여행이면 화면을 새로 맞춘다
  }

  // 지도 접기·펼치기 (작은 화면용). save = 이 기기에 기억할지
  function setCollapsed(value, save) {
    collapsed = value;
    const screen = document.getElementById('screen-detail');
    if (screen) screen.classList.toggle('map-collapsed', collapsed);
    if (container) {
      const btn = container.querySelector('.map-toggle');
      btn.textContent = collapsed ? '🗺️ 지도 펼치기 ▾' : '접기 ▴';
      btn.setAttribute('aria-label', collapsed ? '지도 펼치기' : '지도 접기');
    }
    if (save) DB.setMeta('mapCollapsed', collapsed).catch(() => {});
  }

  // 지도 대신 안내를 덮어 보여 준다. withSettings = '설정 열기' 버튼을 함께
  function placeholder(title, sub, withSettings) {
    if (!container) return;
    const cover = container.querySelector('.map-cover');
    cover.innerHTML = `
      <div class="map-placeholder">
        <div class="icon">🗺️</div>
        <div>${Utils.escapeHtml(title)}</div>
        ${sub ? `<small>${Utils.escapeHtml(sub)}</small>` : ''}
        ${withSettings ? '<button type="button" class="btn btn-ghost btn-sm" data-map-settings>⚙ 설정 열기</button>' : ''}
      </div>`;
    cover.hidden = false;
    container.querySelector('.map-note').hidden = true;
  }

  // 위도·경도가 있는지
  const hasLL = (x) => x && typeof x.lat === 'number' && typeof x.lng === 'number';

  // 그날 카드(entries, 화면 순서)로 지도에 그릴 것을 정한다
  // 장소 = 1, 2, 3… 숫자 핀 (방문하면 연두), 숙소 = 🏠 핀 (같은 날 두 번 나와도 하나), 점선 = 카드 순서대로 모든 핀을 잇는다
  function planDay(entries) {
    const pins = [];
    const path = [];
    const stayPins = new Set();
    let num = 0;
    let missing = 0;
    entries.forEach((e) => {
      if (e.kind === 'item' && e.item.type === 'place') {
        if (!hasLL(e.item)) { missing++; return; }
        num++;
        const pos = { lat: e.item.lat, lng: e.item.lng };
        pins.push({ kind: e.item.visited ? 'visited' : 'place', label: String(num), title: e.item.name, pos, key: `item:${e.item.id}` });
        path.push(pos);
      } else if (e.kind === 'stay') {
        if (!hasLL(e.stay)) { if (!stayPins.has(e.stay.id)) missing++; stayPins.add(e.stay.id); return; }
        const pos = { lat: e.stay.lat, lng: e.stay.lng };
        if (!stayPins.has(e.stay.id)) {
          stayPins.add(e.stay.id);
          pins.push({ kind: 'stay', label: '🏠', title: e.stay.name, pos, key: `slot:${e.slot.id}` });
        }
        path.push(pos); // 출발·복귀 모두 점선은 그린다
      }
    });
    return { pins, path, missing };
  }

  // 그날 핀과 점선을 그린다. 날짜를 바꿨으면 핀이 모두 보이게 화면을 맞춘다
  async function showDay(trip, date, entries) {
    lastDay = [trip, date, entries];
    if (!container) return;
    if (!apiKey) return placeholder('지도 키가 아직 없어요', '목록 화면의 ⚙ 설정에서 구글 지도 키를 넣으면 지도가 보여요', true);
    if (authFailed) return placeholder('지도 키를 쓸 수 없어요', '키가 맞는지, 구글 클라우드에서 이 주소를 허락했는지 확인해 주세요', true);
    if (!navigator.onLine) return placeholder('오프라인 상태에서는 지도를 볼 수 없어요', '인터넷에 연결되면 다시 보여요');
    try {
      await load();
      const [{ Map }, { AdvancedMarkerElement }] = await Promise.all([
        google.maps.importLibrary('maps'),
        google.maps.importLibrary('marker'),
      ]);
      if (authFailed) return;
      if (lastDay[1] !== date || lastDay[0].id !== trip.id) return; // 그사이 다른 날짜로 바뀜
      if (!map) {
        map = new Map(container.querySelector('.map-canvas'), {
          center: DEFAULT_CENTER, zoom: 12, mapId: MAP_ID,
          disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: 'greedy',
        });
      }
      container.querySelector('.map-cover').hidden = true;
      draw(planDay(entries), `${trip.id}|${date}`, AdvancedMarkerElement);
    } catch (e) {
      placeholder('지도를 불러오지 못했어요', '인터넷 연결을 확인하고 다시 열어 주세요');
    }
  }

  // 핀·점선을 지도에 그린다
  function draw(plan, key, AdvancedMarkerElement) {
    overlays.forEach((o) => { if (o.setMap) o.setMap(null); else o.map = null; });
    overlays = [];
    plan.pins.forEach((p) => {
      const el = document.createElement('div');
      el.className = `map-pin pin-${p.kind}`;
      el.textContent = p.label;
      const marker = new AdvancedMarkerElement({ map, position: p.pos, content: el, title: p.title, gmpClickable: true });
      marker.addListener('click', () => { if (handlers.onPinClick) handlers.onPinClick(p.key); });
      overlays.push(marker);
    });
    if (plan.path.length > 1) {
      overlays.push(new google.maps.Polyline({
        map, path: plan.path, strokeOpacity: 0, // 선 자체는 숨기고, 아래 짧은 줄을 반복해 점선으로
        icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, strokeColor: '#3a7bd5', scale: 3 }, offset: '0', repeat: '12px' }],
      }));
    }

    // 안내: 핀이 없거나, 위치를 못 찾은 장소가 있을 때
    const note = container.querySelector('.map-note');
    const msgs = [];
    if (!plan.pins.length) msgs.push('이 날 지도에 표시할 장소가 없어요');
    if (plan.missing) msgs.push(`위치가 없는 장소·숙소 ${plan.missing}곳 · 카드 수정 → '구글에서 위치 찾기'`);
    note.textContent = msgs.join(' · ');
    note.hidden = !msgs.length;

    // 날짜(또는 여행)를 바꿨을 때만 화면 맞춤
    if (key !== fitKey && plan.pins.length) {
      fitKey = key;
      if (plan.pins.length === 1) {
        map.setCenter(plan.pins[0].pos);
        map.setZoom(15);
      } else {
        const bounds = new google.maps.LatLngBounds();
        plan.pins.forEach((p) => bounds.extend(p.pos));
        map.fitBounds(bounds, 40);
      }
    }
  }

  // ===== 장소 찾기 =====

  // 이름으로 구글 장소를 찾아 후보(최대 5곳)를 돌려준다: [{ placeId, name, address, lat, lng }]
  // near = 이 근처를 먼저 찾는다 (여행의 다른 핀 위치, 없으면 null)
  // 사용량을 아끼려고 사용자가 '찾기'를 누를 때만 묻고, 고른 결과는 카드에 저장해 다시 묻지 않는다 (PRD 9장)
  async function searchPlaces(query, near) {
    if (!hasKey()) throw new Error('지도 키가 없어요. 목록 화면의 ⚙ 설정에서 넣어 주세요.');
    if (!navigator.onLine) throw new Error('인터넷에 연결되어 있지 않아요.');
    await load();
    const { Place } = await google.maps.importLibrary('places');
    const request = {
      textQuery: query,
      fields: ['id', 'displayName', 'formattedAddress', 'location'],
      maxResultCount: 5,
      language: 'ko',
    };
    if (near) request.locationBias = near;
    const { places } = await Place.searchByText(request);
    return (places || []).filter((p) => p.location).map((p) => ({
      placeId: p.id,
      name: p.displayName || query,
      address: p.formattedAddress || '',
      lat: p.location.lat(),
      lng: p.location.lng(),
    }));
  }

  // ===== PDF용 지도 그림 (구글 정적 지도, Maps Static API) =====

  // 그날 카드로 지도 그림 주소를 만든다. 키가 없거나 핀이 없으면 ''
  // 화면 지도와 같은 규칙(planDay): 장소 = 숫자(10번째부터 A, B…), 방문 = 연두, 숙소 = 주황 H, 선 = 카드 순서
  // 정적 지도는 점선을 못 그려서 실선으로 잇는다
  function staticMapUrl(entries, width = 640, height = 360) {
    if (!apiKey) return '';
    const plan = planDay(entries);
    if (!plan.pins.length) return '';
    const ll = (p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
    const params = [
      `size=${width}x${height}`, 'scale=2', 'language=ko', 'maptype=roadmap',
      'key=' + encodeURIComponent(apiKey),
    ];
    let n = 0;
    plan.pins.forEach((p) => {
      let style;
      if (p.kind === 'stay') style = 'color:0xf39a3d|label:H';
      else {
        n++;
        const label = n <= 9 ? String(n) : String.fromCharCode(64 + n - 9); // 10 → A
        style = `color:${p.kind === 'visited' ? '0x6fba45' : '0x333333'}|label:${n <= 35 ? label : ''}`;
      }
      params.push('markers=' + encodeURIComponent(`${style}|${ll(p.pos)}`));
    });
    if (plan.path.length > 1) {
      params.push('path=' + encodeURIComponent('color:0x3a7bd5cc|weight:4|' + plan.path.map(ll).join('|')));
    }
    if (plan.pins.length === 1) params.push('zoom=15');
    return 'https://maps.googleapis.com/maps/api/staticmap?' + params.join('&');
  }

  // 이 기기에 기억한 '지도 접기' 상태를 불러온다
  async function restore() {
    try { collapsed = !!(await DB.getMeta('mapCollapsed')); } catch (e) { collapsed = false; }
  }

  return { setKey, hasKey, restore, show, showDay, searchPlaces, planDay, staticMapUrl };
})();
