# 심연의 거울 — Mirror of the Abyss

카메라로 한 장면을 응시(스냅샷)한 뒤, **3·5개의 붓이 캔버스 곳곳에 떨어져 한 획씩 그어 가며** 그 자리의 색을 채집해 모네풍 인상주의로 재구성한다. 직선/완곡선/S커브 중 무작위로 경로를 정하고, 시작이 가는 콤마형 · 시작이 굵은 lift-off형 · 양끝이 가는 잎새형 세 가지 brush 형태를 섞어 규칙성을 흐릿하게 만든다.

작품은 두 단계로 만들어진다.

1. **PAINT** — BG 픽셀 위치를 100% 타게팅해 캔버스를 가득 채움. 채집되지 않은 잔류 픽셀은 스냅샷 색으로 한 번에 메워 검은 잔류를 제거.
2. **TEXTURE** — 채워진 캔버스 위에 brush 결을 덧입혀 회화의 질감 강화.

그 뒤 1분의 감상 시간 후 카메라 화면으로 자동 복귀.

## 사용

- 데스크탑·모바일 브라우저(WebRTC + Canvas 2D 지원) 모두 동작
- 권한 허용 시 카메라가 켜지고, 우하단 "업로드"로 사진 파일도 사용 가능
- `SPACE` 또는 화면 탭으로 응시 시작 / 해제

## 로컬 실행

정적 파일만 있으므로 어떤 정적 서버든 가능. 예시:

```
python3 -m http.server 8765
# → http://127.0.0.1:8765
```

## 구조

```
index.html   — 캔버스 + 비디오 + 업로드/힌트 chip
styles.css   — 어둡고 금빛 톤의 immersive 레이아웃, frosted chip
main.js      — 캡처/저장, stippled-stamp brush, phase 상태머신, BG 타게팅 + gap fill
```

핵심 brush 구현은 Mr.Doob harmony 류의 **경로를 따라 잉크 점을 빽빽이 흩뿌리는 stippled-stamp** 방식. 각 dab은 경로(직선/curve) 위에서 `STEP_DIST` 보폭으로 걸으며 `BRISTLE_COUNT` 개 점을 perpendicular 방향으로 흩어 결의 거친 질감을 만든다.

## 라이선스

MIT
