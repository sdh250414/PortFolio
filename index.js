const followers = document.querySelectorAll('.follower');
const container = document.getElementById('dragContainer');
const pipControlBox = document.getElementById('pipControlBox');
const pipControlImg = document.getElementById('pipControlImg');
const expandCanvas = document.getElementById('expandCanvas');
const expandCtx = expandCanvas.getContext('2d');
const contactEmail = document.getElementById('contactEmail');

const introCurtain = document.getElementById('introCurtain');
const introDimOverlay = document.getElementById('introDimOverlay');
const introLampActor = document.getElementById('introLampActor');
const introCord = document.getElementById('introCord');
const introLampImg = document.getElementById('introLampImg');

const fullscreenGameOverlay = document.getElementById('fullscreenGameOverlay');
const fullscreenCloseBtn = document.getElementById('fullscreenCloseBtn');
const gameTransitionFlash = document.getElementById('gameTransitionFlash');

const REF_WIDTH = 1920;
const REF_HEIGHT = 1080;
const REF_BOX_SIZE = 255;
const REF_CONTROL_SIZE = 80;

const PREVIEW_LOGICAL_WIDTH = 640;
const PREVIEW_LOGICAL_HEIGHT = 360;
const PREVIEW_TARGET_FPS = 24;
const PREVIEW_DPR = 0.6;

let BOX_SIZE = REF_BOX_SIZE;
let CONTROL_SIZE = REF_CONTROL_SIZE;
let UI_SCALE = 1;

function computeResponsiveSizes() {
	const w = container.clientWidth || window.innerWidth;
	const h = container.clientHeight || window.innerHeight;

	const scaleX = w / REF_WIDTH;
	const scaleY = h / REF_HEIGHT;
	UI_SCALE = Math.min(scaleX, scaleY);

	BOX_SIZE = Math.max(96, Math.round(REF_BOX_SIZE * UI_SCALE));
	CONTROL_SIZE = Math.max(40, Math.round(REF_CONTROL_SIZE * UI_SCALE));

	document.documentElement.style.setProperty('--box-size', `${BOX_SIZE}px`);
	document.documentElement.style.setProperty('--control-size', `${CONTROL_SIZE}px`);
}

function sendGameMode(frame, mode, fps = PREVIEW_TARGET_FPS, dpr = PREVIEW_DPR) {
	if (!frame || !frame.contentWindow) return;
	try {
		frame.contentWindow.postMessage({ type: 'SET_GAME_MODE', mode, fps, dpr }, '*');
	} catch (e) {}
}

function updateEmbeddedGamePreviews() {
	const innerBoxSize = Math.max(40, BOX_SIZE - 6);
	const previewScale = Math.max(
		innerBoxSize / PREVIEW_LOGICAL_WIDTH,
		innerBoxSize / PREVIEW_LOGICAL_HEIGHT
	);

	document.querySelectorAll('.game-box').forEach(box => {
		if (box.classList.contains('is-fullscreen')) return;
		const frame = box.querySelector('.game-frame');
		if (!frame) return;
		frame.style.width = `${PREVIEW_LOGICAL_WIDTH}px`;
		frame.style.height = `${PREVIEW_LOGICAL_HEIGHT}px`;
		frame.style.transform = `translate(-50%, -50%) scale(${previewScale.toFixed(5)})`;
	});
}

window.addEventListener('message', (e) => {
	if (!e.data || e.data.type !== 'PREVIEW_OPTIMIZER_READY') return;

	document.querySelectorAll('.game-box').forEach(box => {
		const frame = box.querySelector('.game-frame');
		if (!frame || e.source !== frame.contentWindow) return;

		if (isFullscreenGameOpen && activeGameSourceBody && activeGameSourceBody.element === box) {
			sendGameMode(frame, 'active', 60, Math.min(window.devicePixelRatio || 1, 2));
		} else if (isFullscreenGameOpen) {
			sendGameMode(frame, 'paused', PREVIEW_TARGET_FPS, PREVIEW_DPR);
		} else {
			sendGameMode(frame, 'preview', PREVIEW_TARGET_FPS, PREVIEW_DPR);
		}
	});
});

document.querySelectorAll('.game-box .game-frame').forEach(frame => {
	frame.addEventListener('load', () => {
		const box = frame.closest('.game-box');
		if (isFullscreenGameOpen && activeGameSourceBody && activeGameSourceBody.element === box) {
			sendGameMode(frame, 'active', 60, Math.min(window.devicePixelRatio || 1, 2));
		} else if (isFullscreenGameOpen) {
			sendGameMode(frame, 'paused', PREVIEW_TARGET_FPS, PREVIEW_DPR);
		} else {
			sendGameMode(frame, 'preview', PREVIEW_TARGET_FPS, PREVIEW_DPR);
		}
	});
});

const HOLD_THRESHOLD_MS = 200;
const CLICK_MOVE_TOLERANCE = 6;

const DRAG_FOLLOW_LERP = 0.48;
const PIP_DRAG_FOLLOW_LERP = 0.24;
const PIP_INERTIA_DAMPING = 0.91;
const PIP_WALL_BOUNCE = 0.35;
const MAX_PUSH_IMPULSE = 28;
const MAX_DRAG_PUSH_IMPULSE = 19.0;
const MAX_BODY_SPEED = 44;
const MAX_ANGULAR_SPEED = 0.28;

let activeElement = null;
let isDragging = false;
let isHoldReady = false;
let hasMovedBeyondClick = false;
let holdTimer = null;
let pressStartX = 0;
let pressStartY = 0;
let dragOffsetX = 0;
let dragOffsetY = 0;
let lastMouseX = 0;
let lastMouseY = 0;
let dragVelX = 0;
let dragVelY = 0;
let highestZIndex = 20;

let targetDragCx = 0;
let targetDragCy = 0;

let isPipGlobalActive = false;
let isIntroPlaying = true;
let isFullscreenGameOpen = false;
let isGameTransitioning = false;
let activeGameSourceBody = null;
let gameExpandAnimId = null;

let animationId = null;
let isLoopRunning = false;
const bodies = [];

let waveState = {
	active: false,
	color: '#ffffff',
	cx: 0,
	cy: 0,
	radius: 0
};

function resizeExpandCanvas() {
	expandCanvas.width = container.clientWidth;
	expandCanvas.height = container.clientHeight;
}

function handleViewportResize() {
	const prevBoxSize = BOX_SIZE;
	const prevControlSize = CONTROL_SIZE;

	computeResponsiveSizes();
	updateEmbeddedGamePreviews();
	resizeExpandCanvas();

	if (bodies.length === 0) return;

	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;

	bodies.forEach(body => {
		const prevSize = body.isControlBox ? prevControlSize : prevBoxSize;
		const newSize = body.isControlBox ? CONTROL_SIZE : BOX_SIZE;
		const ratio = prevSize > 0 ? (newSize / prevSize) : 1;

		body.size = newSize;
		const mass = (newSize / 90) * (newSize / 90);
		body.mass = mass;
		body.invMass = 1 / mass;
		body.inertia = (mass * newSize * newSize) / 6;
		body.invInertia = 1 / body.inertia;

		body.cx *= ratio;
		body.cy *= ratio;
		body.pipFloatTargetCy *= ratio;

		const half = newSize / 2;
		body.cx = clamp(body.cx, half, containerWidth - half);
		body.cy = clamp(body.cy, half, containerHeight - half);

		wakeBody(body);
		if (!body.element.classList.contains('is-fullscreen')) {
			syncBodyDOM(body);
		}
	});

	if (introLampImg && introCord && introLampActor.parentNode) {
		attachCordToArtworkTop(introLampImg, introCord);
	}

	startPhysicsLoop();
}

window.addEventListener('resize', handleViewportResize);
computeResponsiveSizes();
updateEmbeddedGamePreviews();
resizeExpandCanvas();

function attachCordToArtworkTop(imgEl, cordEl) {
	function applyCordPosition(anchorX, anchorY) {
		const cordLengthPx = Math.round(window.innerHeight * 0.65);

		cordEl.style.position = 'absolute';
		cordEl.style.left = `${anchorX.toFixed(1)}px`;
		cordEl.style.top = `${(anchorY + 3 - cordLengthPx).toFixed(1)}px`;
		cordEl.style.bottom = 'auto';
		cordEl.style.height = `${cordLengthPx}px`;
		cordEl.style.zIndex = '1';
		imgEl.style.position = 'relative';
		imgEl.style.zIndex = '2';
	}

	function measureAndAttach() {
		const w = imgEl.naturalWidth;
		const h = imgEl.naturalHeight;
		if (!w || !h) {
			applyCordPosition(CONTROL_SIZE / 2, Math.round(12 * UI_SCALE));
			return;
		}

		try {
			const offCanvas = document.createElement('canvas');
			offCanvas.width = w;
			offCanvas.height = h;
			const ctx = offCanvas.getContext('2d');
			ctx.drawImage(imgEl, 0, 0);

			const data = ctx.getImageData(0, 0, w, h).data;

			const corners = [
				0,
				(w - 1) * 4,
				((h - 1) * w) * 4,
				((h - 1) * w + (w - 1)) * 4
			];
			let bgR = 0, bgG = 0, bgB = 0, bgA = 0;
			for (const cIdx of corners) {
				bgR += data[cIdx];
				bgG += data[cIdx + 1];
				bgB += data[cIdx + 2];
				bgA += data[cIdx + 3];
			}
			bgR /= 4; bgG /= 4; bgB /= 4; bgA /= 4;

			const isArtworkPixel = (idx) => {
				const r = data[idx];
				const g = data[idx + 1];
				const b = data[idx + 2];
				const a = data[idx + 3];

				if (a < 30) return false;
				if (bgA < 30) return true;

				const colorDiff = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
				return colorDiff > 35;
			};

			let topY = -1;
			let minX = w;
			let maxX = -1;

			for (let y = 0; y < h; y++) {
				for (let x = 0; x < w; x++) {
					const idx = (y * w + x) * 4;
					if (isArtworkPixel(idx)) {
						if (topY === -1) topY = y;
						if (y <= topY + 2) {
							if (x < minX) minX = x;
							if (x > maxX) maxX = x;
						}
					}
				}
				if (topY !== -1 && y > topY + 2) break;
			}

			if (topY !== -1 && maxX >= minX) {
				const centerArtworkX = (minX + maxX) / 2;

				const scale = Math.min(CONTROL_SIZE / w, CONTROL_SIZE / h);
				const renderedW = w * scale;
				const renderedH = h * scale;
				const offsetX = (CONTROL_SIZE - renderedW) / 2;
				const offsetY = (CONTROL_SIZE - renderedH) / 2;

				const anchorX = offsetX + centerArtworkX * scale;
				const anchorY = offsetY + topY * scale;

				applyCordPosition(anchorX, anchorY);
				return;
			}
		} catch (err) {
		}

		applyCordPosition(CONTROL_SIZE / 2, Math.round(14 * UI_SCALE));
	}

	if (imgEl.complete && imgEl.naturalWidth > 0) {
		measureAndAttach();
	} else {
		imgEl.addEventListener('load', measureAndAttach, { once: true });
	}
}

function isPointInsideSingleCircle(px, py, state) {
	return Math.hypot(px - state.cx, py - state.cy) <= state.radius;
}

function drawSingleCircleWave(state) {
	const { width, height } = expandCanvas;
	expandCtx.clearRect(0, 0, width, height);

	if (state.radius <= 0) return;

	expandCtx.save();
	expandCtx.fillStyle = state.color;
	expandCtx.beginPath();
	expandCtx.arc(state.cx, state.cy, state.radius, 0, Math.PI * 2);
	expandCtx.closePath();
	expandCtx.fill();
	expandCtx.restore();
}

function openGameInSphereExpand(body) {
	if (isFullscreenGameOpen || isGameTransitioning || isIntroPlaying) return;
	const activeBox = body.element;
	const activeFrame = activeBox.querySelector('.game-frame');
	if (!activeFrame) return;

	if (gameExpandAnimId) {
		cancelAnimationFrame(gameExpandAnimId);
		gameExpandAnimId = null;
	}

	isFullscreenGameOpen = true;
	isGameTransitioning = true;
	activeGameSourceBody = body;

	// 나머지 4개 프리뷰는 현재 상태 그대로 일시정지
	document.querySelectorAll('.game-box .game-frame').forEach(frame => {
		if (frame !== activeFrame) {
			sendGameMode(frame, 'paused', PREVIEW_TARGET_FPS, PREVIEW_DPR);
		}
	});

	const screenW = container.clientWidth || window.innerWidth;
	const screenH = container.clientHeight || window.innerHeight;
	const originX = body.cx;
	const originY = body.cy;

	const maxDist = Math.max(
		Math.hypot(originX, originY),
		Math.hypot(screenW - originX, originY),
		Math.hypot(originX, screenH - originY),
		Math.hypot(screenW - originX, screenH - originY)
	) + 30;

	let currentRadius = Math.max(12, body.size * 0.35);
	const expandSpeed = Math.max(26, 54 * UI_SCALE);
	const initialClip = `circle(${currentRadius.toFixed(1)}px at ${originX.toFixed(1)}px ${originY.toFixed(1)}px)`;

	gameTransitionFlash.classList.add('visible');
	fullscreenGameOverlay.classList.add('active');
	fullscreenGameOverlay.style.clipPath = initialClip;

	// 기존 프리뷰 박스 자체를 리로드 없이 전체화면으로 확장
	activeBox.classList.add('is-fullscreen');
	activeBox.style.clipPath = initialClip;

	// 기존 게임 인스턴스에 원본 해상도·60FPS 모드 적용
	sendGameMode(activeFrame, 'active', 60, Math.min(window.devicePixelRatio || 1, 2));
	const gameSrc = activeBox.getAttribute('data-game-src') || '';
	if (gameSrc.includes('stacking.html') && activeFrame.contentWindow) {
		try { activeFrame.contentWindow.postMessage('UNLOCK_STACKING', '*'); } catch (e) {}
	}

	function expandStep() {
		currentRadius += expandSpeed;

		if (currentRadius >= maxDist) {
			activeBox.style.clipPath = 'none';
			fullscreenGameOverlay.style.clipPath = 'none';
			gameExpandAnimId = null;

			setTimeout(() => {
				gameTransitionFlash.classList.remove('visible');
				if (activeFrame.contentWindow) {
					try { activeFrame.contentWindow.focus(); } catch (e) {}
				}
				isGameTransitioning = false;
			}, 120);
		} else {
			const clip = `circle(${currentRadius.toFixed(1)}px at ${originX.toFixed(1)}px ${originY.toFixed(1)}px)`;
			activeBox.style.clipPath = clip;
			fullscreenGameOverlay.style.clipPath = clip;
			gameExpandAnimId = requestAnimationFrame(expandStep);
		}
	}

	gameExpandAnimId = requestAnimationFrame(expandStep);
}

function closeFullscreenGame() {
	if (!isFullscreenGameOpen || isGameTransitioning || !activeGameSourceBody) return;
	isGameTransitioning = true;

	if (gameExpandAnimId) {
		cancelAnimationFrame(gameExpandAnimId);
		gameExpandAnimId = null;
	}

	const closingBody = activeGameSourceBody;
	const activeBox = closingBody.element;
	const activeFrame = activeBox.querySelector('.game-frame');

	gameTransitionFlash.classList.add('visible');

	const screenW = container.clientWidth || window.innerWidth;
	const screenH = container.clientHeight || window.innerHeight;
	const originX = closingBody.cx;
	const originY = closingBody.cy;

	let currentRadius = Math.max(
		Math.hypot(originX, originY),
		Math.hypot(screenW - originX, originY),
		Math.hypot(originX, screenH - originY),
		Math.hypot(screenW - originX, screenH - originY)
	) + 30;

	const shrinkSpeed = Math.max(32, 66 * UI_SCALE);

	setTimeout(() => {
		const startClip = `circle(${currentRadius.toFixed(1)}px at ${originX.toFixed(1)}px ${originY.toFixed(1)}px)`;
		activeBox.style.clipPath = startClip;
		fullscreenGameOverlay.style.clipPath = startClip;

		function shrinkStep() {
			currentRadius -= shrinkSpeed;

			if (currentRadius <= 0) {
				activeBox.classList.remove('is-fullscreen');
				activeBox.style.clipPath = '';
				syncBodyDOM(closingBody);

				fullscreenGameOverlay.style.clipPath = `circle(0px at ${originX.toFixed(1)}px ${originY.toFixed(1)}px)`;
				fullscreenGameOverlay.classList.remove('active');
				gameTransitionFlash.classList.remove('visible');

				updateEmbeddedGamePreviews();

				const gameSrc = activeBox.getAttribute('data-game-src') || '';
				if (gameSrc.includes('stacking.html') && activeFrame && activeFrame.contentWindow) {
					try { activeFrame.contentWindow.postMessage('LOCK_STACKING', '*'); } catch (e) {}
				}

				// 진행 상태를 유지한 채 모든 게임을 프리뷰 모드로 복귀
				document.querySelectorAll('.game-box .game-frame').forEach(frame => {
					sendGameMode(frame, 'preview', PREVIEW_TARGET_FPS, PREVIEW_DPR);
				});

				isFullscreenGameOpen = false;
				isGameTransitioning = false;
				activeGameSourceBody = null;
				gameExpandAnimId = null;

				window.focus();
				startPhysicsLoop();
			} else {
				const clip = `circle(${currentRadius.toFixed(1)}px at ${originX.toFixed(1)}px ${originY.toFixed(1)}px)`;
				activeBox.style.clipPath = clip;
				fullscreenGameOverlay.style.clipPath = clip;
				gameExpandAnimId = requestAnimationFrame(shrinkStep);
			}
		}

		gameExpandAnimId = requestAnimationFrame(shrinkStep);
	}, 200);
}

fullscreenCloseBtn.addEventListener('click', closeFullscreenGame);
window.addEventListener('keydown', (e) => {
	if (e.key === 'Escape' && isFullscreenGameOpen) {
		closeFullscreenGame();
	}
});

const Vec = {
	add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }),
	sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
	scale: (v, s) => ({ x: v.x * s, y: v.y * s }),
	dot: (a, b) => a.x * b.x + a.y * b.y,
	cross: (a, b) => a.x * b.y - a.y * b.x,
	crossSV: (s, v) => ({ x: -s * v.y, y: s * v.x }),
	lenSq: (v) => v.x * v.x + v.y * v.y,
	len: (v) => Math.hypot(v.x, v.y),
	norm: (v) => {
		const l = Math.hypot(v.x, v.y);
		return l > 1e-6 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
	}
};

function clamp(val, min, max) {
	return Math.max(min, Math.min(max, val));
}

function normalizeAngle(rad) {
	const twoPi = Math.PI * 2;
	let a = rad % twoPi;
	if (a > Math.PI) a -= twoPi;
	if (a < -Math.PI) a += twoPi;
	return a;
}

function wakeBody(body) {
	if (!body) return;
	body.isSleeping = false;
	body.sleepTimer = 0;
}

function getBodyGeometry(body) {
	const half = body.size / 2;
	const cos = Math.cos(body.angle);
	const sin = Math.sin(body.angle);

	const axisX = { x: cos, y: sin };
	const axisY = { x: -sin, y: cos };

	const localCorners = [
		{ x: -half, y: -half },
		{ x: half, y: -half },
		{ x: half, y: half },
		{ x: -half, y: half }
	];

	const vertices = localCorners.map(c => ({
		x: body.cx + c.x * cos - c.y * sin,
		y: body.cy + c.x * sin + c.y * cos
	}));

	return { vertices, axes: [axisX, axisY] };
}

function collideOBB(bodyA, bodyB) {
	const geomA = getBodyGeometry(bodyA);
	const geomB = getBodyGeometry(bodyB);
	const axes = [...geomA.axes, ...geomB.axes];

	let minOverlap = Infinity;
	let smallestAxis = null;

	for (const axis of axes) {
		let minA = Infinity, maxA = -Infinity;
		for (const v of geomA.vertices) {
			const proj = Vec.dot(v, axis);
			if (proj < minA) minA = proj;
			if (proj > maxA) maxA = proj;
		}

		let minB = Infinity, maxB = -Infinity;
		for (const v of geomB.vertices) {
			const proj = Vec.dot(v, axis);
			if (proj < minB) minB = proj;
			if (proj > maxB) maxB = proj;
		}

		const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
		if (overlap <= 0) return null;

		if (overlap < minOverlap) {
			minOverlap = overlap;
			smallestAxis = axis;
		}
	}

	const dir = { x: bodyB.cx - bodyA.cx, y: bodyB.cy - bodyA.cy };
	const normal = Vec.dot(dir, smallestAxis) < 0
		? { x: -smallestAxis.x, y: -smallestAxis.y }
		: smallestAxis;

	const contactPoints = [];
	const supportA = getSupportVertices(geomA.vertices, normal);
	const supportB = getSupportVertices(geomB.vertices, { x: -normal.x, y: -normal.y });

	for (const v of supportA) {
		if (pointInOBB(v, bodyB, 2.0)) contactPoints.push(v);
	}
	for (const v of supportB) {
		if (pointInOBB(v, bodyA, 2.0)) contactPoints.push(v);
	}

	if (contactPoints.length === 0) {
		contactPoints.push({
			x: (supportA[0].x + supportB[0].x) * 0.5,
			y: (supportA[0].y + supportB[0].y) * 0.5
		});
	}

	return {
		bodyA,
		bodyB,
		normal,
		penetration: minOverlap,
		contacts: contactPoints
	};
}

function getSupportVertices(vertices, dir) {
	let maxProj = -Infinity;
	for (const v of vertices) {
		const p = Vec.dot(v, dir);
		if (p > maxProj) maxProj = p;
	}
	return vertices.filter(v => Vec.dot(v, dir) >= maxProj - 1.5);
}

function pointInOBB(pt, body, tolerance = 0) {
	const half = body.size / 2 + tolerance;
	const cos = Math.cos(-body.angle);
	const sin = Math.sin(-body.angle);
	const dx = pt.x - body.cx;
	const dy = pt.y - body.cy;
	const lx = dx * cos - dy * sin;
	const ly = dx * sin + dy * cos;
	return Math.abs(lx) <= half && Math.abs(ly) <= half;
}

function initPhysics() {
	computeResponsiveSizes();
	updateEmbeddedGamePreviews();

	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;
	const edgeMargin = Math.round(20 * UI_SCALE);
	const rowGap = Math.round(25 * UI_SCALE);

	const controlStartX = containerWidth - CONTROL_SIZE - edgeMargin;
	const controlStartY = edgeMargin;

	const topY = containerHeight * 0.04;
	const bottomY = Math.max(topY + BOX_SIZE + rowGap, containerHeight * 0.36);

	const topX1 = Math.max(edgeMargin, (containerWidth * 0.18) - (BOX_SIZE / 2));
	const topX2 = (containerWidth * 0.45) - (BOX_SIZE / 2);
	const topX3 = Math.min(containerWidth - BOX_SIZE - edgeMargin, (containerWidth * 0.72) - (BOX_SIZE / 2));

	const bottomX1 = (containerWidth * 0.31) - (BOX_SIZE / 2);
	const bottomX2 = (containerWidth * 0.59) - (BOX_SIZE / 2);

	const imagePositions = [
		{ left: topX1, top: topY },
		{ left: topX2, top: topY },
		{ left: topX3, top: topY },
		{ left: bottomX1, top: bottomY },
		{ left: bottomX2, top: bottomY }
	];

	let imgIdx = 0;

	followers.forEach((el, index) => {
		const isControl = (el.id === 'pipControlBox');
		const size = isControl ? CONTROL_SIZE : BOX_SIZE;
		const pos = isControl
			? { left: controlStartX, top: controlStartY }
			: imagePositions[imgIdx++];

		const mass = (size / 90) * (size / 90);
		const inertia = (mass * size * size) / 6;

		const body = {
			id: index,
			element: el,
			isControlBox: isControl,
			size: size,
			cx: pos.left + size / 2,
			cy: pos.top + size / 2,
			vx: 0,
			vy: 0,
			angle: 0,
			angularVel: 0,
			mass: mass,
			invMass: 1 / mass,
			inertia: inertia,
			invInertia: 1 / inertia,
			restitution: 0.12,
			friction: 0.65,
			isPip: false,
			isAligning: false,
			isSettling: false,
			isSleeping: false,
			sleepTimer: 0,
			settleTargetCx: 0,
			settleTargetCy: 0,
			pipFloatTargetCy: pos.top + size / 2
		};

		syncBodyDOM(body);
		bodies.push(body);
	});

	pipControlBox.classList.add('awaiting-dock');
	startPhysicsLoop();
}

function syncBodyDOM(body) {
	const left = body.cx - body.size / 2;
	const top = body.cy - body.size / 2;
	body.element.style.left = `${left.toFixed(2)}px`;
	body.element.style.top = `${top.toFixed(2)}px`;
	body.element.style.transform = `rotate(${body.angle.toFixed(4)}rad)`;
}

function computeSafeTargets(objectsToCheck) {
	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;

	const sorted = [...objectsToCheck].sort((a, b) => (a.cy - b.cy) || (a.cx - b.cx));
	const placed = [];

	bodies.forEach(b => {
		if (!b.isPip && !objectsToCheck.includes(b)) {
			placed.push({ cx: b.cx, cy: b.cy, size: b.size });
		}
	});

	sorted.forEach(body => {
		const half = body.size / 2;
		let tcx = clamp(body.cx, half, containerWidth - half);
		let tcy = clamp(body.cy, half, containerHeight - half);

		const isOverlapping = (cx, cy) => {
			return placed.some(p => {
				const minDist = (body.size + p.size) / 2 - 2;
				return Math.abs(cx - p.cx) < minDist && Math.abs(cy - p.cy) < minDist;
			});
		};

		if (isOverlapping(tcx, tcy)) {
			let found = false;
			const step = Math.max(12, Math.round(22 * UI_SCALE));
			for (let radius = step; radius <= Math.max(containerWidth, containerHeight); radius += step) {
				for (let dx = -radius; dx <= radius; dx += step) {
					for (let dy = -radius; dy <= radius; dy += step) {
						if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
						const candX = clamp(tcx + dx, half, containerWidth - half);
						const candY = clamp(tcy + dy, half, containerHeight - half);
						if (!isOverlapping(candX, candY)) {
							tcx = candX;
							tcy = candY;
							found = true;
							break;
						}
					}
					if (found) break;
				}
				if (found) break;
			}
		}

		placed.push({ cx: tcx, cy: tcy, size: body.size });

		if (Math.abs(tcx - body.cx) > 1 || Math.abs(tcy - body.cy) > 1) {
			body.isSettling = true;
			body.settleTargetCx = tcx;
			body.settleTargetCy = tcy;
			body.vx = 0;
			body.vy = 0;
			body.angularVel = 0;
		} else {
			body.cx = tcx;
			body.cy = tcy;
			body.isSettling = false;
			body.vx = 0;
			body.vy = 0;
		}
	});
}

function updateObjectZones() {
	let needPhysicsLoop = false;
	const newlySwitchedToGravity = [];

	if (contactEmail) {
		const emailCx = 120;
		const emailCy = (container.clientHeight || window.innerHeight) - 30;
		let isEmailInWhite = isPipGlobalActive;
		if (waveState.active) {
			const insideEmail = isPointInsideSingleCircle(emailCx, emailCy, waveState);
			isEmailInWhite = (waveState.color === '#ffffff') ? insideEmail : !insideEmail;
		}
		contactEmail.classList.toggle('on-light-bg', isEmailInWhite);
	}

	bodies.forEach(body => {
		let isInWhiteZone = false;

		if (waveState.active) {
			const insideCircle = isPointInsideSingleCircle(body.cx, body.cy, waveState);
			if (waveState.color === '#ffffff') {
				isInWhiteZone = insideCircle;
			} else {
				isInWhiteZone = !insideCircle;
			}
		} else {
			isInWhiteZone = isPipGlobalActive;
		}

		if (isInWhiteZone && !body.isPip) {
			body.isPip = true;
			body.isSettling = false;
			body.isSleeping = false;
			body.sleepTimer = 0;
			body.vx = 0;
			body.vy = 0;
			body.angularVel = 0;
			body.element.classList.add('stroke-bg');

			body.angle = normalizeAngle(body.angle);
			if (Math.abs(body.angle) > 0.001) {
				body.isAligning = true;
				needPhysicsLoop = true;
			} else {
				body.angle = 0;
				body.isAligning = false;
			}
		} else if (!isInWhiteZone && body.isPip) {
			body.isPip = false;
			body.isAligning = false;
			wakeBody(body);
			body.element.classList.remove('stroke-bg');
			newlySwitchedToGravity.push(body);
			needPhysicsLoop = true;
		}
	});

	if (newlySwitchedToGravity.length > 0) {
		computeSafeTargets(newlySwitchedToGravity);
	}

	if (needPhysicsLoop) {
		startPhysicsLoop();
	}
}

function animateSingleCircleExpand(targetColor, onComplete, originOverride = null, backgroundOnly = false) {
	if (animationId) {
		cancelAnimationFrame(animationId);
	}

	resizeExpandCanvas();
	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;
	const ctrlBody = bodies.find(b => b.isControlBox);
	const edgeMargin = Math.round(20 * UI_SCALE);

	const centerX = originOverride
		? (originOverride.left + originOverride.size / 2)
		: (ctrlBody ? ctrlBody.cx : (containerWidth - CONTROL_SIZE / 2 - edgeMargin));
	const centerY = originOverride
		? (originOverride.top + originOverride.size / 2)
		: (ctrlBody ? ctrlBody.cy : (edgeMargin + CONTROL_SIZE / 2));

	const maxDist = Math.max(
		Math.hypot(centerX, centerY),
		Math.hypot(containerWidth - centerX, centerY),
		Math.hypot(centerX, containerHeight - centerY),
		Math.hypot(containerWidth - centerX, containerHeight - centerY)
	) + 20;

	let currentRadius = 8;
	const expandSpeed = Math.max(24, 52 * UI_SCALE);

	expandCanvas.style.opacity = '1';

	function step() {
		currentRadius += expandSpeed;

		waveState = {
			active: true,
			color: targetColor,
			cx: centerX,
			cy: centerY,
			radius: currentRadius
		};

		drawSingleCircleWave(waveState);
		if (!backgroundOnly) {
			updateObjectZones();
		}

		if (currentRadius >= maxDist) {
			waveState.active = false;
			if (!backgroundOnly) {
				expandCtx.clearRect(0, 0, containerWidth, containerHeight);
				expandCanvas.style.opacity = '0';
			}
			if (onComplete) onComplete();
			if (!backgroundOnly) {
				updateObjectZones();
			}
		} else {
			animationId = requestAnimationFrame(step);
		}
	}

	animationId = requestAnimationFrame(step);
}

function togglePipMode(originOverride = null) {
	isPipGlobalActive = !isPipGlobalActive;

	const offSrc = pipControlImg.getAttribute('data-off-src');
	const onSrc = pipControlImg.getAttribute('data-on-src');

	if (isPipGlobalActive) {
		if (onSrc) pipControlImg.src = onSrc;
		if (introLampImg) introLampImg.src = onSrc;

		container.classList.remove('pip-active-bg');
		animateSingleCircleExpand('#ffffff', () => {
			container.classList.add('pip-active-bg');
		}, originOverride, false);
	} else {
		if (offSrc) pipControlImg.src = offSrc;
		if (introLampImg) introLampImg.src = offSrc;

		container.classList.add('pip-active-bg');
		animateSingleCircleExpand('#000000', () => {
			container.classList.remove('pip-active-bg');
		}, originOverride, false);
	}
}

function runIntroSequence() {
	const offSrc = pipControlImg.getAttribute('data-off-src') || 'image/light-off.png';
	const onSrc = pipControlImg.getAttribute('data-on-src') || 'image/light-on.png';

	introLampImg.src = offSrc;
	attachCordToArtworkTop(introLampImg, introCord);

	introLampActor.style.left = '50%';
	introLampActor.style.top = '50%';
	introLampActor.style.transform = 'translate(-50%, -50%)';

	requestAnimationFrame(() => {
		introLampActor.style.transition = 'opacity 3s ease-out';
		introLampActor.style.opacity = '1';
	});

	let userClickCount = 0;
	let isPullAnimating = false;
	let isDockScheduled = false;

	setTimeout(() => {
		introLampActor.classList.add('interactive');
	}, 3000);

	function handleLampUserClick(e) {
		e.stopPropagation();
		if (!introLampActor.classList.contains('interactive')) return;
		if (isPullAnimating || isDockScheduled) return;

		isPullAnimating = true;
		userClickCount++;

		const pullDuration = 130;
		const reboundDuration = 260;
		const pullOffset = Math.round(40 * UI_SCALE);

		introLampActor.style.transition = `transform ${pullDuration}ms cubic-bezier(0.25, 0.9, 0.35, 1)`;
		introLampActor.style.transform = `translate(-50%, calc(-50% + ${pullOffset}px)) scale(0.95)`;

		setTimeout(() => {
			if (introCurtain && introCurtain.parentNode) {
				introCurtain.style.opacity = '0';
				setTimeout(() => {
					if (introCurtain.parentNode) introCurtain.remove();
				}, 300);
				expandCanvas.style.zIndex = '2';
			}

			const rect = introLampActor.getBoundingClientRect();
			togglePipMode({ left: rect.left, top: rect.top, size: CONTROL_SIZE });

			introLampImg.src = isPipGlobalActive ? onSrc : offSrc;
			attachCordToArtworkTop(introLampImg, introCord);

			introLampActor.style.transition = `transform ${reboundDuration}ms cubic-bezier(0.34, 1.56, 0.64, 1)`;
			introLampActor.style.transform = 'translate(-50%, -50%) scale(1)';

			setTimeout(() => {
				isPullAnimating = false;

				if (userClickCount >= 2 && !isDockScheduled) {
					isDockScheduled = true;
					introLampActor.classList.remove('interactive');
					setTimeout(trackAndDockLampToControlBox, 1000);
				}
			}, reboundDuration);
		}, pullDuration);
	}

	introLampActor.addEventListener('mousedown', handleLampUserClick);
	introLampActor.addEventListener('touchstart', (e) => {
		if (e.cancelable) e.preventDefault();
		handleLampUserClick(e);
	}, { passive: false });
}

function trackAndDockLampToControlBox() {
	const ctrlBody = bodies.find(b => b.isControlBox);
	if (!ctrlBody) return;

	if (introCord) {
		const cordRect = introCord.getBoundingClientRect();
		container.appendChild(introCord);
		introCord.style.left = `${cordRect.left + cordRect.width / 2}px`;
		introCord.style.top = `${cordRect.top}px`;
		introCord.style.bottom = 'auto';
		introCord.style.height = `${cordRect.height}px`;
		introCord.classList.add('retracting');

		setTimeout(() => {
			if (introCord.parentNode) introCord.remove();
		}, 1100);
	}

	const startRect = introLampActor.getBoundingClientRect();
	let currentCx = startRect.left + CONTROL_SIZE / 2;
	let currentCy = startRect.top + CONTROL_SIZE / 2;

	introLampActor.style.transition = 'none';
	introLampActor.style.left = `${currentCx - CONTROL_SIZE / 2}px`;
	introLampActor.style.top = `${currentCy - CONTROL_SIZE / 2}px`;
	introLampActor.style.transform = 'scale(1)';

	introDimOverlay.style.opacity = '0';

	const moveDuration = 2600;
	const startTime = performance.now();
	const startCx = currentCx;
	const startCy = currentCy;

	function animateTracking(now) {
		const elapsed = now - startTime;
		const rawT = Math.min(1, elapsed / moveDuration);
		const easeT = rawT < 0.5
			? 4 * rawT * rawT * rawT
			: 1 - Math.pow(-2 * rawT + 2, 3) / 2;

		const targetCx = ctrlBody.cx;
		const targetCy = ctrlBody.cy;

		currentCx = startCx + (targetCx - startCx) * easeT;
		currentCy = startCy + (targetCy - startCy) * easeT;

		introLampActor.style.left = `${(currentCx - CONTROL_SIZE / 2).toFixed(2)}px`;
		introLampActor.style.top = `${(currentCy - CONTROL_SIZE / 2).toFixed(2)}px`;

		const darkRadius = Math.max(95 * UI_SCALE, 520 * UI_SCALE * (1 - easeT * 0.82));
		introDimOverlay.style.opacity = `${(easeT * 0.92).toFixed(3)}`;
		introDimOverlay.style.background = `radial-gradient(circle at ${currentCx.toFixed(1)}px ${currentCy.toFixed(1)}px, rgba(0, 0, 0, 0.08) 0px, rgba(0, 0, 0, 0.98) ${darkRadius.toFixed(0)}px)`;

		if (rawT < 1) {
			requestAnimationFrame(animateTracking);
		} else {
			onLampArrivedAtBox(ctrlBody);
		}
	}

	requestAnimationFrame(animateTracking);
}

function onLampArrivedAtBox(ctrlBody) {
	introLampActor.style.transition = 'transform 0.14s ease-out';
	introLampActor.style.transform = 'scale(0.88)';

	setTimeout(() => {
		introLampActor.style.transform = 'scale(1)';

		pipControlBox.classList.remove('awaiting-dock');
		if (introLampActor.parentNode) {
			introLampActor.remove();
		}

		if (introDimOverlay) {
			introDimOverlay.style.transition = 'opacity 0.55s ease-out';
			introDimOverlay.style.opacity = '0';
			setTimeout(() => {
				if (introDimOverlay.parentNode) introDimOverlay.remove();
			}, 600);
		}

		const originOverride = {
			left: ctrlBody.cx - ctrlBody.size / 2,
			top: ctrlBody.cy - ctrlBody.size / 2,
			size: ctrlBody.size
		};

		expandCanvas.style.transition = 'none';
		expandCanvas.style.opacity = '1';
		expandCanvas.style.zIndex = '55';

		animateSingleCircleExpand('#ffffff', () => {
			resizeExpandCanvas();
			expandCtx.clearRect(0, 0, expandCanvas.width, expandCanvas.height);
			expandCtx.fillStyle = '#ffffff';
			expandCtx.fillRect(0, 0, expandCanvas.width, expandCanvas.height);
			expandCanvas.style.opacity = '1';

			setTimeout(() => {
				expandCanvas.style.transition = 'opacity 3.2s cubic-bezier(0.25, 0.1, 0.25, 1)';
				expandCanvas.style.opacity = '0';

				setTimeout(() => {
					expandCtx.clearRect(0, 0, expandCanvas.width, expandCanvas.height);
					expandCanvas.style.transition = 'none';
					expandCanvas.style.zIndex = '2';
					isIntroPlaying = false;
				}, 3250);
			}, 350);
		}, originOverride, true);
	}, 130);
}

function resolveRigidBodyImpulse(m) {
	const { bodyA, bodyB, normal, contacts } = m;

	const aDragged = (bodyA.element === activeElement && isHoldReady);
	const bDragged = (bodyB.element === activeElement && isHoldReady);
	const involvesDrag = aDragged || bDragged;

	if (bodyA.isSleeping && bodyB.isSleeping && !involvesDrag) return;

	const invMassA = aDragged ? (bodyA.invMass * 0.12) : bodyA.invMass;
	const invMassB = bDragged ? (bodyB.invMass * 0.12) : bodyB.invMass;
	const invInertiaA = aDragged ? 0 : bodyA.invInertia;
	const invInertiaB = bDragged ? 0 : bodyB.invInertia;

	if (invMassA + invMassB === 0) return;

	const mu = Math.sqrt(bodyA.friction * bodyB.friction);
	const contactCount = contacts.length;
	const impulseLimit = involvesDrag ? MAX_DRAG_PUSH_IMPULSE : MAX_PUSH_IMPULSE;

	for (const contact of contacts) {
		const rA = { x: contact.x - bodyA.cx, y: contact.y - bodyA.cy };
		const rB = { x: contact.x - bodyB.cx, y: contact.y - bodyB.cy };

		const velA = Vec.add({ x: bodyA.vx, y: bodyA.vy }, Vec.crossSV(bodyA.angularVel, rA));
		const velB = Vec.add({ x: bodyB.vx, y: bodyB.vy }, Vec.crossSV(bodyB.angularVel, rB));
		const relVel = Vec.sub(velB, velA);

		const velAlongNormal = Vec.dot(relVel, normal);
		if (velAlongNormal > 0) continue;

		if (velAlongNormal < -1.5 || involvesDrag) {
			wakeBody(bodyA);
			wakeBody(bodyB);
		}

		const e = (involvesDrag || velAlongNormal > -1.6) ? 0 : Math.min(bodyA.restitution, bodyB.restitution);

		const rACrossN = Vec.cross(rA, normal);
		const rBCrossN = Vec.cross(rB, normal);
		const invMassSum =
			invMassA + invMassB +
			(rACrossN * rACrossN) * invInertiaA +
			(rBCrossN * rBCrossN) * invInertiaB;

		let j = -(1 + e) * velAlongNormal;
		j /= (invMassSum * contactCount);
		j = clamp(j, -impulseLimit, impulseLimit);

		const impulse = Vec.scale(normal, j);
		const torqueScale = involvesDrag ? 0.55 : 1.0;

		if (!bodyA.isSleeping && !aDragged) {
			bodyA.vx = clamp(bodyA.vx - impulse.x * bodyA.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
			bodyA.vy = clamp(bodyA.vy - impulse.y * bodyA.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
			bodyA.angularVel = clamp(bodyA.angularVel - Vec.cross(rA, impulse) * invInertiaA * torqueScale, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
		}

		if (!bodyB.isSleeping && !bDragged) {
			bodyB.vx = clamp(bodyB.vx + impulse.x * bodyB.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
			bodyB.vy = clamp(bodyB.vy + impulse.y * bodyB.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
			bodyB.angularVel = clamp(bodyB.angularVel + Vec.cross(rB, impulse) * invInertiaB * torqueScale, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
		}

		const velA2 = Vec.add({ x: bodyA.vx, y: bodyA.vy }, Vec.crossSV(bodyA.angularVel, rA));
		const velB2 = Vec.add({ x: bodyB.vx, y: bodyB.vy }, Vec.crossSV(bodyB.angularVel, rB));
		const relVel2 = Vec.sub(velB2, velA2);

		let tangent = Vec.sub(relVel2, Vec.scale(normal, Vec.dot(relVel2, normal)));
		if (Vec.lenSq(tangent) > 1e-6) {
			tangent = Vec.norm(tangent);
			const rACrossT = Vec.cross(rA, tangent);
			const rBCrossT = Vec.cross(rB, tangent);
			const invMassTangent =
				invMassA + invMassB +
				(rACrossT * rACrossT) * invInertiaA +
				(rBCrossT * rBCrossT) * invInertiaB;

			let jt = -Vec.dot(relVel2, tangent) / (invMassTangent * contactCount);
			const maxFriction = Math.min(Math.abs(j) * mu, impulseLimit * 0.5);
			jt = clamp(jt, -maxFriction, maxFriction);

			const frictionImpulse = Vec.scale(tangent, jt);
			if (!bodyA.isSleeping && !aDragged) {
				bodyA.vx = clamp(bodyA.vx - frictionImpulse.x * bodyA.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
				bodyA.vy = clamp(bodyA.vy - frictionImpulse.y * bodyA.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
				bodyA.angularVel = clamp(bodyA.angularVel - Vec.cross(rA, frictionImpulse) * invInertiaA * torqueScale, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
			}

			if (!bodyB.isSleeping && !bDragged) {
				bodyB.vx = clamp(bodyB.vx + frictionImpulse.x * bodyB.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
				bodyB.vy = clamp(bodyB.vy + frictionImpulse.y * bodyB.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
				bodyB.angularVel = clamp(bodyB.angularVel + Vec.cross(rB, frictionImpulse) * invInertiaB * torqueScale, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
			}
		}
	}
}

function resolveRigidBodyPosition(m) {
	const { bodyA, bodyB, normal, penetration } = m;
	const aDragged = (bodyA.element === activeElement && isHoldReady);
	const bDragged = (bodyB.element === activeElement && isHoldReady);

	if (bodyA.isSleeping && bodyB.isSleeping && !aDragged && !bDragged) return;

	const invMassA = (aDragged || bodyA.isSleeping) ? 0 : bodyA.invMass;
	const invMassB = (bDragged || bodyB.isSleeping) ? 0 : bodyB.invMass;
	const totalInvMass = invMassA + invMassB;
	if (totalInvMass === 0) return;

	const slop = 0.6;
	const percent = (aDragged || bDragged) ? 0.36 : 0.30;
	const maxCorrection = (aDragged || bDragged) ? 4.4 : 5.0;
	const correctionMag = clamp((Math.max(penetration - slop, 0) / totalInvMass) * percent, 0, maxCorrection);
	if (correctionMag <= 0) return;

	const correction = Vec.scale(normal, correctionMag);

	bodyA.cx -= correction.x * invMassA;
	bodyA.cy -= correction.y * invMassA;
	bodyB.cx += correction.x * invMassB;
	bodyB.cy += correction.y * invMassB;
}

function resolveWallContacts(body, containerWidth, containerHeight) {
	if (body.isSleeping) return;

	const isDragged = (body.element === activeElement && isHoldReady);
	const geom = getBodyGeometry(body);
	const walls = [
		{ normal: { x: 0, y: -1 }, getPen: (v) => v.y - containerHeight },
		{ normal: { x: 0, y: 1 },  getPen: (v) => -v.y },
		{ normal: { x: 1, y: 0 },  getPen: (v) => -v.x },
		{ normal: { x: -1, y: 0 }, getPen: (v) => v.x - containerWidth }
	];

	for (const wall of walls) {
		const penetrating = [];
		let maxPen = 0;

		for (const v of geom.vertices) {
			const pen = wall.getPen(v);
			if (pen > 0) {
				penetrating.push({ v, pen });
				if (pen > maxPen) maxPen = pen;
			}
		}

		if (penetrating.length === 0) continue;

		body.cx += wall.normal.x * maxPen;
		body.cy += wall.normal.y * maxPen;

		if (isDragged) continue;

		const count = penetrating.length;
		for (const item of penetrating) {
			const r = { x: item.v.x - body.cx, y: item.v.y - body.cy };
			const velAtVertex = Vec.add({ x: body.vx, y: body.vy }, Vec.crossSV(body.angularVel, r));
			const vn = Vec.dot(velAtVertex, wall.normal);

			if (vn < 0) {
				const e = (vn > -1.4) ? 0 : body.restitution;
				const rCrossN = Vec.cross(r, wall.normal);
				const invMassSum = body.invMass + (rCrossN * rCrossN) * body.invInertia;
				let j = (-(1 + e) * vn) / (invMassSum * count);
				j = clamp(j, 0, MAX_PUSH_IMPULSE);

				const impulse = Vec.scale(wall.normal, j);
				body.vx = clamp(body.vx + impulse.x * body.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
				body.vy = clamp(body.vy + impulse.y * body.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
				body.angularVel = clamp(body.angularVel + Vec.cross(r, impulse) * body.invInertia, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);

				const velAfter = Vec.add({ x: body.vx, y: body.vy }, Vec.crossSV(body.angularVel, r));
				let tangent = Vec.sub(velAfter, Vec.scale(wall.normal, Vec.dot(velAfter, wall.normal)));
				if (Vec.lenSq(tangent) > 1e-6) {
					tangent = Vec.norm(tangent);
					const rCrossT = Vec.cross(r, tangent);
					const invMassT = body.invMass + (rCrossT * rCrossT) * body.invInertia;
					let jt = -Vec.dot(velAfter, tangent) / (invMassT * count);
					const maxF = j * 0.75;
					jt = clamp(jt, -maxF, maxF);

					const fImpulse = Vec.scale(tangent, jt);
					body.vx = clamp(body.vx + fImpulse.x * body.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
					body.vy = clamp(body.vy + fImpulse.y * body.invMass, -MAX_BODY_SPEED, MAX_BODY_SPEED);
					body.angularVel = clamp(body.angularVel + Vec.cross(r, fImpulse) * body.invInertia, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
				}
			}
		}
	}
}

function moveDraggedBodyWithWallStop(dragBody, desiredCx, desiredCy) {
	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;

	const rawDx = desiredCx - dragBody.cx;
	const rawDy = desiredCy - dragBody.cy;
	const rawDist = Math.hypot(rawDx, rawDy);
	const maxStepDist = Math.max(28, 52 * UI_SCALE);
	const ratio = rawDist > maxStepDist ? (maxStepDist / rawDist) : 1;

	const totalDx = rawDx * ratio;
	const totalDy = rawDy * ratio;

	const steps = Math.max(1, Math.ceil(Math.hypot(totalDx, totalDy) / 2));
	const stepX = totalDx / steps;
	const stepY = totalDy / steps;

	for (let s = 0; s < steps; s++) {
		const prevCx = dragBody.cx;
		const prevCy = dragBody.cy;

		dragBody.cx += stepX;
		dragBody.cy += stepY;

		const geom = getBodyGeometry(dragBody);
		let outOfBounds = false;
		for (const v of geom.vertices) {
			if (v.x < 0 || v.x > containerWidth || v.y < 0 || v.y > containerHeight) {
				outOfBounds = true;
				break;
			}
		}

		if (outOfBounds) {
			dragBody.cx = prevCx;
			dragBody.cy = prevCy;
			dragBody.vx = 0;
			dragBody.vy = 0;
			break;
		}

		dragBody.vx = clamp(stepX * 2.2, -MAX_DRAG_PUSH_IMPULSE, MAX_DRAG_PUSH_IMPULSE);
		dragBody.vy = clamp(stepY * 2.2, -MAX_DRAG_PUSH_IMPULSE, MAX_DRAG_PUSH_IMPULSE);

		for (let iter = 0; iter < 6; iter++) {
			for (let i = 0; i < bodies.length; i++) {
				const bodyA = bodies[i];
				if (bodyA.isPip || bodyA.isSettling) continue;

				if (bodyA !== dragBody) {
					resolveWallContacts(bodyA, containerWidth, containerHeight);
				}

				for (let j = i + 1; j < bodies.length; j++) {
					const bodyB = bodies[j];
					if (bodyB.isPip || bodyB.isSettling) continue;

					const manifold = collideOBB(bodyA, bodyB);
					if (manifold) {
						if (bodyA === dragBody || bodyB === dragBody) {
							wakeBody(bodyA === dragBody ? bodyB : bodyA);
						}
						resolveRigidBodyImpulse(manifold);
						resolveRigidBodyPosition(manifold);
					}
				}
			}
		}

		let hitHardLimit = false;
		for (const other of bodies) {
			if (other === dragBody || other.isPip || other.isSettling) continue;
			const recheck = collideOBB(dragBody, other);
			if (recheck && recheck.penetration > 2.0) {
				hitHardLimit = true;
				other.vx *= 0.45;
				other.vy *= 0.45;
				other.angularVel *= 0.35;
				break;
			}
		}

		if (hitHardLimit) {
			dragBody.cx = prevCx;
			dragBody.cy = prevCy;
			dragBody.vx = 0;
			dragBody.vy = 0;
			break;
		}
	}
}

function processDelayedDragFollow() {
	if (!isDragging || !activeElement || !isHoldReady) return;

	const body = bodies.find(b => b.element === activeElement);
	if (!body) return;

	const dx = targetDragCx - body.cx;
	const dy = targetDragCy - body.cy;
	const dist = Math.hypot(dx, dy);

	if (dist < 0.25) {
		body.vx = 0;
		body.vy = 0;
		return;
	}

	if (body.isPip) {
		const moveX = dx * PIP_DRAG_FOLLOW_LERP;
		const moveY = dy * PIP_DRAG_FOLLOW_LERP;

		body.vx = body.vx * 0.35 + moveX * 0.65;
		body.vy = body.vy * 0.35 + moveY * 0.65;

		dragVelX = clamp(body.vx * 1.15, -MAX_BODY_SPEED, MAX_BODY_SPEED);
		dragVelY = clamp(body.vy * 1.15, -MAX_BODY_SPEED, MAX_BODY_SPEED);

		const half = body.size / 2;
		const nextCx = body.cx + moveX;
		const nextCy = body.cy + moveY;
		body.cx = clamp(nextCx, half, container.clientWidth - half);
		body.cy = clamp(nextCy, half, container.clientHeight - half);
	} else {
		const moveX = dx * DRAG_FOLLOW_LERP;
		const moveY = dy * DRAG_FOLLOW_LERP;
		const nextCx = body.cx + moveX;
		const nextCy = body.cy + moveY;

		dragVelX = clamp(moveX * 0.75, -MAX_BODY_SPEED, MAX_BODY_SPEED);
		dragVelY = clamp(moveY * 0.75, -MAX_BODY_SPEED, MAX_BODY_SPEED);
		body.vx = dragVelX;
		body.vy = dragVelY;

		moveDraggedBodyWithWallStop(body, nextCx, nextCy);
	}

	updateObjectZones();
}

function updatePhysics() {
	if (isFullscreenGameOpen) {
		isLoopRunning = false;
		return;
	}

	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;
	const subSteps = 4;
	const dt = 1 / subSteps;
	const gravity = 0.68 * Math.max(0.65, UI_SCALE);

	let anyMoving = false;

	if (isDragging && isHoldReady) {
		processDelayedDragFollow();
		anyMoving = true;
	}

	bodies.forEach(body => {
		if (body.isPip) {
			const isActivelyDragged = (body.element === activeElement && isHoldReady);

			if (!isActivelyDragged && (Math.abs(body.vx) > 0.08 || Math.abs(body.vy) > 0.08)) {
				body.cx += body.vx;
				body.cy += body.vy;

				const half = body.size / 2;
				if (body.cx < half) {
					body.cx = half;
					body.vx = -body.vx * PIP_WALL_BOUNCE;
				} else if (body.cx > containerWidth - half) {
					body.cx = containerWidth - half;
					body.vx = -body.vx * PIP_WALL_BOUNCE;
				}

				if (body.cy < half) {
					body.cy = half;
					body.vy = -body.vy * PIP_WALL_BOUNCE;
				} else if (body.cy > containerHeight - half) {
					body.cy = containerHeight - half;
					body.vy = -body.vy * PIP_WALL_BOUNCE;
				}

				body.vx *= PIP_INERTIA_DAMPING;
				body.vy *= PIP_INERTIA_DAMPING;
				anyMoving = true;
			} else if (!isActivelyDragged) {
				body.vx = 0;
				body.vy = 0;
			}

			if (isIntroPlaying) {
				const dy = body.pipFloatTargetCy - body.cy;
				if (Math.abs(dy) > 0.8) {
					body.cy += dy * 0.12;
					anyMoving = true;
				} else {
					body.cy = body.pipFloatTargetCy;
				}
			}

			if (body.isAligning) {
				if (Math.abs(body.angle) < 0.01) {
					body.angle = 0;
					body.isAligning = false;
				} else {
					body.angle *= 0.82;
					anyMoving = true;
				}
			}
		}
	});

	bodies.forEach(body => {
		if (body.isSettling) {
			const dx = body.settleTargetCx - body.cx;
			const dy = body.settleTargetCy - body.cy;
			const da = -body.angle;

			if (Math.abs(dx) < 1.2 && Math.abs(dy) < 1.2 && Math.abs(da) < 0.02) {
				body.cx = body.settleTargetCx;
				body.cy = body.settleTargetCy;
				body.angle = 0;
				body.isSettling = false;
				body.vx = 0;
				body.vy = 0;
				body.angularVel = 0;
			} else {
				body.cx += dx * 0.14;
				body.cy += dy * 0.14;
				body.angle += da * 0.14;
			}
			anyMoving = true;
		}
	});

	for (let step = 0; step < subSteps; step++) {
		bodies.forEach(body => {
			const isActivelyDragged = (body.element === activeElement && isHoldReady);
			if (body.isPip || body.isSettling || body.isSleeping || isActivelyDragged) return;

			body.vy = clamp(body.vy + gravity * dt, -MAX_BODY_SPEED, MAX_BODY_SPEED);

			body.vx *= 0.992;
			body.vy *= 0.996;
			body.angularVel *= 0.965;

			body.cx += body.vx * dt;
			body.cy += body.vy * dt;
			body.angle += body.angularVel * dt;
		});

		const solverIterations = 6;
		for (let iter = 0; iter < solverIterations; iter++) {
			for (let i = 0; i < bodies.length; i++) {
				const bodyA = bodies[i];
				if (bodyA.isPip || bodyA.isSettling) continue;

				resolveWallContacts(bodyA, containerWidth, containerHeight);

				for (let j = i + 1; j < bodies.length; j++) {
					const bodyB = bodies[j];
					if (bodyB.isPip || bodyB.isSettling) continue;

					const manifold = collideOBB(bodyA, bodyB);
					if (manifold) {
						resolveRigidBodyImpulse(manifold);
						resolveRigidBodyPosition(manifold);
					}
				}
			}
		}
	}

	bodies.forEach(body => {
		const isActivelyDragged = (body.element === activeElement && isHoldReady);
		if (!body.isPip && !body.isSettling && !isActivelyDragged) {
			if (body.isSleeping) {
				syncBodyDOM(body);
				return;
			}

			const speed = Math.hypot(body.vx, body.vy);
			const angSpeed = Math.abs(body.angularVel);

			if (speed < 0.35 && angSpeed < 0.012) {
				body.sleepTimer++;
				body.vx *= 0.6;
				body.vy *= 0.6;
				body.angularVel *= 0.5;

				if (body.sleepTimer > 15) {
					body.vx = 0;
					body.vy = 0;
					body.angularVel = 0;
					body.isSleeping = true;
				} else {
					anyMoving = true;
				}
			} else {
				body.sleepTimer = 0;
				anyMoving = true;
			}
		}
		syncBodyDOM(body);
	});

	if (anyMoving || isDragging || waveState.active || isIntroPlaying) {
		requestAnimationFrame(updatePhysics);
	} else {
		isLoopRunning = false;
	}
}

function startPhysicsLoop() {
	if (!isLoopRunning && !isFullscreenGameOpen) {
		isLoopRunning = true;
		requestAnimationFrame(updatePhysics);
	}
}

initPhysics();
runIntroSequence();

followers.forEach((follower) => {
	follower.addEventListener('mousedown', onStart);
	follower.addEventListener('touchstart', onStart, { passive: false });
	follower.addEventListener('dragstart', (e) => e.preventDefault());
});

function onStart(e) {
	if (isIntroPlaying || isFullscreenGameOpen) return;

	activeElement = e.currentTarget;
	isDragging = true;
	hasMovedBeyondClick = false;

	const clientX = e.type.startsWith('touch') ? e.touches[0].clientX : e.clientX;
	const clientY = e.type.startsWith('touch') ? e.touches[0].clientY : e.clientY;

	pressStartX = clientX;
	pressStartY = clientY;
	lastMouseX = clientX;
	lastMouseY = clientY;
	dragVelX = 0;
	dragVelY = 0;

	const body = bodies.find(b => b.element === activeElement);
	if (!body) return;

	dragOffsetX = clientX - body.cx;
	dragOffsetY = clientY - body.cy;
	targetDragCx = body.cx;
	targetDragCy = body.cy;

	if (body.isControlBox) {
		isHoldReady = false;
		activeElement.classList.add('pressing');

		if (holdTimer) clearTimeout(holdTimer);
		holdTimer = setTimeout(() => {
			if (isDragging && activeElement === body.element) {
				isHoldReady = true;
				activeElement.classList.remove('pressing');
				activateDragPhysics(body);
			}
		}, HOLD_THRESHOLD_MS);
	} else {
		isHoldReady = false;
		if (holdTimer) clearTimeout(holdTimer);
		holdTimer = setTimeout(() => {
			if (isDragging && activeElement === body.element) {
				isHoldReady = true;
				activateDragPhysics(body);
			}
		}, HOLD_THRESHOLD_MS);
	}

	document.addEventListener('mousemove', onMove);
	document.addEventListener('mouseup', onEnd);
	document.addEventListener('touchmove', onMove, { passive: false });
	document.addEventListener('touchend', onEnd);
}

function activateDragPhysics(body) {
	body.isSettling = false;
	wakeBody(body);
	body.vx = 0;
	body.vy = 0;
	body.angularVel = 0;

	bodies.forEach(b => {
		if (!b.isPip) wakeBody(b);
	});

	highestZIndex++;
	body.element.style.zIndex = highestZIndex;
	startPhysicsLoop();
}

function onMove(e) {
	if (!isDragging || !activeElement) return;

	if (e.cancelable) e.preventDefault();

	const clientX = e.type.startsWith('touch') ? e.touches[0].clientX : e.clientX;
	const clientY = e.type.startsWith('touch') ? e.touches[0].clientY : e.clientY;

	const body = bodies.find(b => b.element === activeElement);
	if (!body) return;

	const moveDist = Math.hypot(clientX - pressStartX, clientY - pressStartY);
	if (moveDist > CLICK_MOVE_TOLERANCE) {
		hasMovedBeyondClick = true;
	}

	if (!isHoldReady) {
		if (moveDist > CLICK_MOVE_TOLERANCE) {
			if (holdTimer) clearTimeout(holdTimer);
			isHoldReady = true;
			activeElement.classList.remove('pressing');
			activateDragPhysics(body);
		} else {
			return;
		}
	}

	const rawDesiredCx = clientX - dragOffsetX;
	const rawDesiredCy = clientY - dragOffsetY;

	lastMouseX = clientX;
	lastMouseY = clientY;

	const half = body.size / 2;
	targetDragCx = clamp(rawDesiredCx, half, container.clientWidth - half);
	targetDragCy = clamp(rawDesiredCy, half, container.clientHeight - half);

	startPhysicsLoop();
}

function onEnd() {
	if (holdTimer) {
		clearTimeout(holdTimer);
		holdTimer = null;
	}

	if (activeElement) {
		activeElement.classList.remove('pressing');
		const body = bodies.find(b => b.element === activeElement);

		if (body && body.isControlBox && !isHoldReady && !hasMovedBeyondClick) {
			togglePipMode();
		} else if (body && !body.isControlBox && !isHoldReady && !hasMovedBeyondClick) {
			openGameInSphereExpand(body);
		} else if (body && body.isPip) {
			body.vx = clamp(dragVelX, -36, 36);
			body.vy = clamp(dragVelY, -36, 36);
		} else if (body && !body.isPip) {
			wakeBody(body);
			body.vx = clamp(dragVelX, -36, 36);
			body.vy = clamp(dragVelY, -36, 36);
		}
	}

	isDragging = false;
	isHoldReady = false;
	hasMovedBeyondClick = false;
	activeElement = null;

	startPhysicsLoop();

	document.removeEventListener('mousemove', onMove);
	document.removeEventListener('mouseup', onEnd);
	document.removeEventListener('touchmove', onMove);
	document.removeEventListener('touchend', onEnd);
}
