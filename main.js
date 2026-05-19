// 심연의 거울 — Mirror of the Abyss
// 3개의 붓이 캔버스 곳곳의 무작위한 자리에 한 번씩 떨어져,
// 직선/완곡선/S커브 중 무작위로 경로를 정한 뒤
// 그 경로를 따라 작은 잉크 점을 빽빽이 흩뿌리는 stippled-stamp 방식
// (Mr.Doob harmony 류)으로 결의 알갱이 질감을 만들고
// 양끝은 가늘어지게 taper, 색은 점마다 변주해 모네풍 인상주의로 재구성한다.

const BG = { r: 10, g: 8, b: 7 };
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const LINE_COUNT = 5;
const STEPS_PER_FRAME = 8;      // 한 stroke를 따라 한 프레임에 진행시키는 stamp 수 — stroke당 ~4 프레임으로 손이 긋는 모션 가시화
// 세션 흐름 — 페인팅은 saturation 감지 기반으로 완성될 때까지 진행하고, 시간 캡은 안전장치
const PAINT_PHASE_MAX_MS = 120000; // 페인팅 phase 안전 상한 (캔버스가 어두운 색만 가득해 saturation이 안 잡히는 경우 대비)
const APPRECIATION_MS    = 60000;  // 감상 phase 길이 — saturation 도달 시점부터 카운트, 종료 후 카메라/idle 복귀
const SATURATION_THRESHOLD          = 0.92; // 그려진 비율이 이 값 넘으면 "완성" — 검은 배경 잔류 최소화
const SATURATION_CHECK_INTERVAL_MS  = 500;  // 0.5초마다 스캔 — BG 위치 정보 신선하게 유지
const SATURATION_PIXEL_TOLERANCE    = 18;   // BG 대비 어느 채널이 이 값 이상 더 크면 "그려졌다"고 판정

// 빈 곳 메우기 (gap-filling) — PAINT phase 동안 BG 위치를 100% 타게팅
const SCAN_SIZE         = 200;  // 캔버스를 이 해상도로 축소해서 스캔
const TARGET_JITTER_PX  = 10;   // 타게팅 좌표에 ±N px 흔들림 (정확히 같은 점에 몰리지 않게)

// 3-phase 세션:
//   PAINT      — BG 픽셀이 거의 사라질 때까지 채움 (목표 saturation 도달 시 픽셀 fill 마무리)
//   TEXTURE    — 채워진 캔버스 위에 brush 질감을 덧입힘
//   APPRECIATE — 정지 화면으로 감상
const PHASE_PAINT      = 0;
const PHASE_TEXTURE    = 1;
const PHASE_APPRECIATE = 2;
const TEXTURE_DURATION_MS = 20000; // TEXTURE phase 길이

// TEXTURE phase 전용 brush — 채워진 캔버스 위에 덧칠해 결의 거친 질감 강화
const TEXTURE_LEN_MIN              = 10 * DPR;
const TEXTURE_LEN_MAX              = 30 * DPR;
const TEXTURE_W_MIN                = 3.0 * DPR;
const TEXTURE_W_MAX                = 7.0 * DPR;
const TEXTURE_COLOR_JITTER         = 20;
const TEXTURE_BRISTLE_COLOR_JITTER = 36;

// 붓 파라미터 (길이/굵기는 캔버스 px = CSS px * DPR)
const STROKE_LEN_MIN = 14 * DPR;
const STROKE_LEN_MAX = 52 * DPR;
const STROKE_W_MIN   = 5.0 * DPR;
const STROKE_W_MAX   = 11.0 * DPR;

// 점 흩뿌리기
const STEP_DIST       = 2.0;        // 경로를 따라 점을 찍는 보폭 (캔버스 px) — 작을수록 빽빽
const BRISTLE_COUNT   = 8;          // 한 보폭에서 perpendicular 방향으로 흩뿌리는 점 수
const DOT_R_MIN       = 0.55;       // 점 반지름 (px)
const DOT_R_MAX       = 1.55;
const COLOR_JITTER    = 16;         // dab 레벨 ±RGB 흔들림 (broken color, broad 모드 시작값)
const BRISTLE_COLOR_JITTER = 30;    // 점마다 ±RGB 흔들림 (broad 모드 시작값)

// 진행도(progress)에 따라 broad → detail 로 점진 전환. 0이면 큰 brush·강한 jitter, 1이면 작은 brush·약한 jitter
const PROGRESS_DURATION_MS        = 30000;  // 이 시간 동안 broad → detail 선형 전이
const DETAIL_LEN_MIN              = 4 * DPR;
const DETAIL_LEN_MAX              = 16 * DPR;
const DETAIL_W_MIN                = 2.0 * DPR;
const DETAIL_W_MAX                = 5.0 * DPR;
const DETAIL_COLOR_JITTER         = 6;
const DETAIL_BRISTLE_COLOR_JITTER = 12;

// 모양 분포 (누적 확률): 직선 0~0.40, 완곡선 0.40~0.70, S커브 0.70~1.00
const SHAPE_STRAIGHT = 0.40;
const SHAPE_QUAD     = 0.70;
const CURVE_BEND_MIN = 0.18;        // length 대비 굽힘 비율
const CURVE_BEND_MAX = 0.42;

// 업로드 이미지 contain-fit 시 캔버스 짧은 변 대비 여백 비율 — 작은 화면에서도 자동 비례
const IMAGE_PADDING_RATIO = 0.05;

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const video = document.getElementById('v');
const hint = document.getElementById('hint');

// 메인 캔버스를 축소해 페인팅 진행 상황을 빠르게 스캔하는 보조 캔버스
const scan = document.createElement('canvas');
scan.width = SCAN_SIZE;
scan.height = SCAN_SIZE;
const scanCtx = scan.getContext('2d', { willReadFrequently: true });

const off = document.createElement('canvas');
const offCtx = off.getContext('2d', { willReadFrequently: true });

let state = 'init'; // 'init' | 'idle' | 'captured' | 'error'
let W = 0, H = 0;
let snap = null;
let snapW = 0, snapH = 0;
let hintDimTimer = 0;
// 현재 그어지고 있는 stroke 들 (LINE_COUNT 개) — 매 프레임 STEPS_PER_FRAME 만큼 진행시켜 손이 긋는 모션을 만듦
let activeStrokes = [];
let captureStart = 0;        // applyCapture 호출 시각 — paintingProgress 기준
let phase = PHASE_PAINT;     // 현재 phase
let phaseStart = 0;          // 현재 phase 시작 시각
let lastSaturationCheckAt = 0;
// 스캔으로 찾은 미페인팅(BG) 좌표들 — flat 배열 [x0, y0, x1, y1, ...] (캔버스 px 단위)
const unpaintedSpots = [];

function paintBackground() {
  ctx.fillStyle = `rgb(${BG.r},${BG.g},${BG.b})`;
  ctx.fillRect(0, 0, W, H);
}

function resize() {
  const cssW = window.innerWidth;
  const cssH = window.innerHeight;
  canvas.width  = Math.floor(cssW * DPR);
  canvas.height = Math.floor(cssH * DPR);
  canvas.style.width  = cssW + 'px';
  canvas.style.height = cssH + 'px';
  W = canvas.width;
  H = canvas.height;
  paintBackground();
}

window.addEventListener('resize', () => {
  if (state === 'captured') releaseSnapshot();
  resize();
});
resize();

async function initCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError('이 브라우저는 카메라를 지원하지 않습니다');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user' },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    state = 'idle';
  } catch (err) {
    showError('카메라 권한이 필요합니다');
  }
}

function showError(msg) {
  state = 'error';
  hint.textContent = msg;
  hint.classList.add('error');
}

function sampleRGB(x, y) {
  let ix = x | 0;
  let iy = y | 0;
  if (ix < 0) ix = 0; else if (ix >= snapW) ix = snapW - 1;
  if (iy < 0) iy = 0; else if (iy >= snapH) iy = snapH - 1;
  const idx = (iy * snapW + ix) * 4;
  return [snap[idx], snap[idx + 1], snap[idx + 2]];
}

function clamp8(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function lerp(a, b, t) { return a + (b - a) * t; }

// 진행도 0 (캡처 시작) ~ 1 (PROGRESS_DURATION_MS 경과). spawnStroke 시점에 평가.
function paintingProgress() {
  return Math.min(1, (performance.now() - captureStart) / PROGRESS_DURATION_MS);
}

// 오프스크린에 장면이 그려져 있다고 가정하고, 픽셀 채집 + 상태 전이.
function applyCapture() {
  snap = offCtx.getImageData(0, 0, W, H).data;
  snapW = W;
  snapH = H;

  activeStrokes = []; // 이전 stroke 폐기 — 새 캡처면 처음부터
  const now = performance.now();
  captureStart = now;
  phase = PHASE_PAINT;
  phaseStart = now;
  lastSaturationCheckAt = 0;
  paintBackground();
  // 초기 스캔 — 첫 stroke 부터 BG 위치를 타게팅할 수 있게
  scanCanvasCoverage();
  state = 'captured';

  clearTimeout(hintDimTimer);
  hint.classList.remove('dim');
  hintDimTimer = setTimeout(() => hint.classList.add('dim'), 4000);
}

function captureSnapshot() {
  off.width = W;
  off.height = H;
  offCtx.save();
  offCtx.translate(W, 0);
  offCtx.scale(-1, 1);
  offCtx.drawImage(video, 0, 0, W, H);
  offCtx.restore();
  applyCapture();
}

function captureFromImage(img) {
  off.width = W;
  off.height = H;
  // 배경 채움 — contain-fit으로 남는 letterbox 영역도 배경색으로
  offCtx.fillStyle = `rgb(${BG.r},${BG.g},${BG.b})`;
  offCtx.fillRect(0, 0, W, H);

  // 반응형 여백 — 캔버스의 짧은 변 기준 비율로 계산
  const padding = Math.min(W, H) * IMAGE_PADDING_RATIO;
  const availW = W - padding * 2;
  const availH = H - padding * 2;

  // contain 핏 — 비율 유지하며 이미지 전체가 보이도록(자르지 않음)
  const imgAR = img.naturalWidth / img.naturalHeight;
  const availAR = availW / availH;
  let dw, dh, dx, dy;
  if (imgAR > availAR) {
    // 이미지가 더 가로로 김 → 너비를 availW에 맞추고 위·아래 여백
    dw = availW;
    dh = availW / imgAR;
    dx = padding;
    dy = padding + (availH - dh) / 2;
  } else {
    // 이미지가 더 세로로 김 → 높이를 availH에 맞추고 좌·우 여백
    dh = availH;
    dw = availH * imgAR;
    dx = padding + (availW - dw) / 2;
    dy = padding;
  }
  offCtx.drawImage(img, dx, dy, dw, dh);
  applyCapture();
}

function releaseSnapshot() {
  snap = null;
  snapW = 0;
  snapH = 0;
  activeStrokes = [];
  paintBackground();
  state = 'idle';
  clearTimeout(hintDimTimer);
  hint.classList.remove('dim');
}

function drawIdle() {
  if (video.readyState < 2) return;
  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, W, H);
  ctx.restore();
}

// 경로(직선/완곡선/S커브) 함수를 만들어 반환한다.
// 반환값: (t) => [x, y, lnx, lny]  — t ∈ [0,1] 위치 + 단위접선의 수직벡터.
function buildStrokePath(cx, cy, angle, length) {
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  const hl = length * 0.5;
  const x0 = cx - cosA * hl, y0 = cy - sinA * hl;
  const x1 = cx + cosA * hl, y1 = cy + sinA * hl;
  const baseNx = -sinA, baseNy = cosA;

  const shape = Math.random();
  if (shape < SHAPE_STRAIGHT) {
    return (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, baseNx, baseNy];
  }
  if (shape < SHAPE_QUAD) {
    const bend = (CURVE_BEND_MIN + Math.random() * (CURVE_BEND_MAX - CURVE_BEND_MIN))
                 * length * (Math.random() < 0.5 ? 1 : -1);
    const cxq = cx + baseNx * bend, cyq = cy + baseNy * bend;
    return (t) => {
      const u = 1 - t;
      const x = u*u*x0 + 2*u*t*cxq + t*t*x1;
      const y = u*u*y0 + 2*u*t*cyq + t*t*y1;
      const dx = 2*u*(cxq - x0) + 2*t*(x1 - cxq);
      const dy = 2*u*(cyq - y0) + 2*t*(y1 - cyq);
      const m = Math.hypot(dx, dy) || 1;
      return [x, y, -dy / m, dx / m];
    };
  }
  // cubic S커브
  const bend = (CURVE_BEND_MIN + Math.random() * (CURVE_BEND_MAX - CURVE_BEND_MIN))
               * length * (Math.random() < 0.5 ? 1 : -1);
  const c1x = x0 + cosA * length / 3 + baseNx * bend;
  const c1y = y0 + sinA * length / 3 + baseNy * bend;
  const c2x = x0 + cosA * length * 2 / 3 - baseNx * bend;
  const c2y = y0 + sinA * length * 2 / 3 - baseNy * bend;
  return (t) => {
    const u = 1 - t;
    const x = u*u*u*x0 + 3*u*u*t*c1x + 3*u*t*t*c2x + t*t*t*x1;
    const y = u*u*u*y0 + 3*u*u*t*c1y + 3*u*t*t*c2y + t*t*t*y1;
    const dx = 3*u*u*(c1x - x0) + 6*u*t*(c2x - c1x) + 3*t*t*(x1 - c2x);
    const dy = 3*u*u*(c1y - y0) + 6*u*t*(c2y - c1y) + 3*t*t*(y1 - c2y);
    const m = Math.hypot(dx, dy) || 1;
    return [x, y, -dy / m, dx / m];
  };
}

// 새 stroke 하나를 phase 에 맞게 만들어 진행도 0인 상태로 반환.
//   PAINT  : 진행도 기반 broad→detail lerp + BG 위치 100% 타게팅 (없으면 fallback 랜덤)
//   TEXTURE: 고정된 TEXTURE_* 파라미터 + 완전 랜덤 위치
function spawnStroke() {
  const isTexture = phase === PHASE_TEXTURE;

  let lenMin, lenMax, wMin, wMax, colorJ, bristleJ;
  if (isTexture) {
    lenMin = TEXTURE_LEN_MIN;
    lenMax = TEXTURE_LEN_MAX;
    wMin   = TEXTURE_W_MIN;
    wMax   = TEXTURE_W_MAX;
    colorJ = TEXTURE_COLOR_JITTER;
    bristleJ = TEXTURE_BRISTLE_COLOR_JITTER;
  } else {
    const p = paintingProgress();
    lenMin = lerp(STROKE_LEN_MIN, DETAIL_LEN_MIN, p);
    lenMax = lerp(STROKE_LEN_MAX, DETAIL_LEN_MAX, p);
    wMin   = lerp(STROKE_W_MIN,   DETAIL_W_MIN,   p);
    wMax   = lerp(STROKE_W_MAX,   DETAIL_W_MAX,   p);
    colorJ = lerp(COLOR_JITTER,   DETAIL_COLOR_JITTER, p);
    bristleJ = lerp(BRISTLE_COLOR_JITTER, DETAIL_BRISTLE_COLOR_JITTER, p);
  }

  // 위치 결정
  let cx, cy;
  const pairCount = unpaintedSpots.length / 2;
  if (!isTexture && pairCount > 0) {
    // PAINT phase + BG 좌표 있음 → 100% 타게팅 (건너뛰지 않음)
    const k = Math.floor(Math.random() * pairCount) * 2;
    cx = unpaintedSpots[k]     + (Math.random() - 0.5) * TARGET_JITTER_PX;
    cy = unpaintedSpots[k + 1] + (Math.random() - 0.5) * TARGET_JITTER_PX;
    if (cx < 0) cx = 0; else if (cx >= W) cx = W - 1;
    if (cy < 0) cy = 0; else if (cy >= H) cy = H - 1;
  } else {
    // TEXTURE phase 또는 PAINT 첫 스캔 전 → 랜덤
    cx = Math.random() * W;
    cy = Math.random() * H;
  }
  const angle = Math.random() * Math.PI * 2;
  const length = lenMin + Math.random() * (lenMax - lenMin);
  const width  = wMin   + Math.random() * (wMax   - wMin);
  const [sr, sg, sb] = sampleRGB(cx, cy);
  const r = clamp8(sr + (Math.random() - 0.5) * 2 * colorJ);
  const g = clamp8(sg + (Math.random() - 0.5) * 2 * colorJ);
  const b = clamp8(sb + (Math.random() - 0.5) * 2 * colorJ);
  return {
    getPN: buildStrokePath(cx, cy, angle, length),
    r, g, b, width,
    totalSteps: Math.max(2, Math.ceil(length / STEP_DIST)),
    step: 0, // 다음에 찍을 stamp 인덱스
    // 세 가지 형태 무작위 (각 1/3):
    //   forward   — 시작 가늘 → 끝 굵
    //   reverse   — 시작 굵 → 끝 가늘 (시작점에 원형 press 한 번 찍음)
    //   symmetric — 양끝 가늘 → 중앙 굵 (sin(t·π) 형태, 쌀알/잎새 모양)
    form: ['forward', 'reverse', 'symmetric'][Math.floor(Math.random() * 3)],
    // phase 별로 결정된 점별 색 변주 — stroke 생성 시점에 고정
    bristleColorJitter: bristleJ,
  };
}

// reverse 형태의 시작점에 한 번 찍는 원형 "press dot" — 붓을 살짝 누른 첫 접촉 흔적.
// 점들을 disk 분포(sqrt(random))로 균일하게 모아 둥근 흔적을 만든다.
function drawPressDot(s) {
  const [px, py] = s.getPN(0);
  const pressR = s.width * 0.45; // 폭 대비 살짝 큰 원 — 은은한 press
  const PRESS_DOTS = 18;
  const bcj = s.bristleColorJitter;
  for (let i = 0; i < PRESS_DOTS; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * pressR;
    const dotR = 0.7 + Math.random() * 1.2;
    const cr = clamp8(s.r + (Math.random() - 0.5) * 2 * bcj);
    const cg = clamp8(s.g + (Math.random() - 0.5) * 2 * bcj);
    const cb = clamp8(s.b + (Math.random() - 0.5) * 2 * bcj);
    ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
    ctx.beginPath();
    ctx.arc(px + Math.cos(a) * r, py + Math.sin(a) * r, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
}

// 비대칭 폭 envelope — 시작은 가늘게, 끝으로 갈수록 굵어져 끝에서 최대가 되는 형태.
// 시작 t=0: 0.60, 중반 t=0.80: 1.00, 끝 t=1.0: 1.18  (끝이 시작의 약 2배)
function widthFactor(t) {
  let r = 0.60 + 0.40 * Math.min(1, t / 0.80);
  if (t > 0.85) r += 0.18 * (t - 0.85) / 0.15;
  return r;
}

// stroke의 현재 step 위치에 한 stamp(=BRISTLE_COUNT개 점 다발) 를 찍는다.
function stampStrokeAt(s, stepIdx) {
  // reverse 형태의 첫 stamp에서는 시작점에 원형 press dot 한 번 찍음
  if (s.form === 'reverse' && stepIdx === 0) drawPressDot(s);

  const t = stepIdx / s.totalSteps;
  const [px, py, lnx, lny] = s.getPN(t);

  // form별 폭/점 크기 envelope
  let widthMult, dotRScale;
  if (s.form === 'symmetric') {
    // 양끝 가늘 → 중앙 굵 (쌀알/잎새 형태)
    const env = Math.sin(t * Math.PI);
    widthMult = 0.40 + 0.60 * env;
    dotRScale = 1 + 0.15 * env;
  } else {
    // forward면 t 그대로, reverse면 뒤집어 같은 envelope 사용
    const te = s.form === 'forward' ? t : (1 - t);
    widthMult = widthFactor(te);
    // 굵어지는 쪽 끝 부근에서 점 반지름도 살짝 키워 "잉크 고임" 느낌
    dotRScale = 1 + 0.25 * Math.max(0, (te - 0.7) / 0.3);
  }
  const localW = s.width * widthMult;
  const posJ = s.width * 0.15;        // 점 위치 jitter — stroke 폭에 비례 (작아질수록 자동으로 정확해짐)
  const bcj  = s.bristleColorJitter;  // stroke 생성 시점에 고정된 점별 색 변주
  const dotRRange = DOT_R_MAX - DOT_R_MIN;
  for (let j = 0; j < BRISTLE_COUNT; j++) {
    const u = BRISTLE_COUNT === 1 ? 0 : (j / (BRISTLE_COUNT - 1)) - 0.5;
    const ox = lnx * u * localW + (Math.random() - 0.5) * posJ;
    const oy = lny * u * localW + (Math.random() - 0.5) * posJ;
    const dotR = (DOT_R_MIN + Math.random() * dotRRange) * dotRScale;
    const cr = clamp8(s.r + (Math.random() - 0.5) * 2 * bcj);
    const cg = clamp8(s.g + (Math.random() - 0.5) * 2 * bcj);
    const cb = clamp8(s.b + (Math.random() - 0.5) * 2 * bcj);
    ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
    ctx.beginPath();
    ctx.arc(px + ox, py + oy, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
}

// saturation 도달 시 단 한 번 실행 — 캔버스를 픽셀 단위로 훑어
// 아직 BG 색에 가까운 픽셀을 스냅샷의 그 자리 색(±소량 jitter)으로 메워 검은 잔류를 제거한다.
// 이미 그려진 페인티 영역은 건드리지 않는다.
function fillRemainingGaps() {
  if (!snap) return;
  const imgData = ctx.getImageData(0, 0, W, H);
  const data = imgData.data;
  const tol = SATURATION_PIXEL_TOLERANCE;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]     <= BG.r + tol &&
        data[i + 1] <= BG.g + tol &&
        data[i + 2] <= BG.b + tol) {
      // BG 픽셀 → 스냅샷 색 + 미세 jitter (±6) 로 자연스럽게 채움
      data[i]     = clamp8(snap[i]     + (Math.random() - 0.5) * 12);
      data[i + 1] = clamp8(snap[i + 1] + (Math.random() - 0.5) * 12);
      data[i + 2] = clamp8(snap[i + 2] + (Math.random() - 0.5) * 12);
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

// 메인 캔버스를 SCAN_SIZE 로 축소해서 한 번에 스캔.
// 부수효과: unpaintedSpots 를 갱신해 다음 스폰들이 BG 위치를 우선 타게팅하게 한다.
// 비용: drawImage 축소(~1~2ms) + 작은 캔버스 getImageData(~1ms) = 1초당 약 5ms.
function scanCanvasCoverage() {
  scanCtx.drawImage(canvas, 0, 0, SCAN_SIZE, SCAN_SIZE);
  const data = scanCtx.getImageData(0, 0, SCAN_SIZE, SCAN_SIZE).data;
  unpaintedSpots.length = 0;
  const sxScale = W / SCAN_SIZE;
  const syScale = H / SCAN_SIZE;
  let total = 0, painted = 0;
  for (let y = 0; y < SCAN_SIZE; y++) {
    for (let x = 0; x < SCAN_SIZE; x++) {
      total++;
      const idx = (y * SCAN_SIZE + x) * 4;
      if (data[idx]     > BG.r + SATURATION_PIXEL_TOLERANCE ||
          data[idx + 1] > BG.g + SATURATION_PIXEL_TOLERANCE ||
          data[idx + 2] > BG.b + SATURATION_PIXEL_TOLERANCE) {
        painted++;
      } else {
        // 미페인팅 → 메인 캔버스 좌표로 매핑해 보관
        unpaintedSpots.push(x * sxScale, y * syScale);
      }
    }
  }
  return total ? painted / total : 0;
}

// 3-phase 상태머신
//   PHASE_PAINT      — BG 픽셀 100% 타게팅으로 채움. saturation 도달 또는 안전 상한 도달 시 픽셀 fill → TEXTURE 진입.
//   PHASE_TEXTURE    — 채워진 캔버스 위에 brush 질감 덧입힘. TEXTURE_DURATION_MS 경과 → APPRECIATE.
//   PHASE_APPRECIATE — 새 stroke 안 만듦, 활동 stroke만 마무리하고 정지. APPRECIATION_MS 경과 → release.
function drawCaptured() {
  if (!snap) return;
  const now = performance.now();
  const phaseElapsed = now - phaseStart;

  if (phase === PHASE_PAINT) {
    // saturation 체크 (BG 위치 정보도 함께 갱신됨)
    if (now - lastSaturationCheckAt >= SATURATION_CHECK_INTERVAL_MS) {
      lastSaturationCheckAt = now;
      const ratio = scanCanvasCoverage();
      if (ratio >= SATURATION_THRESHOLD) {
        fillRemainingGaps();
        phase = PHASE_TEXTURE;
        phaseStart = now;
      }
    } else if (phaseElapsed >= PAINT_PHASE_MAX_MS) {
      // 안전 상한 — saturation 도달 못한 어두운 사진 등
      fillRemainingGaps();
      phase = PHASE_TEXTURE;
      phaseStart = now;
    }
  } else if (phase === PHASE_TEXTURE) {
    if (phaseElapsed >= TEXTURE_DURATION_MS) {
      phase = PHASE_APPRECIATE;
      phaseStart = now;
    }
  } else if (phase === PHASE_APPRECIATE) {
    if (phaseElapsed >= APPRECIATION_MS) {
      releaseSnapshot();
      return;
    }
  }

  const isSpawning = phase === PHASE_PAINT || phase === PHASE_TEXTURE;

  // 새 stroke 보충 — PAINT/TEXTURE 에서만
  if (isSpawning) {
    while (activeStrokes.length < LINE_COUNT) {
      activeStrokes.push(spawnStroke());
    }
  }

  // 진행 중인 stroke는 phase와 무관하게 끝까지 마무리
  for (let i = 0; i < activeStrokes.length; i++) {
    const s = activeStrokes[i];
    if (!s) continue;
    for (let k = 0; k < STEPS_PER_FRAME && s.step <= s.totalSteps; k++) {
      stampStrokeAt(s, s.step);
      s.step++;
    }
    if (s.step > s.totalSteps) {
      activeStrokes[i] = isSpawning ? spawnStroke() : null;
    }
  }
  if (!isSpawning) {
    activeStrokes = activeStrokes.filter(s => s !== null);
  }
}

function loop() {
  if (state === 'idle') drawIdle();
  else if (state === 'captured') drawCaptured();
  requestAnimationFrame(loop);
}

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (state === 'idle' && video.readyState >= 2) captureSnapshot();
  else if (state === 'captured') releaseSnapshot();
});

window.addEventListener('pointerdown', (e) => {
  // 업로드 버튼/인풋 위에서 발생한 클릭은 응시 토글에서 제외
  if (e.target && e.target.closest && (e.target.closest('#upload') || e.target.id === 'u')) return;
  if (state === 'idle' && video.readyState >= 2) captureSnapshot();
  else if (state === 'captured') releaseSnapshot();
});

// 업로드: 파일 선택 → 이미지 디코드 → 캔버스에 cover-fit 후 즉시 캡처
const fileInput = document.getElementById('u');
fileInput.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    captureFromImage(img);
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
  e.target.value = ''; // 동일 파일 재선택 허용
});

initCamera();
requestAnimationFrame(loop);
