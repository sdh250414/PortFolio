// preview-optimizer.js
(function () {
    const isInIframe = window.self !== window.top;
    if (!isInIframe) return; // 단독 실행 시 원본 그대로 동작

    const REAL_DPR = Math.min(window.devicePixelRatio || 1, 2);
    const params = new URLSearchParams(window.location.search);
    const paramFps = parseFloat(params.get('fps'));
    const paramDpr = parseFloat(params.get('dpr'));
    const paramMode = params.get('mode');

    const state = {
        mode: (paramMode === 'active' || paramMode === 'paused') ? paramMode : 'preview',
        previewDPR: Number.isFinite(paramDpr) ? paramDpr : 0.6,   // 프리뷰 해상도 배율 (0.35 -> 0.6)
        previewFPS: Number.isFinite(paramFps) ? paramFps : 24,    // 프리뷰 최대 FPS (12 -> 24)
        lastFrameTime: 0,
        manualOverride: false
    };

    let isDispatchingResize = false;

    // 1. 해상도(devicePixelRatio) 동적 제어
    Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        get() {
            return state.mode === 'active' ? REAL_DPR : state.previewDPR;
        }
    });

    // 2. Three.js 렌더러 DPR 자동 반영 후킹
    function patchThreeRenderer() {
        if (!window.THREE || !window.THREE.WebGLRenderer || window.THREE.__dprPatched) return;
        const origSetSize = window.THREE.WebGLRenderer.prototype.setSize;
        window.THREE.WebGLRenderer.prototype.setSize = function (w, h, updateStyle) {
            this.setPixelRatio(window.devicePixelRatio);
            return origSetSize.call(this, w, h, updateStyle);
        };
        window.THREE.__dprPatched = true;
    }

    // 3. requestAnimationFrame 단일 큐 스로틀링 및 안전한 일시정지/재개
    const origRAF = window.requestAnimationFrame.bind(window);
    const queue = new Map();
    let nextVirtualId = 1;
    let pumpRunning = false;

    function pump(now) {
        if (state.mode === 'paused' || queue.size === 0) {
            pumpRunning = false;
            return;
        }

        const interval = state.mode === 'active' ? 0 : (1000 / state.previewFPS);
        if (interval === 0 || (now - state.lastFrameTime) >= interval) {
            state.lastFrameTime = interval === 0 ? now : (now - ((now - state.lastFrameTime) % interval));
            const entries = Array.from(queue.entries());
            queue.clear();
            for (let i = 0; i < entries.length; i++) {
                try {
                    entries[i][1](now);
                } catch (e) {}
            }
        }

        if (state.mode !== 'paused' && queue.size > 0) {
            origRAF(pump);
        } else {
            pumpRunning = false;
        }
    }

    function kickPump() {
        if (state.mode !== 'paused' && queue.size > 0 && !pumpRunning) {
            pumpRunning = true;
            origRAF(pump);
        }
    }

    window.requestAnimationFrame = function (callback) {
        const vid = nextVirtualId++;
        queue.set(vid, callback);
        kickPump();
        return vid;
    };

    window.cancelAnimationFrame = function (vid) {
        queue.delete(vid);
    };

    // 4. 모드 적용 및 리사이즈 강제 반영
    function triggerResize() {
        if (isDispatchingResize) return;
        isDispatchingResize = true;
        window.dispatchEvent(new Event('resize'));
        setTimeout(() => {
            window.dispatchEvent(new Event('resize'));
            isDispatchingResize = false;
        }, 60);
    }

    function applyMode(nextMode, forceResize = false) {
        const changed = state.mode !== nextMode;
        if (!changed && !forceResize) return;

        patchThreeRenderer();
        state.mode = nextMode;

        if (state.mode !== 'paused') {
            state.lastFrameTime = 0;
            kickPump();
        }

        if (state.mode !== 'paused') {
            triggerResize();
        }
    }

    // 5. 창 크기 기반 자동 감지 (부모 메시지가 없을 때 폴백)
    function checkAutoMode() {
        if (state.manualOverride) return;
        const isLarge =
            window.innerWidth >= Math.min(window.screen.availWidth * 0.7, 850) &&
            window.innerHeight >= Math.min(window.screen.availHeight * 0.55, 500);

        applyMode(isLarge ? 'active' : 'preview');
    }

    // 6. 부모(런처) 메시지 수신
    window.addEventListener('message', (event) => {
        const data = event.data;
        if (!data || typeof data !== 'object') return;

        if (data.type === 'SET_GAME_MODE') {
            let settingsChanged = false;
            if (typeof data.fps === 'number' && data.fps !== state.previewFPS) {
                state.previewFPS = data.fps;
                settingsChanged = true;
            }
            if (typeof data.dpr === 'number' && data.dpr !== state.previewDPR) {
                state.previewDPR = data.dpr;
                settingsChanged = true;
            }

            state.manualOverride = true;
            applyMode(data.mode, settingsChanged);
        }
    });

    window.addEventListener('resize', () => {
        if (!isDispatchingResize) checkAutoMode();
    });

    window.addEventListener('DOMContentLoaded', () => {
        patchThreeRenderer();
        checkAutoMode();
        try {
            window.parent.postMessage({ type: 'PREVIEW_OPTIMIZER_READY' }, '*');
        } catch (e) {}
    });

    patchThreeRenderer();
    checkAutoMode();
})();