// 브라우저 안 저장고(IndexedDB)에 데이터를 넣고 꺼내는 파일
// 2단계에서 Firebase(온라인 저장소)로 바꿀 때는 이 파일만 고치면 되도록,
// 다른 파일은 DB.xxx() 함수만 부르고 IndexedDB를 직접 만지지 않는다.

const DB = (() => {
  const DB_NAME = 'travel-app';
  const DB_VERSION = 1;

  // 저장 묶음(PRD 7장). 'tripId' 색인 = 여행별로 빨리 찾기 위한 목차
  const STORES = {
    trips: [],
    items: ['tripId'],
    stays: ['tripId'],
    staySlots: ['tripId', 'stayId'],
    checklist: ['tripId'],
    meta: null, // 마지막 백업 날짜 같은 앱 설정값 (key-value)
  };

  let dbPromise = null;

  // 저장고를 연다. 처음이면 저장 묶음을 만든다
  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const [name, indexes] of Object.entries(STORES)) {
          if (db.objectStoreNames.contains(name)) continue;
          if (indexes === null) {
            db.createObjectStore(name); // meta: 이름표(key)를 따로 붙여 저장
          } else {
            const store = db.createObjectStore(name, { keyPath: 'id' });
            indexes.forEach((idx) => store.createIndex(idx, idx));
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  // 요청 하나를 Promise로 감싸 결과를 기다릴 수 있게 한다
  async function run(storeName, mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = action(tx.objectStore(storeName));
      let result;
      req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  // 하나 저장(같은 ID가 있으면 덮어씀)
  function put(storeName, record) {
    return run(storeName, 'readwrite', (s) => s.put(record));
  }

  // ID로 하나 꺼내기
  function get(storeName, id) {
    return run(storeName, 'readonly', (s) => s.get(id));
  }

  // 전부 꺼내기
  function getAll(storeName) {
    return run(storeName, 'readonly', (s) => s.getAll());
  }

  // 색인으로 골라 꺼내기 (예: 어떤 여행의 일정 카드 전부)
  function getAllBy(storeName, indexName, value) {
    return run(storeName, 'readonly', (s) => s.index(indexName).getAll(value));
  }

  // ID로 하나 지우기
  function remove(storeName, id) {
    return run(storeName, 'readwrite', (s) => s.delete(id));
  }

  // 여러 저장 묶음을 한 번에 다룬다. 중간에 하나라도 실패하면 전부 없던 일로 되돌린다
  async function runMany(storeNames, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      fn(tx);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  // 여러 저장·삭제를 한 번에 처리한다
  // changes = [{ store: 'trips', put: 기록 }, { store: 'items', remove: ID }, ...]
  function commit(changes) {
    const names = [...new Set(changes.map((c) => c.store))];
    return runMany(names, (tx) => {
      changes.forEach((c) => {
        const s = tx.objectStore(c.store);
        if ('put' in c) s.put(c.put);
        else s.delete(c.remove);
      });
    });
  }

  // 여행 하나와 거기 딸린 일정·숙소·체크리스트를 모두 지운다
  function removeTrip(tripId) {
    const children = ['items', 'stays', 'staySlots', 'checklist'];
    return runMany(['trips', ...children], (tx) => {
      tx.objectStore('trips').delete(tripId);
      children.forEach((name) => {
        const store = tx.objectStore(name);
        const req = store.index('tripId').getAllKeys(tripId);
        req.onsuccess = () => req.result.forEach((key) => store.delete(key));
      });
    });
  }

  // 앱 설정값 저장/읽기
  function setMeta(key, value) {
    return run('meta', 'readwrite', (s) => s.put(value, key));
  }
  function getMeta(key) {
    return run('meta', 'readonly', (s) => s.get(key));
  }

  return { open, put, get, getAll, getAllBy, remove, commit, removeTrip, setMeta, getMeta };
})();
