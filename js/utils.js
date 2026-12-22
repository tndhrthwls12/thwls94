// 여러 파일에서 같이 쓰는 작은 도구 모음 (날짜 계산, 고유 번호 만들기 등)

const Utils = (() => {
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  // 겹치지 않는 고유 번호(ID)를 만든다
  function newId() {
    if (window.crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // 'YYYY-MM-DD' 글자를 그 날 0시의 날짜로 바꾼다 (시차 때문에 하루 밀리는 문제 방지)
  function parseDate(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // 날짜를 'YYYY-MM-DD' 글자로 바꾼다
  function toDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // 오늘 날짜를 'YYYY-MM-DD'로
  function todayStr() {
    return toDateStr(new Date());
  }

  // 두 날짜 사이가 며칠인지 (b - a)
  function daysBetween(aStr, bStr) {
    const ms = parseDate(bStr) - parseDate(aStr);
    return Math.round(ms / 86400000);
  }

  // '2026.12.02 (수)' 형태로 보여 준다
  function formatDate(str) {
    const d = parseDate(str);
    return `${str.replace(/-/g, '.')} (${WEEKDAYS[d.getDay()]})`;
  }

  // 날짜 탭용 '12.02 (수)'
  function formatTab(str) {
    return `${str.slice(5).replace('-', '.')} (${WEEKDAYS[weekday(str)]})`;
  }

  // 요일 번호 (0 = 일요일 ~ 6 = 토요일)
  function weekday(str) {
    return parseDate(str).getDay();
  }

  // 시작일부터 종료일까지 모든 날짜를 'YYYY-MM-DD' 목록으로
  function dateRange(startStr, endStr) {
    const list = [];
    const d = parseDate(startStr);
    const end = parseDate(endStr);
    while (d <= end) {
      list.push(toDateStr(d));
      d.setDate(d.getDate() + 1);
    }
    return list;
  }

  // 여행 기간을 날짜 부분('2026.12.02 (수) ~ 12.05 (토)')과 길이 부분('3박 4일')으로 나눠 돌려준다
  function periodParts(startStr, endStr) {
    const nights = daysBetween(startStr, endStr);
    const sameYear = startStr.slice(0, 4) === endStr.slice(0, 4);
    const endText = sameYear ? formatDate(endStr).slice(5) : formatDate(endStr);
    const length = nights === 0 ? '당일' : `${nights}박 ${nights + 1}일`;
    return { dates: `${formatDate(startStr)} ~ ${endText}`, length };
  }

  // 여행 기간 표시: '2026.12.02 (수) ~ 12.05 (토) · 3박 4일'
  function formatPeriod(startStr, endStr) {
    const p = periodParts(startStr, endStr);
    return `${p.dates} · ${p.length}`;
  }

  // D-day 표시 글자와 종류를 돌려준다. 지난 여행이면 null
  function dday(startStr, endStr, today = todayStr()) {
    const toStart = daysBetween(today, startStr);
    if (toStart > 0) return { text: `D-${toStart}`, kind: 'before' };
    if (toStart === 0) return { text: 'D-DAY', kind: 'today' };
    if (daysBetween(today, endStr) >= 0) return { text: '여행 중', kind: 'ongoing' };
    return null;
  }

  // 사용자가 쓴 글자를 화면에 안전하게 넣기 위해 특수문자를 바꾼다
  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  return {
    newId, parseDate, toDateStr, todayStr, daysBetween, formatDate, formatTab, weekday,
    dateRange, periodParts, formatPeriod, dday, escapeHtml,
  };
})();
