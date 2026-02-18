import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';

// --- Logging Helper ---
function log(msg, isError = false) {
    console.log(msg);
    const debugEl = document.getElementById('debug_console');
    if (debugEl) {
        debugEl.innerHTML += `<div style="color: ${isError ? 'red' : '#0f0'}">${msg}</div>`;
    }
}

window.onerror = function (message, source, lineno, colno, error) {
    log(`Global Error: ${message} at ${lineno}:${colno}`, true);
};

// --- Configuration ---
const CONFIG = {
    cameraZ: 5,
    bloomStrength: 1.9,
    bloomRadius: 0.4,
    bloomThreshold: 0,
    baseColor: 0xffaa00, // Doctor Strange Orange
    secondaryColor: 0x00ffff // Magic Cyan
};

// --- Global State ---
let scene, camera, renderer, composer;
let magicEffects = [];

// --- Mandala Generator (Canvas Texture) ---
function createMandalaTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    const cx = 512;
    const cy = 512;

    // Helper: Draw Polygon
    function drawPoly(radius, sides, rotation = 0, width = 5) {
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
            const theta = (i / sides) * Math.PI * 2 + rotation;
            const x = cx + Math.cos(theta) * radius;
            const y = cy + Math.sin(theta) * radius;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.lineWidth = width;
        ctx.strokeStyle = '#ffaa00';
        ctx.stroke();
    }

    // Helper: Draw Runes Ring
    function drawRunes(radius, count) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.font = 'bold 40px Courier New';
        ctx.fillStyle = '#ffaa00';
        ctx.textAlign = 'center';
        ctx.shadowBlur = 5;
        ctx.shadowColor = '#ff0000ff';

        for (let i = 0; i < count; i++) {
            ctx.save();
            ctx.rotate((i / count) * Math.PI * 2);
            ctx.translate(0, -radius);
            // Mock runes with random characters
            const char = String.fromCharCode(0x30A0 + Math.random() * 96);
            ctx.fillText(char, 0, 0);
            ctx.restore();
        }
        ctx.restore();
    }

    // 1. Outer Ring with Runes
    ctx.beginPath();
    ctx.arc(cx, cy, 480, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffaa00';
    ctx.shadowBlur = 20;
    ctx.shadowColor = '#ff4400';
    ctx.stroke();

    // 2. Inner Ring
    ctx.beginPath();
    ctx.arc(cx, cy, 440, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.stroke();

    // 3. Runes
    drawRunes(460, 40);

    // 4. Square Tiling
    drawPoly(350, 4, 0, 8);
    drawPoly(350, 4, Math.PI / 4, 8);

    // 5. Inner Pattern
    ctx.beginPath();
    ctx.arc(cx, cy, 200, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.stroke();

    drawRunes(180, 16);

    // 6. Center Triangle
    drawPoly(100, 3, 0, 5);
    drawPoly(100, 3, Math.PI, 5);

    return new THREE.CanvasTexture(canvas);
}


// --- Visual Effects Class ---
class MagicDisc {
    constructor(sceneToAddTo) {
        this.group = new THREE.Group();

        // --- Layer 1: Procedural Mandala ---
        const texture = createMandalaTexture();
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;

        const geometry = new THREE.PlaneGeometry(3, 3);
        const material = new THREE.MeshBasicMaterial({
            map: texture,
            transparent: true,
            side: THREE.DoubleSide, // Visible from both sides
            depthWrite: false,      // Don't occlude other objects
            blending: THREE.AdditiveBlending
        });

        this.mainDisc = new THREE.Mesh(geometry, material);
        this.group.add(this.mainDisc);

        // --- Layer 2: Counter-Rotating Detailed Ring ---
        const geometry2 = new THREE.PlaneGeometry(2.2, 2.2);
        this.subDisc = new THREE.Mesh(geometry2, material.clone());
        this.subDisc.rotation.z = Math.PI / 4;
        this.group.add(this.subDisc);

        // --- Layer 3: The Core Diamond ---
        const geomCore = new THREE.OctahedronGeometry(0.3);
        const matCore = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            wireframe: true
        });
        this.core = new THREE.Mesh(geomCore, matCore);
        this.group.add(this.core);

        // Add to scene
        if (sceneToAddTo) {
            sceneToAddTo.add(this.group);
        } else if (scene) {
            scene.add(this.group);
        }

        this.visible = false;
        this.group.visible = false;
    }

    update(landmarks, handIndex) {
        if (!landmarks) {
            this.group.visible = false;
            return;
        }
        this.group.visible = true;

        const p = landmarks[9]; // Middle finger MCP

        const vector = new THREE.Vector3(
            (1 - p.x) * 2 - 1,
            -(p.y * 2 - 1),
            0.5
        );

        vector.unproject(camera);
        const dir = vector.sub(camera.position).normalize();
        const distance = -camera.position.z / dir.z;
        const pos = camera.position.clone().add(dir.multiplyScalar(distance));

        this.group.position.lerp(pos, 0.2);

        // Orient towards camera
        this.group.lookAt(camera.position);

        // --- Gesture Detection ---
        const wrist = landmarks[0];
        const tips = [8, 12, 16, 20];
        let extendedFingers = 0;
        tips.forEach(tipIdx => {
            const tip = landmarks[tipIdx];
            const dist = Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
            if (dist > 0.25) extendedFingers++;
        });
        const isHandOpen = extendedFingers >= 3;

        // --- Animation ---
        if (isHandOpen) {
            this.mainDisc.visible = true;
            this.subDisc.visible = true;

            // Spin logic
            this.mainDisc.rotation.z -= 0.03;
            this.subDisc.rotation.z += 0.05;

        } else {
            // Closed / Fist -> Hide Rings, Show only Core
            this.mainDisc.visible = false;
            this.subDisc.visible = false;
        }

        // Core always rotates
        this.core.rotation.x += 0.1;
        this.core.rotation.y += 0.05;

        // --- Scaling ---
        const thumb = landmarks[4];
        const index = landmarks[8];
        const pinchDist = Math.hypot(thumb.x - index.x, thumb.y - index.y);

        let targetScale = Math.min(Math.max(pinchDist * 4, 1.0), 3.0);

        // Closed fist = small "charge"
        if (!isHandOpen) targetScale = 0.5;

        this.group.scale.setScalar(targetScale);
    }
}

// --- Initialization ---
function init() {
    log("Initializing Three.js Scene...");
    try {
        // 1. Scene Setup
        scene = new THREE.Scene();
        // DEFAULT TO TRANSPARENT -> SHOW CAMERA
        scene.background = null;

        // 2. Camera
        camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        camera.position.z = CONFIG.cameraZ;

        // 3. Renderer
        const canvas = document.getElementById('output_canvas');
        renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio(window.devicePixelRatio);

        // 4. Post-Processing (Bloom)
        const renderScene = new RenderPass(scene, camera);
        const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            CONFIG.bloomStrength,
            CONFIG.bloomRadius,
            CONFIG.bloomThreshold
        );

        composer = new EffectComposer(renderer);
        composer.addPass(renderScene);
        composer.addPass(bloomPass);

        // 5. Lighting
        const ambientLight = new THREE.AmbientLight(0x404040);
        scene.add(ambientLight);
        const pointLight = new THREE.PointLight(0xffffff, 1, 100);
        pointLight.position.set(0, 0, 10);
        scene.add(pointLight);

        // 6. Initialize Magic Effects
        magicEffects = [new MagicDisc(scene), new MagicDisc(scene)];
        log("Magic Effects initialized.");

        // 7. Handle Resize
        window.addEventListener('resize', onWindowResize, false);

        // 8. Start Animation Loop
        animate();
        log("Three.js Scene initialized.");
    } catch (e) {
        log(`Three.js Init Error: ${e.message}`, true);
        throw e;
    }
}

function onWindowResize() {
    if (!camera || !renderer || !composer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
}

// --- MediaPipe Setup ---
const videoElement = document.getElementById('input_video');

function onResults(results) {
    // Hide loading info
    const loading = document.getElementById('loading');
    if (loading && loading.style.display !== 'none') {
        loading.style.display = 'none';

        // FORCE VIDEO DISPLAY ON FIRST TRACK
        if (videoElement.style.display === 'none' || videoElement.style.display === '') {
            videoElement.style.display = 'block';
            videoElement.style.width = '100%';
            videoElement.style.height = '100%';
            log("Tracking Active. Showing Video.");
        }
    }

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        for (let i = 0; i < 2; i++) {
            if (magicEffects[i]) {
                if (results.multiHandLandmarks[i]) {
                    magicEffects[i].update(results.multiHandLandmarks[i], i);
                } else {
                    magicEffects[i].update(null, i);
                }
            }
        }
    } else {
        if (magicEffects[0]) magicEffects[0].update(null);
        if (magicEffects[1]) magicEffects[1].update(null);
    }
}

let hands;

async function startApp() {
    try {
        log("Initializing Hands...");
        hands = new Hands({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
            }
        });

        hands.setOptions({
            maxNumHands: 2,
            modelComplexity: 1,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5
        });

        hands.onResults(onResults);

        const cameraUtils = new Camera(videoElement, {
            onFrame: async () => {
                await hands.send({ image: videoElement });
            },
            width: 1280,
            height: 720
        });

        await cameraUtils.start();
        log("Camera started.");

    } catch (e) {
        log(`CRITICAL: ${e.message}`, true);
    }
}

// --- Interaction Controls ---
const cameraToggleBtn = document.getElementById('camera_toggle');
if (cameraToggleBtn) {
    cameraToggleBtn.addEventListener('click', () => {
        const isHidden = videoElement.style.display === 'none' || videoElement.style.display === '';

        if (isHidden) {
            // SHOW
            videoElement.style.display = 'block';
            videoElement.style.width = '100%';
            videoElement.style.height = '100%';
            scene.background = null;
            videoElement.play().catch(e => { });
            cameraToggleBtn.innerText = "Hide Camera";
        } else {
            // HIDE
            videoElement.style.display = 'none';
            scene.background = new THREE.Color(0x000000);
            cameraToggleBtn.innerText = "Show Camera";
        }
    });
}

function animate() {
    requestAnimationFrame(animate);
    if (composer) composer.render();
}

// START
init();
startApp();
