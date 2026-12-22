// PDF 인쇄 화면 (1-4단계 ④, PRD 6장)
// 첫 페이지: 여행 이름·기간·여행지·동반인·숙소 목록·날짜별 요약·총 여행 경비
// 날짜마다 한 페이지: 그날 지도 그림(정적 지도) + 모든 카드를 펼친 상태로
// 화면에서 미리 보고 '인쇄 / PDF 저장'을 누르면 브라우저 인쇄 창이 뜬다 → 대상 'PDF로 저장'

const PrintView = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => Utils.escapeHtml(s);

  // 인쇄 화면을 그린다. data = { trip, items, stays, days: [{ date, entries }] }
  function render(data) {
    const { trip, items, stays, days } = data;
    // 그날 비용: 일정은 카드 날짜(교통은 출발 날짜), 숙소는 체크인 날 (화면·가계부와 같은 규칙)
    const costOf = (date) => Cards.sumCostText([
      ...items.filter((it) => it.date === date),
      ...stays.filter((s) => Cards.stayCostDate(s, trip) === date),
    ]);
    $('print-pages').innerHTML = coverHtml(trip, items, stays) + days.map((d, i) => dayHtml(d, i, costOf(d.date))).join('');
    // 지도 그림을 못 받으면(정적 지도 API가 꺼져 있는 등) 그림 자리에 안내
    $('print-pages').querySelectorAll('img.print-map').forEach((img) => {
      img.addEventListener('error', () => {
        img.replaceWith(Object.assign(document.createElement('p'), {
          className: 'print-map-missing',
          textContent: "지도 그림을 불러오지 못했어요. 구글 클라우드에서 'Maps Static API'를 켜고 키 제한 목록에 넣었는지 확인해 주세요.",
        }));
      }, { once: true });
    });
  }

  // 첫 페이지
  function coverHtml(trip, items, stays) {
    const period = Utils.periodParts(trip.startDate, trip.endDate);
    const total = Cards.sumCostText([...items, ...stays]);
    const staysSorted = [...stays].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    const info = [
      ['기간', `${period.dates} · ${period.length}`],
      ['여행지', trip.destination],
      ['동반인', trip.companions],
    ].filter(([, v]) => v);
    return `
      <section class="print-page print-cover">
        <h1>${esc(trip.name)}</h1>
        <dl class="print-info">${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>

        ${staysSorted.length ? `
        <h2>🏠 숙소</h2>
        <table class="print-table">
          <thead><tr><th>숙소</th><th>기간</th><th>주소</th></tr></thead>
          <tbody>${staysSorted.map((s) => `
            <tr>
              <td>${esc(s.name)}</td>
              <td class="nowrap">${esc(Utils.formatTab(s.checkIn))} ~ ${esc(Utils.formatTab(s.checkOut))}<br>${Utils.daysBetween(s.checkIn, s.checkOut)}박</td>
              <td>${esc(s.address || '')}</td>
            </tr>`).join('')}
          </tbody>
        </table>` : ''}

        ${transportTable(items, 'plane', '✈️ 비행기')}
        ${transportTable(items, 'train', '🚆 기차')}

        ${total ? `<p class="print-total"><span>총 여행 경비</span><b>${esc(total)}</b></p>
        <p class="print-note">통화별로 따로 더했어요(환율 환산 없음). 숙소 비용은 체크인 날에 들어가요.</p>` : ''}
      </section>`;
  }

  // 첫 장의 비행기·기차 표: 숙소 표처럼 항목 먼저, 날짜는 옆에 (사용자 요청)
  function transportTable(items, mode, title) {
    const list = items.filter((it) => it.type === 'transport' && it.mode === mode)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'));
    if (!list.length) return '';
    const when = (it) => {
      const end = it.endDate || it.date;
      const start = `${Utils.formatTab(it.date)}${it.time ? ' ' + it.time : ''}`;
      if (!it.endTime && end === it.date) return start;
      return `${start} → ${end !== it.date ? Utils.formatTab(end) + ' ' : ''}${it.endTime || ''}`.trim();
    };
    const name = (it) => {
      const route = [it.from, it.to].filter(Boolean).join('→');
      return [it.number, route].filter(Boolean).join(' ') || title.split(' ')[1];
    };
    return `
        <h2>${title}</h2>
        <table class="print-table">
          <thead><tr><th>${mode === 'plane' ? '편명 · 구간' : '구간'}</th><th>날짜</th></tr></thead>
          <tbody>${list.map((it) => `
            <tr><td>${esc(name(it))}</td><td class="nowrap">${esc(when(it))}</td></tr>`).join('')}
          </tbody>
        </table>`;
  }

  // 날짜 한 페이지
  function dayHtml(day, index, dayCost) {
    const mapUrl = TravelMap.staticMapUrl(day.entries);
    return `
      <section class="print-page print-day">
        <h2>${index + 1}일차 · ${esc(Utils.formatDate(day.date))}</h2>
        ${mapUrl ? `<img class="print-map" src="${esc(mapUrl)}" alt="${index + 1}일차 지도">` : ''}
        ${day.entries.length
          ? `<div class="card-list">${day.entries.map((e) => Cards.cardHtml(e, true, day.date)).join('')}</div>`
          : '<p class="muted">이 날의 일정이 없어요.</p>'}
        ${dayCost ? `<p class="print-daycost">💰 이 날 비용 <b>${esc(dayCost)}</b></p>` : ''}
      </section>`;
  }

  // 지도 그림을 다 받을 때까지(최대 8초) 기다린 뒤 인쇄 창을 띄운다
  async function print() {
    const imgs = [...$('print-pages').querySelectorAll('img')];
    const waitAll = Promise.all(imgs.map((img) => (img.complete ? null
      : new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }))));
    await Promise.race([waitAll, new Promise((r) => setTimeout(r, 8000))]);
    window.print();
  }

  return { render, print };
})();
