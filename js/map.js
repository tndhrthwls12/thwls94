// 구글 지도 담당 파일
// 지금은 API 키가 없어서 "지도 준비 중" 안내만 보여 준다.
//
// ⚠ 구글 지도 API 키를 이 파일(코드)에 적지 마세요. 코드는 GitHub에 공개돼요.
//   (사용자 결정) 키는 1-3단계에 만들 앱 '설정' 화면에서 기기마다 입력해 그 기기 브라우저에만 저장하고,
//   2단계에서는 초대받아 구글 로그인한 멤버에게만 Firebase에서 건넨다.

const TravelMap = (() => {
  let apiKey = ''; // 1-3단계: 설정 화면에서 저장한 키를 여기로 불러온다

  // 지도 구역(container)에 지도를 그린다. trip = 지금 보고 있는 여행
  function show(container, trip) {
    if (!apiKey) {
      showPlaceholder(container, '지도 준비 중', '구글 지도 연결은 1-3단계에서 해요');
      return;
    }
    if (!navigator.onLine) {
      showPlaceholder(container, '오프라인 상태에서는 지도를 볼 수 없어요', '');
      return;
    }
    // TODO(1-3단계): 구글 지도 불러오기 → 그날 장소·숙소 핀 + 점선 그리기
    showPlaceholder(container, '지도 준비 중', 'API 키는 들어 있어요. 지도 그리기는 1-3단계에서 만들어요');
  }

  // 지도 대신 안내 문구를 보여 준다
  function showPlaceholder(container, title, sub) {
    container.innerHTML = `
      <div class="map-placeholder">
        <div class="icon">🗺️</div>
        <div>${Utils.escapeHtml(title)}</div>
        ${sub ? `<small>${Utils.escapeHtml(sub)}</small>` : ''}
      </div>`;
  }

  return { show };
})();
