// 앱 저장 파일(.json) 담당: 내보내기(백업)·불러오기 (1-4단계)
// 파일 하나에 여행 여러 개를 담을 수 있다. 여행 하나 내보내기 = 1개, '모든 여행 백업' = 전부.
// 저장소를 직접 만지지 않고 DB(db.js)만 쓴다.

const Backup = (() => {
  const APP_ID = 'travel-app';
  const FORMAT_VERSION = 1;
  const CHILD_STORES = ['items', 'stays', 'staySlots', 'checklist'];
  const MAX_FILE_BYTES = 20 * 1024 * 1024; // 이보다 큰 파일은 앱 저장 파일이 아닐 가능성이 크다
  const BACKUP_DAYS = 7;                   // 마지막 백업 후 이 날수가 지나면 알림 (PRD 4-7)

  // ===== 내보내기 =====

  // 여행 하나와 거기 딸린 기록을 모두 모은다
  async function collectTrip(trip) {
    const lists = await Promise.all(CHILD_STORES.map((s) => DB.getAllBy(s, 'tripId', trip.id)));
    const pack = { trip };
    CHILD_STORES.forEach((s, i) => { pack[s] = lists[i]; });
    return pack;
  }

  // 저장 파일 내용(글자)을 만든다. tripIds가 없으면 모든 여행
  async function build(tripIds = null) {
    const all = await DB.getAll('trips');
    const trips = tripIds ? all.filter((t) => tripIds.includes(t.id)) : all;
    const packs = await Promise.all(trips.map(collectTrip));
    const data = { app: APP_ID, version: FORMAT_VERSION, exportedAt: new Date().toISOString(), trips: packs };
    return { text: JSON.stringify(data, null, 1), count: packs.length, isAll: packs.length === all.length };
  }

  // 파일 이름: '여행기록_삿포로_2026-12-22.json' / '여행기록_전체백업_2026-12-22.json'
  // 파일 이름에 쓸 수 없는 글자(\ / : * ? " < > |)는 '_'로 바꾼다
  function fileName(label) {
    const safe = String(label).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
    return `여행기록_${safe}_${Utils.todayStr()}.json`;
  }

  // 파일로 저장(다운로드). 휴대폰은 '다운로드' 폴더에 저장된다
  function download(text, name) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // 공유용 파일: 안드로이드 크롬은 .json 파일 공유를 막는다('허가 거절됨'). 그래서 공유할 때만 내용은 같고
  // 이름 끝만 .txt인 글자 파일로 보낸다. 불러오기는 .json·.txt 둘 다 받는다
  function shareFile(text, name) {
    return new File([text], name.replace(/\.json$/, '.txt'), { type: 'text/plain' });
  }

  // 휴대폰 '공유하기'(카카오톡·드라이브 등)로 보낼 수 있는지
  // PC(마우스 화면)에서는 숨긴다: 윈도우 공유로 PC 카카오톡에 넘기면 파일이 붙지 않았다(사용자 확인). PC는 '파일로 저장' 후 끌어다 놓기
  function canShareFile() {
    if (!window.matchMedia('(pointer: coarse)').matches) return false;
    try {
      const f = shareFile('{}', 'test.json');
      return !!(navigator.canShare && navigator.canShare({ files: [f] }));
    } catch (e) {
      return false;
    }
  }

  // 공유하기로 보낸다. 사용자가 취소하면 false
  async function share(text, name) {
    const file = shareFile(text, name);
    try {
      // 파일만 넘긴다: 제목 글자를 같이 넘기면 카카오톡·OneDrive 등이 글자만 받고 파일을 버리는 경우가 있다
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false; // 사용자가 공유 창을 닫음
      if (e && e.name === 'NotAllowedError') {
        throw new Error("이 기기에서는 파일 공유가 막혀 있어요. '파일로 저장'을 써 주세요.");
      }
      throw e;
    }
  }

  // 내보내기 한 번: 파일 만들기 → 저장 또는 공유. 모든 여행이 들어갔으면 '마지막 백업 날짜'를 남긴다
  // how = 'download' | 'share'. 돌려주는 값: 내보낸 여행 수 (공유를 취소하면 0)
  async function exportTrips(tripIds, label, how) {
    const { text, count, isAll } = await build(tripIds);
    const name = fileName(label);
    if (how === 'share') {
      if (!(await share(text, name))) return 0;
    } else {
      download(text, name);
    }
    if (isAll) await DB.setMeta('lastBackupAt', new Date().toISOString());
    return count;
  }

  // 백업 알림을 띄울지: 여행이 있는데 백업한 적이 없거나, 마지막 백업 후 7일이 지났으면 글자를 돌려준다
  async function reminderText() {
    const trips = await DB.getAll('trips');
    if (!trips.length) return '';
    const last = await DB.getMeta('lastBackupAt');
    if (!last) return '아직 백업한 적이 없어요. 휴대폰 브라우저 데이터를 지우면 기록이 사라질 수 있어요.';
    const days = Math.floor((Date.now() - new Date(last).getTime()) / 86400000);
    return days >= BACKUP_DAYS ? `백업한 지 ${days}일 지났어요.` : '';
  }

  // ===== 불러오기 =====

  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);

  // 파일을 읽어 확인한다. 잘못된 파일이면 이유를 담은 오류를 던진다
  // 돌려주는 값: [{ trip, items, stays, staySlots, checklist }]
  async function readFile(file) {
    if (file.size > MAX_FILE_BYTES) throw new Error('파일이 너무 커요. 이 앱에서 내보낸 저장 파일인지 확인해 주세요.');
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (e) {
      throw new Error('파일을 읽지 못했어요. 이 앱에서 내보낸 백업 파일(.json 또는 공유로 보낸 .txt)인지 확인해 주세요.');
    }
    if (!isObj(data) || data.app !== APP_ID || !Array.isArray(data.trips)) {
      throw new Error('이 앱의 저장 파일이 아니에요.');
    }
    if (data.version > FORMAT_VERSION) {
      throw new Error('더 새 버전의 앱에서 만든 파일이에요. 화면을 새로고침한 뒤 다시 불러와 주세요.');
    }
    const packs = data.trips.map((p) => {
      const t = isObj(p) && p.trip;
      if (!isObj(t) || typeof t.id !== 'string' || typeof t.name !== 'string' || !isDate(t.startDate) || !isDate(t.endDate)) {
        throw new Error('파일 안의 여행 정보가 망가져 있어요.');
      }
      const pack = { trip: t };
      CHILD_STORES.forEach((s) => {
        // 이 여행의 기록만 받는다 (id가 있는 객체만, tripId는 이 여행으로 맞춤)
        pack[s] = (Array.isArray(p[s]) ? p[s] : [])
          .filter((r) => isObj(r) && typeof r.id === 'string')
          .map((r) => ({ ...r, tripId: t.id }));
      });
      return pack;
    });
    if (!packs.length) throw new Error('파일 안에 여행이 없어요.');
    return packs;
  }

  // 사본으로 넣을 때: 모든 ID를 새로 만들고, 숙소 카드가 가리키는 숙소 ID도 새 것으로 바꾼다
  function asCopy(pack) {
    const tripId = Utils.newId();
    const stayMap = new Map(pack.stays.map((s) => [s.id, Utils.newId()]));
    const re = (r) => ({ ...r, id: Utils.newId(), tripId });
    return {
      trip: { ...pack.trip, id: tripId, name: pack.trip.name + ' (사본)' },
      items: pack.items.map(re),
      stays: pack.stays.map((s) => ({ ...s, id: stayMap.get(s.id), tripId })),
      staySlots: pack.staySlots.filter((sl) => stayMap.has(sl.stayId)).map((sl) => ({ ...re(sl), stayId: stayMap.get(sl.stayId) })),
      checklist: pack.checklist.map(re),
    };
  }

  // 여행 하나를 넣는다. mode = 'new'(없던 여행) | 'replace'(같은 여행을 파일 내용으로 바꿈) | 'copy'(사본으로 추가)
  // 바꾸기는 기존 기록 지우기 + 새 기록 넣기를 한 번에 (전부 성공 또는 전부 취소)
  async function importPack(pack, mode) {
    const p = mode === 'copy' ? asCopy(pack) : pack;
    const changes = [];
    if (mode === 'replace') {
      const old = await Promise.all(CHILD_STORES.map((s) => DB.getAllBy(s, 'tripId', p.trip.id)));
      CHILD_STORES.forEach((s, i) => old[i].forEach((r) => changes.push({ store: s, remove: r.id })));
    }
    changes.push({ store: 'trips', put: p.trip });
    CHILD_STORES.forEach((s) => p[s].forEach((r) => changes.push({ store: s, put: r })));
    await DB.commit(changes);
    return p.trip.id;
  }

  return { exportTrips, canShareFile, reminderText, readFile, importPack };
})();
