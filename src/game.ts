// @ts-nocheck
// Existing gameplay module; browser systems are separated from typed pure rules.
import { DAILY_GOAL_DEFS, bloodMoonActive, createDailyGoalsState, findDailyGoal, normalizeDailyGoalsState, LEVEL_CAP, xpRequiredForLevel } from './systems/progression';
import { nightCreatureDamage, nightCreatureMaxHp } from './systems/combat';
import { SKILL_DEFS, computeSkillDamage, findSkillDef, getNewlyUnlockedSkill, getUnlockedSkills } from './systems/skills';
import { SETTINGS_CHANGED_EVENT, SETTINGS_CLOSE_EVENT, SETTINGS_OPEN_EVENT, SETTINGS_SYNC_EVENT, loadSettings, normalizeSettings, saveSettings } from './systems/settings';
import { AudioSystem } from './systems/audio';
import { safeGetItem, safeReadJson, safeRemoveItem, safeSetItem, safeWriteJson, saveKeyFor, setStorageWarningHandler } from './systems/storage';
import { getNextMilestone } from './systems/milestones';
import {
  PROFILE_OPEN_EVENT,
  PROFILE_SYNC_EVENT,
  PROFILE_UPDATED_EVENT,
  findPersonalityDef,
  normalizeProfile,
} from './systems/profile';
import {
  CLOUD_SAVE_MIN_INTERVAL_MS,
  CURRENT_SAVE_VERSION,
  downloadSaveJson,
  formatSaveSummary,
  formatSyncStatusLabel,
  isSaveWithinSizeLimit,
  migrateSaveData,
  parseImportedSaveJson,
  resolveSaveSource,
  safeSlotKey,
} from './systems/save';
import { pushOutCircle as collisionPushOutCircle } from './world/collision';
import { resolveWebSocketUrl } from './systems/network';
import {
  MAX_DROPPED_WEAPONS,
  WEAPON_RARITY_COLOR,
  findWeaponDrop,
  formatNormalDropGain,
  formatWeaponStats,
  getWeaponPower,
  rollFarmDrop,
} from './systems/drops';
import {
  MOUNT_DEFS,
  canAffordMount,
  findMountDef,
  formatMountCost,
  getMountDmgBonus,
  getMountHpBonus,
  getMountSpeedBonus,
  isMountId,
  normalizeMountState,
} from './systems/mounts';
import {
  CHUNK_SIZE,
  RIVER_X,
  RIVER_HALF_W,
  CAMPFIRE_POS,
  CABIN_POS,
  SAFE_ZONE_R,
  chunkKey,
  worldToChunk,
  chunkCenter,
  riverCenterX,
  isRiverAt,
  getGroundY,
  getBiomeForCoords,
  chunkHasRiver,
  generateChunkData,
  normalizeWorldDeltas,
  setDeltaEntry,
  getDeltaTimer,
} from './world/chunks';
import {
  BUILDABLES,
  canAffordBuildable,
  findBuildable,
  formatBuildableCost,
  gridToWorld,
  isBuildableId,
  normalizeBuildDeltas,
  snapToBuildGrid,
} from './systems/buildables';
import { BuildWorldRenderer } from './world/building';
import {
  CONVERT_ROWS,
  MARKET_ITEMS,
  MYSTERY_CHEST_EMBER_COST,
  MYSTERY_CHEST_MATS,
  MYSTIC_GEAR_CAP,
  RARITY_SALVAGE,
  applyMarketItemPurchase,
  canAffordCost,
  getActiveDeal,
  getDailyDeals,
  getDiscountedCost,
  getSalvageValue,
  isMarketItemOwned,
  rollMysticGear,
} from './systems/market';
const THREE: any = (window as any).THREE;
    // =========================================================================
    //  WILDBOUND 3D — WebGL Three.js Survival Adventure
    //  Features articulated 3D human heroes (Ranger & Scout), full forest world,
    //  river with swimming 3D fish, 3-stage cabin, day/night cycle & boar boss.
    // =========================================================================

    // ---------- Procedural Web Audio SFX + Forest Ambience ----------
    const AudioSys = new AudioSystem();

    // ---------- Story Chapters ----------
    const STORY_CHAPTERS = {
      1: {
        chapter: 'Chapter 1', speaker: 'Forest Guide', avatar: '🧙‍♂️',
        title: 'Lost in the Whispering Woods',
        text: 'You awake beside a dying campfire with nothing but bare hands. Follow the glowing golden beacon and press F to pick up the Sharp Stone!'
      },
      2: {
        chapter: 'Chapter 2', speaker: 'Forest Guide', avatar: '🧭',
        title: 'Forge a Real Knife',
        text: 'Great! That Sharp Stone is your first tool. Mine rocks or pick berries to reach Level 2, then press U (Craft) to upgrade it into a Real Knife.'
      },
      3: {
        chapter: 'Chapter 3', speaker: 'River Spirit', avatar: '🐟',
        title: 'Hunt by the Shimmering River',
        text: 'Your hunger is growing. Head west to the river, walk near the swimming fish and press F to catch 2 Fish. Press E anytime to eat!'
      },
      4: {
        chapter: 'Chapter 4', speaker: 'Old Woodsman', avatar: '🪓',
        title: 'Craft the Iron Axe & Chop Wood',
        text: 'Now you are ready for bigger work. Gather stones, open Craft (U) to forge the Iron Axe, switch with key 2, and chop pine trees for 12 Wood.'
      },
      5: {
        chapter: 'Chapter 5', speaker: 'Forest Guide', avatar: '🏡',
        title: 'Build Your Forest Cabin',
        text: 'No survivor thrives without shelter. Open Craft (U) and build your 3D cabin in 3 stages (Foundation, Walls, Roof). Near your cabin you get 2x EXP and HP regen!'
      },
      6: {
        chapter: 'Chapter 6', speaker: 'Forest Warden', avatar: '🐗',
        title: 'Defeat the Alpha Forest Boar',
        text: 'The earth trembles! The Alpha Forest Boar has appeared northeast of camp. Forge the Hunter\'s Blade if you can, and defeat the beast!'
      }
    };

    // ---------- Game State ----------
    // Endless streamed world: chunks (40x40u) stream dynamically around the player.
    // Campfire (0,0), cabin (8.5,-6.5), safe zone, and river channel at x=-18 live in Chunk (0,0).
    const loadedChunks = new Map();
    let worldDeltas = {};
    let buildDeltas = {};
    let buildRenderer = null;
    let buildMode = false;
    let buildRemoveMode = false;
    let selectedBuildId = 'wall_wood';
    let buildRot = 0;
    let lastPlayerChunkKey = '';
    let sharedGrassTex = null;
    let sharedWaterMat = null;
    let chunkAssets = null;

    let gameMode = 'login'; // 'login' | 'playing' | 'ended'
    let selectedHero = safeGetItem('wildbound_hero');
    if (selectedHero !== 'ranger' && selectedHero !== 'scout') selectedHero = 'ranger';
    let endlessMode = false;
    let timeOfDay = 0.22; // 0..1 (0.22 = morning). Cycle: Morning ~12m, Day ~10m, Dusk ~2m, Night ~1.5m
    let dayNumber = 1;
    let elapsedTime = 0;
    let flareField = null;
    let bloodMoonAnnouncedDay = 0;
    let forcedBloodMoonDay = 0;
    let adminBannerTimer = 0;
    let startingAdventure = false;
    let pendingSalvageKey = '';
    let pendingSalvageTimer = 0;

    function showAdminBanner(text, durationMs = 7000) {
      let el = document.getElementById('adminBanner');
      if (!el) {
        el = document.createElement('div');
        el.id = 'adminBanner';
        document.body.appendChild(el);
      }
      el.textContent = text;
      el.style.display = 'block';
      if (adminBannerTimer) clearTimeout(adminBannerTimer);
      adminBannerTimer = setTimeout(() => {
        if (el) el.style.display = 'none';
      }, durationMs);
    }
    setStorageWarningHandler((_kind, msg) => {
      showAdminBanner(msg, 8500);
    });

    let player = null;
    function resetPlayerData() {
      const savedProfile = normalizeProfile(safeReadJson('wildbound_profile', null), selectedHero);
      const savedName = safeGetItem('wildbound_name') || savedProfile.name || '';
      const nameInput = document.getElementById('playerNameInput');
      const heroName = (nameInput && nameInput.value.trim()) || savedName || (selectedHero === 'scout' ? 'Scout' : 'Ranger');
      player = {
        name: heroName,
        personality: savedProfile.personality || 'brave',
        bio: savedProfile.bio || '',
        x: 0, z: 3.4, rotY: Math.PI,
        hp: 100, maxHp: 100,
        hunger: 100, maxHunger: 100,
        exp: 0, nextExp: 40, level: 1,
        wood: 0, stone: 0, food: 1,
        knifeTier: 0, // 0=hands, 1=sharp stone, 2=real knife, 3=hunters blade
        hasAxe: false,
        activeTool: 1, // 1=knife, 2=axe
        cabinStage: 0, // 0..3
        hasCabinBed: false,
        bedCooldown: 0,
        chapter: 1,
        fishCaught: 0,
        woodChopped: 0,
        swingTimer: 0,
        swingCooldown: 0,
        hurtFlash: 0,
        walkCycle: 0,
        speed: 0,
        inCabinBuff: false,
        storyShown: {},
        // Movement & stances
        y: 0, vy: 0, grounded: true,
        stance: 'stand',      // 'stand' | 'sit' | 'lie'
        crawling: false,
        sleepTimer: 0,
        sleeping: false,
        zzzTimer: 0,
        bunnyHop: false,
        bunnyChain: 0,
        bossTier: 0,
        swordTier: 0, gearVitality: false, gearWard: false, swiftBoots: false,
        // Cooking, buffs, currency, salvage & milestone perks
        embers: 0, fangs: 0, silk: 0,
        cookedFish: 0, berryTonic: 0,
        buffRegenTimer: 0, buffSpeedTimer: 0,
        perks: { damage: 0, speed: 0, regen: 0 },
        perksClaimed: { 25: false, 50: false, 75: false },
        mysticGear: [],
        droppedWeapons: [],
        equippedWeapon: null,
        ownedMounts: [],
        activeMount: null,
        mounted: false,
        dailyClaimed: { day: 0, ids: [] },
        flares: 0,
        dailyGoals: { day: 0, progress: { wood: 0, kills: 0, fish: 0 }, claimed: [] },
        swimming: false,
        splashTimer: 0
      };
    }
    resetPlayerData();

    // ---------- Input State ----------
    const keys = {};
    let joyPointerId = null;
    let joyX = 0;
    let joyZ = 0;
    let joyMag = 0;
    const JOY_DEADZONE = 0.12;
    const JOY_SPRINT_THRESHOLD = 0.85;
    let isOrbitDragging = false;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let camYaw = 0.0;        // Orbit angle around player
    let camTargetYaw = 0.0;
    let camDist = 11.5;
const CAM_MIN_DIST = 0.0;
const CAM_MAX_DIST = 26.0;
const CAM_FIRST_PERSON_THRESHOLD = 1.35;
const CAM_PRESETS = [
  { name: 'Third-Person POV', dist: 11.5, pitch: 0.52 },
  { name: 'Over-the-Shoulder', dist: 4.2, pitch: 0.24 },
  { name: 'First-Person POV', dist: 0.0, pitch: 0.0 },
];
let camPresetIdx = 0;
let isFirstPerson = false;
    let camCurrentDist = 11.5;
    let camPitch = 0.52;
    let screenShake = 0;
    let hitStopTimer = 0;
    let dustTimer = 0;
    let _lastBiomeId = '';
    let gameSettings = loadSettings();
    let cameraSensitivity = gameSettings.cameraSensitivity;
    AudioSys.muted = gameSettings.muted;

    // Stance & jump input timing (performance.now() milliseconds)
    const CTRL_JUMP_WINDOW_MS = 240;
    const SIT_TAP_DELAY = 0.16; // seconds to wait for Space before a lone Left Ctrl toggles sit
    let lastSpaceDown = -9999;
    let lastCtrlDown = -9999;
    let lastJumpStart = -9999;
    let pendingSitTimer = 0;
    let pendingPerkMilestones = [];

    // ---------- In-game tutorial state (shown on start, skippable, remembered) ----------
    const TUTORIAL_STEPS = [
      { id: 'move',   keys: 'WASD',             text: 'Move around the forest' },
      { id: 'drag',   keys: 'Hold + Drag Mouse', text: 'Hold the mouse button and drag to look around. Scroll to zoom in & out.' },
      { id: 'jump',   keys: 'Space',            text: 'Hit Space to jump!' },
      { id: 'sit',    keys: 'Left Ctrl',        text: 'Press Left Ctrl to sit down and rest (+HP). Press it again to stand up.' },
      { id: 'lie',    keys: 'V',                text: 'Press V to lie down — while lying, WASD crawls and staying still falls asleep.' },
      { id: 'swim',   keys: 'River West',       text: 'Walk west into the river and swim! Paddle with WASD, press F by a fish to catch it.' },
      { id: 'bunny',  keys: 'Space + L-Ctrl',   text: 'Press Space + Left Ctrl together to bunny hop — keep holding Space to chain hops!' },
      { id: 'action', keys: 'F',                text: 'Press F (or click) to chop trees, mine stone & pick up items.' },
      { id: 'craft',  keys: 'U',                text: 'Press U to craft tools and build your cabin.' }
    ];
    const tutorialDone = {};
    TUTORIAL_STEPS.forEach(st => { tutorialDone[st.id] = false; });
    let tutorialActive = false;
    let tutorialStepShown = -1;
    let tutorialDragged = false;
    let saveTimer = 0;
    let minimapTimer = 0;
    let mapTimer = 0;

    // ---------- Three.js Scene Setup ----------
    const container = document.getElementById('gameContainer');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1f1c);
    scene.fog = new THREE.FogExp2(0x0d2320, 0.0155);

    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.2, 180);
    camera.position.set(0, 6, 12);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      if (typeof document === 'undefined') return;
      let banner = document.getElementById('webglLostBanner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'webglLostBanner';
        banner.setAttribute('role', 'alert');
        banner.style.cssText = 'position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;background:rgba(13,21,18,0.92);color:#f3f1ea;font-family:system-ui,sans-serif;text-align:center;padding:24px;';
        banner.innerHTML = '<div style="max-width:340px;background:#14161A;border:1px solid rgba(227,185,89,0.4);border-radius:16px;padding:20px;"><div style="color:#e3b959;font-weight:700;margin-bottom:6px;">Graphics context paused</div><div style="font-size:13px;color:#a7b8ad;">Restoring 3D view automatically…</div></div>';
        document.body.appendChild(banner);
      }
      banner.style.display = 'flex';
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      const banner = document.getElementById('webglLostBanner');
      if (banner) banner.style.display = 'none';
    });

    // Lights
    const hemiLight = new THREE.HemisphereLight(0xaad4ff, 0x1b3322, 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1cc, 1.35);
    sunLight.position.set(22, 34, 18);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 95;
    const sd = 34;
    sunLight.shadow.camera.left = -sd;
    sunLight.shadow.camera.right = sd;
    sunLight.shadow.camera.top = sd;
    sunLight.shadow.camera.bottom = -sd;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const campfireLight = new THREE.PointLight(0xff8c2b, 2.8, 18, 1.6);
    campfireLight.position.set(CAMPFIRE_POS.x, 1.3, CAMPFIRE_POS.z);
    campfireLight.castShadow = false;
    scene.add(campfireLight);

    // Subtle front fill light so hero's face is always readable during login showcase
    const faceFill = new THREE.PointLight(0xffe9c6, 1.15, 9, 1.4);
    faceFill.position.set(1.2, 2.2, 5.8);
    scene.add(faceFill);

    const playerLantern = new THREE.PointLight(0xffd28a, 0.0, 14, 1.5);
    scene.add(playerLantern);

    function syncMuteIcons() {
      const onEl = document.getElementById('iconSoundOn');
      const offEl = document.getElementById('iconSoundOff');
      if (onEl) onEl.classList.toggle('hidden', AudioSys.muted);
      if (offEl) offEl.classList.toggle('hidden', !AudioSys.muted);
    }

    function applyGameSettings(next) {
      gameSettings = normalizeSettings(next);
      cameraSensitivity = gameSettings.cameraSensitivity;
      if (typeof camDist === 'number') {
        const wantFirst = gameSettings.cameraView === 'first';
        if (wantFirst && camDist >= CAM_FIRST_PERSON_THRESHOLD) {
          camDist = 0; camPitch = 0; camPresetIdx = 2;
        } else if (!wantFirst && camDist < CAM_FIRST_PERSON_THRESHOLD) {
          camDist = 11.5; camPitch = 0.52; camPresetIdx = 0;
        }
      }
      AudioSys.setMuted(gameSettings.muted);
      AudioSys.setAmbienceEnabled(gameSettings.ambience !== false);
      syncMuteIcons();
      const isLow = gameSettings.quality === 'low';
      if (buildRenderer) buildRenderer.setLowQuality(isLow);
      renderer.setPixelRatio(isLow ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isLow;
      sunLight.castShadow = !isLow;
      if (scene.fog) scene.fog.density = isLow ? 0.018 : 0.010;
      renderer.shadowMap.needsUpdate = true;
      renderer.setSize(window.innerWidth, window.innerHeight);
      if (chunkAssets && player) updateChunkStreaming(true);
    }

    function isModalHidden(id) {
      const el = document.getElementById(id);
      return !el || el.classList.contains('hidden');
    }

    applyGameSettings(gameSettings);
    window.addEventListener(SETTINGS_CHANGED_EVENT, e => {
      if (e && e.detail) applyGameSettings(e.detail);
    });

    const cabinLight = new THREE.PointLight(0xffb454, 0.0, 16, 1.5);
    cabinLight.position.set(CABIN_POS.x, 2.2, CABIN_POS.z + 2.2);
    scene.add(cabinLight);

    // ---------- Procedural Canvas Textures ----------
    function makeGrassTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#25472b';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 1800; i++) {
        const x = Math.random() * 256, y = Math.random() * 256;
        g.fillStyle = Math.random() > 0.5 ? 'rgba(62,112,56,0.35)' : 'rgba(22,46,24,0.35)';
        g.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 4);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(14, 14);
      return tex;
    }

    let fleeceTextureCache = null;
    function makeFleeceTexture() {
      if (fleeceTextureCache) return fleeceTextureCache;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 128, 128);
      // Fine broken fibres add a soft fabric read without changing the game's palette.
      for (let i = 0; i < 1500; i++) {
        const x = Math.random() * 128, y = Math.random() * 128;
        g.strokeStyle = Math.random() > 0.5 ? 'rgba(40,60,82,0.075)' : 'rgba(255,255,255,0.12)';
        g.lineWidth = 0.35 + Math.random() * 0.55;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 2.2, y + 1 + Math.random() * 2.4); g.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1.5, 2.2);
      fleeceTextureCache = tex;
      return fleeceTextureCache;
    }

    let knitTextureCache = null;
    function makeKnitTexture() {
      if (knitTextureCache) return knitTextureCache;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#4e3527';
      g.fillRect(0, 0, 128, 128);
      for (let x = 0; x < 128; x += 8) {
        g.fillStyle = '#684835';
        g.fillRect(x, 0, 4, 128);
        g.fillStyle = '#382419';
        g.fillRect(x + 5, 0, 2, 128);
        for (let y = (x % 16 === 0 ? 0 : 4); y < 128; y += 8) {
          g.fillStyle = 'rgba(255,224,194,0.14)';
          g.fillRect(x + 1, y, 2, 4);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 2);
      tex.colorSpace = THREE.SRGBColorSpace;
      knitTextureCache = tex;
      return tex;
    }

    let canvasWeaveCache = null;
    function makeCanvasWeaveTexture() {
      if (canvasWeaveCache) return canvasWeaveCache;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 4) {
        g.fillStyle = y % 8 === 0 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
        g.fillRect(0, y, 128, 2);
      }
      for (let x = 0; x < 128; x += 4) {
        g.fillStyle = 'rgba(0,0,0,0.035)';
        g.fillRect(x, 0, 1, 128);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      canvasWeaveCache = tex;
      return tex;
    }

    let hairTextureCache = null;
    function makeHairTexture() {
      if (hairTextureCache) return hairTextureCache;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#5a3c28';
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 90; i++) {
        const y = Math.random() * 128;
        g.strokeStyle = i % 3 === 0 ? 'rgba(155,112,78,0.28)' : 'rgba(34,20,12,0.34)';
        g.lineWidth = 0.9 + Math.random() * 1.4;
        g.beginPath(); g.moveTo(0, y); g.lineTo(128, y + (Math.random() - 0.5) * 4); g.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      tex.colorSpace = THREE.SRGBColorSpace;
      hairTextureCache = tex;
      return tex;
    }

    function makeFaceTexture(isFemale) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      // Clean warm healthy skin base (no distorted equirectangular eyes/brows/mouth!)
      g.fillStyle = isFemale ? '#f0c9ad' : '#e1b492';
      g.fillRect(0, 0, 256, 256);

      // Soft warm forehead/crown & chin gradient for natural depth
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, isFemale ? 'rgba(205,152,120,0.14)' : 'rgba(175,120,88,0.14)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0)');
      grad.addColorStop(1, isFemale ? 'rgba(155,108,82,0.18)' : 'rgba(120,82,58,0.22)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);

      // Subtle warm jaw definition for both stylized young heroes
      const jaw = g.createRadialGradient(128, 208, 12, 128, 204, 62);
      jaw.addColorStop(0, isFemale ? 'rgba(115, 76, 54, 0.10)' : 'rgba(72, 46, 30, 0.18)');
      jaw.addColorStop(0.7, isFemale ? 'rgba(115, 76, 54, 0.04)' : 'rgba(72, 46, 30, 0.08)');
      jaw.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = jaw;
      g.fillRect(58, 158, 140, 90);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    const matStd = (color, roughness = 0.85, metalness = 0.05) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness });

    // Shared soft contact shadow blob (grounds heroes & mounts even in low-end mode)
    let _contactShadowTex = null;
    let _contactShadowMat = null;
    let _contactShadowGeo = null;
    function makeContactShadow(rx = 0.65, rz = 0.65, opacity = 0.42) {
      if (!_contactShadowTex) {
        const c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        const g = c.getContext('2d');
        const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
        grad.addColorStop(0, 'rgba(0,0,0,0.55)');
        grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        _contactShadowTex = new THREE.CanvasTexture(c);
        _contactShadowGeo = new THREE.PlaneGeometry(2, 2);
        _contactShadowGeo.rotateX(-Math.PI / 2);
        _contactShadowMat = new THREE.MeshBasicMaterial({
          map: _contactShadowTex, transparent: true, opacity, depthWrite: false
        });
      }
      const m = new THREE.Mesh(_contactShadowGeo, _contactShadowMat);
      m.position.y = 0.025;
      m.scale.set(rx, 1, rz);
      return m;
    }

    // Shared scratch math objects (eliminates GC spikes inside hot loops)
    const _projVec = new THREE.Vector3();
    const _lookTargetVec = new THREE.Vector3();
const _camTargetVec = new THREE.Vector3();
    const _nightCol = new THREE.Color(0x0b1a20);
    const _morningCol = new THREE.Color(0x8bbcd0);
    const _dayCol = new THREE.Color(0x7cb8cf);
    const _bloodCol = new THREE.Color(0x651b27);
    const _skyCol = new THREE.Color();
    const _burstGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const _burstMats = new Map();
    function getBurstMat(color) {
      let m = _burstMats.get(color);
      if (!m) { m = new THREE.MeshBasicMaterial({ color }); _burstMats.set(color, m); }
      return m;
    }
    function disposeObject3D(obj) {
      if (!obj) return;
      const sharedMats = new Set(_burstMats.values());
      obj.traverse(child => {
        if (child.geometry && child.geometry !== _contactShadowGeo && child.geometry !== _burstGeo && !child.userData?.sharedGeo) {
          child.geometry.dispose();
        }
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach(mat => {
            if (mat && mat !== _contactShadowMat && !sharedMats.has(mat) && !child.userData?.sharedMat) {
              mat.dispose();
            }
          });
        }
      });
    }

    // ---------- Build 3D Articulated Human Character ----------
    function createHumanCharacter(type) {
      const isFemale = type === 'scout';
      const root = new THREE.Group();

      // Joint hierarchy
      const hips = new THREE.Group();
      hips.position.y = 0.96;
      root.add(hips);

      const torso = new THREE.Group();
      torso.position.y = 0.08;
      hips.add(torso);

      const skinMat = matStd(isFemale ? 0xf0c9ad : 0xe1b492, 0.58, 0.02);
      const pantsMat = matStd(isFemale ? 0x333f4e : 0x777a7d, 0.92, 0.01);
      const bootMat = matStd(isFemale ? 0x5c3a24 : 0x30343a, 0.78, 0.04);
      const leatherMat = matStd(0x4a2b18, 0.62, 0.10);
      const metalMat = matStd(0xc9a246, 0.34, 0.84);

      const castShadow = m => { m.castShadow = true; m.receiveShadow = true; return m; };

      // Pelvis / Belt area
      const pelvis = castShadow(new THREE.Mesh(
        new THREE.SphereGeometry(1, 20, 14), pantsMat
      ));
      pelvis.scale.set(isFemale ? 0.205 : 0.22, 0.105, isFemale ? 0.132 : 0.14);
      pelvis.position.y = 0.0;
      hips.add(pelvis);

      const belt = castShadow(new THREE.Mesh(
        new THREE.CylinderGeometry(isFemale ? 0.21 : 0.22, isFemale ? 0.218 : 0.23, 0.055, 24),
        leatherMat
      ));
      belt.scale.z = isFemale ? 0.64 : 0.62;
      belt.position.y = 0.06;
      hips.add(belt);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.065, 0.028), metalMat);
      buckle.position.set(0, 0.06, isFemale ? 0.14 : 0.14);
      hips.add(buckle);

      // Upper torso (Shirt + Olive Trucker Jacket / Blue Fleece Jacket)
      const shirtMat = matStd(isFemale ? 0xeee6d8 : 0xcfc9b4, 0.84, 0.02);
      const vestMat = isFemale
        ? new THREE.MeshStandardMaterial({ color: 0x556444, map: makeCanvasWeaveTexture(), roughness: 0.92, metalness: 0.02 })
        : new THREE.MeshStandardMaterial({ color: 0x426c98, map: makeFleeceTexture(), roughness: 0.97, metalness: 0.01 });

      // Secondary-motion pivots returned on the hero rig
      let scarfTailPivot = null;
      let cloakPivot = null;
      let hairPivot = null;
      const eyeGroups = [];

      const chestW = isFemale ? 0.43 : 0.46;
      const chestH = 0.56;
      const chestD = isFemale ? 0.255 : 0.27;
      const chestGeometry = isFemale
        ? new THREE.LatheGeometry([
          new THREE.Vector2(0.184, -0.27), new THREE.Vector2(0.194, -0.18),
          new THREE.Vector2(0.206, -0.05), new THREE.Vector2(0.222, 0.09),
          new THREE.Vector2(0.212, 0.21), new THREE.Vector2(0.165, 0.28),
          new THREE.Vector2(0.106, 0.30)
        ], 24)
        : new THREE.LatheGeometry([
          new THREE.Vector2(0.14, -0.28), new THREE.Vector2(0.19, -0.23),
          new THREE.Vector2(0.22, -0.12), new THREE.Vector2(0.235, 0.05),
          new THREE.Vector2(0.22, 0.2), new THREE.Vector2(0.17, 0.28),
          new THREE.Vector2(0.11, 0.3)
        ], 24);
      const chest = castShadow(new THREE.Mesh(chestGeometry, vestMat));
      chest.scale.z = isFemale ? 0.70 : 0.7;
      chest.position.y = 0.3;
      torso.add(chest);

      if (!isFemale) {
        // Hood and raised fleece collar sit behind the neck without affecting head motion.
        const hood = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), vestMat));
        hood.scale.set(1.12, 0.82, 0.72);
        hood.position.set(0, 0.55, -0.09);
        torso.add(hood);
        const collar = castShadow(new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 12, 24), matStd(0x527da8, 0.98, 0)));
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 0.57, 0.005);
        torso.add(collar);

        // Front zipper, pull and two simple fleece pockets.
        const zip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.43, 0.012), matStd(0x242e38, 0.55, 0.12));
        zip.position.set(0, 0.31, 0.17);
        torso.add(zip);
        const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.045, 0.016), metalMat);
        zipPull.position.set(0, 0.48, 0.18);
        torso.add(zipPull);
        [-1, 1].forEach(side => {
          const pocket = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.095, 0.018), matStd(0x365d86, 0.98, 0)));
          pocket.position.set(side * 0.105, 0.12, 0.164);
          torso.add(pocket);
        });

        // Straight blue fleece waist hem closes jacket-to-belt seam cleanly
        const rWaistHem = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.194, 0.200, 0.088, 24), vestMat));
        rWaistHem.scale.z = 0.70;
        rWaistHem.position.set(0, 0.028, 0.002);
        torso.add(rWaistHem);

        // Sculpted survival backpack + rolled amber bedroll (high readability from chase camera)
        const packMat = matStd(0x3b352c, 0.92, 0.04);
        const pack = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.13), packMat));
        pack.position.set(0, 0.31, -0.21);
        torso.add(pack);
        const packFlap = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 12, 1, false, 0, Math.PI), matStd(0x52483b, 0.9, 0.04)));
        packFlap.rotation.z = Math.PI / 2;
        packFlap.rotation.y = Math.PI / 2;
        packFlap.position.set(0, 0.47, -0.205);
        torso.add(packFlap);
        const bedroll = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.32, 10), matStd(0xd8a84a, 0.85, 0.04)));
        bedroll.rotation.z = Math.PI / 2;
        bedroll.position.set(0, 0.11, -0.22);
        torso.add(bedroll);
        [-1, 1].forEach(side => {
          const strap = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.38, 0.02), leatherMat);
          strap.position.set(side * 0.11, 0.34, 0.145);
          torso.add(strap);
        });
      } else {
        // Scout (matches user's exact reference render): open olive-green trucker jacket with
        // dark brown corduroy collar, epaulettes, twin brass-button flap pockets, cream button-up
        // shirt, deep forest-green tie, chunky rib-knit brown scarf (single broad tail on left
        // chest / +X), angled leather cross-hip strap & structured left-hip satchel pouch.
        const inner = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.44, 0.022), shirtMat);
        inner.position.set(0, 0.30, 0.146);
        torso.add(inner);
        // Subtle cream shirt placket buttons
        const shirtBtnMat = matStd(0xd8ceb8, 0.55, 0.10);
        for (let bi = 0; bi < 4; bi++) {
          const sb = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 6, 6), shirtBtnMat);
          sb.position.set(0, 0.14 + bi * 0.068, 0.159);
          torso.add(sb);
        }
        // Deep forest-green matte necktie tucked neatly beneath the knit scarf
        const tieMat = matStd(0x1e4732, 0.78, 0.04);
        const tieBody = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.22, 0.016), tieMat);
        tieBody.position.set(0, 0.37, 0.160);
        const tieTip = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.030, 0.016), tieMat);
        tieTip.rotation.z = Math.PI / 4;
        tieTip.position.set(0, 0.258, 0.160);
        torso.add(tieBody, tieTip);

        // Open olive jacket front panels, brass buttons, chest flap pockets & shoulder epaulettes
        const lapelMat = matStd(0x4a593b, 0.90, 0.02);
        const flapMat = matStd(0x5e6f4a, 0.88, 0.02);
        const brassMat = matStd(0xc29b45, 0.32, 0.82);
        const cordCollarMat = matStd(0x4e3222, 0.94, 0.02);
        // Dark brown corduroy/suede collar peeks neatly under the scarf + pointed shoulder collar wings
        const jacketCollar = castShadow(new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.036, 10, 24), cordCollarMat));
        jacketCollar.rotation.x = Math.PI / 2;
        jacketCollar.scale.set(1.06, 0.86, 0.94);
        jacketCollar.position.set(0, 0.542, 0.014);
        torso.add(jacketCollar);
        [-1, 1].forEach(side => {
          const collarWing = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.022, 0.072), cordCollarMat));
          collarWing.position.set(side * 0.118, 0.526, 0.105);
          collarWing.rotation.set(0.32, side * 0.35, -side * 0.34);
          torso.add(collarWing);
        });

        [-1, 1].forEach(side => {
          const panel = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.46, 0.028), lapelMat));
          panel.position.set(side * 0.092, 0.30, 0.149);
          torso.add(panel);
          // Front edge brass shank buttons down character's left side (+X)
          if (side === 1) {
            for (let ji = 0; ji < 4; ji++) {
              const jBtn = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 8), brassMat);
              jBtn.position.set(0.072, 0.14 + ji * 0.095, 0.166);
              torso.add(jBtn);
            }
          }
          // Chest flap pocket with antique brass snap button & tailored vertical yoke seam
          const pkt = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.070, 0.018), lapelMat));
          pkt.position.set(side * 0.132, 0.36, 0.149);
          const pktFlap = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.024, 0.022), flapMat);
          pktFlap.position.set(side * 0.132, 0.394, 0.152);
          const btn = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 8), brassMat);
          btn.position.set(side * 0.132, 0.388, 0.166);
          const yokeSeam = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.34, 0.012), matStd(0x3a472e, 0.96, 0));
          yokeSeam.position.set(side * 0.138, 0.21, 0.147);
          torso.add(pkt, pktFlap, btn, yokeSeam);
          // Shoulder epaulette tab with tiny brass button
          const ep = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.018, 0.044), flapMat));
          ep.position.set(side * 0.165, 0.560, 0.0);
          ep.rotation.z = -side * 0.22;
          const epBtn = new THREE.Mesh(new THREE.SphereGeometry(0.007, 6, 6), brassMat);
          epBtn.position.set(side * 0.145, 0.572, 0.0);
          torso.add(ep, epBtn);
        });

        // Chunky rib-knit chocolate-brown scarf wrapped loosely twice around neck
        const scarfMat = new THREE.MeshStandardMaterial({
          color: 0xffffff, map: makeKnitTexture(), roughness: 0.96, metalness: 0.01
        });
        const scarfTailTex = makeKnitTexture().clone();
        scarfTailTex.needsUpdate = true;
        scarfTailTex.repeat.set(1.0, 1.0);
        const scarfTailMat = new THREE.MeshStandardMaterial({
          color: 0xffffff, map: scarfTailTex, roughness: 0.96, metalness: 0.01
        });
        const scarf = castShadow(new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.056, 12, 26), scarfMat));
        scarf.rotation.x = Math.PI / 2 + 0.06;
        scarf.scale.set(1.06, 0.92, 1.0);
        scarf.position.set(0, 0.575, 0.01);
        const scarfWrap2 = castShadow(new THREE.Mesh(new THREE.TorusGeometry(0.136, 0.044, 10, 24), scarfMat));
        scarfWrap2.rotation.x = Math.PI / 2 - 0.08;
        scarfWrap2.scale.set(1.04, 0.90, 1.0);
        scarfWrap2.position.set(0, 0.618, 0.008);
        torso.add(scarf, scarfWrap2);

        // Single broad ribbed scarf tail draping straight down over character's left chest (+X / viewer's right)
        scarfTailPivot = new THREE.Group();
        scarfTailPivot.position.set(0.088, 0.562, 0.172);
        const scarfTail = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.315, 0.034), scarfTailMat));
        scarfTail.position.set(0, -0.160, 0.0);
        const scarfHem = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.022, 0.036), matStd(0x3f291d, 0.98, 0));
        scarfHem.position.set(0, -0.316, 0.0);
        scarfTailPivot.add(scarfTail, scarfHem);
        scarfTailPivot.rotation.x = 0.0;
        torso.add(scarfTailPivot);

        // Straight fitted olive trucker waist hem closes torso-to-belt seam seamlessly (zero wasp pinch)
        const waistHem = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.194, 0.198, 0.088, 24), lapelMat));
        waistHem.scale.z = 0.72;
        waistHem.position.set(0, 0.028, 0.004);
        torso.add(waistHem);

        // Angled brown leather cross-hip strap descending from right waist (-X) to structured left-hip pouch (+X)
        const strapCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.185, 0.055, 0.075),
          new THREE.Vector3(-0.04, 0.025, 0.148),
          new THREE.Vector3(0.115, -0.020, 0.132),
          new THREE.Vector3(0.215, -0.035, 0.045),
        ]);
        hips.add(castShadow(new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 16, 0.018, 6, false), leatherMat)));
        // Structured brown leather hip satchel/pouch with flap & brass clasp on character's left hip (+X)
        const pouchGrp = new THREE.Group();
        pouchGrp.position.set(0.232, -0.035, 0.025);
        pouchGrp.rotation.z = 0.08;
        const pouchBody = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.145, 0.118), leatherMat));
        const pouchFlap = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.068, 0.124), matStd(0x5a3520, 0.65, 0.08)));
        pouchFlap.position.set(0.002, 0.040, 0);
        const pouchClasp = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.016), brassMat);
        pouchClasp.position.set(0.048, 0.010, 0);
        pouchGrp.add(pouchBody, pouchFlap, pouchClasp);
        hips.add(pouchGrp);
      }

      // Neck & Head (sculpted LatheGeometry contour + crisp 3D facial features — zero UV stretching)
      const neck = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(isFemale ? 0.056 : 0.066, isFemale ? 0.066 : 0.076, 0.14, 18), skinMat));
      neck.position.y = 0.62;
      torso.add(neck);

      const head = new THREE.Group();
      head.position.y = 0.78;
      torso.add(head);

      const headProfile = isFemale
        ? [
          new THREE.Vector2(0.001, -0.155), new THREE.Vector2(0.048, -0.146),
          new THREE.Vector2(0.095, -0.116), new THREE.Vector2(0.128, -0.068),
          new THREE.Vector2(0.146, -0.014), new THREE.Vector2(0.152, 0.042),
          new THREE.Vector2(0.146, 0.098), new THREE.Vector2(0.120, 0.140),
          new THREE.Vector2(0.072, 0.162), new THREE.Vector2(0.001, 0.168)
        ]
        : [
          new THREE.Vector2(0.001, -0.160), new THREE.Vector2(0.062, -0.150),
          new THREE.Vector2(0.114, -0.118), new THREE.Vector2(0.140, -0.068),
          new THREE.Vector2(0.152, -0.010), new THREE.Vector2(0.156, 0.046),
          new THREE.Vector2(0.148, 0.104), new THREE.Vector2(0.122, 0.146),
          new THREE.Vector2(0.074, 0.168), new THREE.Vector2(0.001, 0.174)
        ];
      const headSx = 1.02;
      const headSz = isFemale ? 0.96 : 0.98;
      function headRadiusAt(y) {
        for (let i = 0; i < headProfile.length - 1; i++) {
          const a = headProfile[i], b = headProfile[i + 1];
          if (y >= a.y && y <= b.y) {
            const t = (y - a.y) / Math.max(1e-5, b.y - a.y);
            return a.x + (b.x - a.x) * t;
          }
        }
        return 0.15;
      }
      function headZAt(x, y) {
        const r = headRadiusAt(y);
        const nx = x / (r * headSx);
        return Math.sqrt(Math.max(0.05, 1 - nx * nx)) * r * headSz;
      }

      const faceTex = makeFaceTexture(isFemale);
      const headMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.62, metalness: 0.01 });
      const headGeo = new THREE.LatheGeometry(headProfile, 32);
      const headMesh = castShadow(new THREE.Mesh(headGeo, headMat));
      headMesh.scale.set(headSx, 1.0, headSz);
      head.add(headMesh);

      // Small sculpted ears on the sides of the head
      [-1, 1].forEach(side => {
        const ear = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), skinMat));
        ear.scale.set(0.55, 1.08, 0.78);
        ear.position.set(side * (isFemale ? 0.15 : 0.156), 0.005, -0.012);
        head.add(ear);
      });

      // Helper to place a curved facial group flush with the sculpted face surface
      function placeOnFace(obj, x, y, offset = 0.002) {
        const z = headZAt(x, y);
        obj.position.set(x, y, z + offset);
        obj.rotation.y = Math.atan2(x, z) * 0.92;
        head.add(obj);
      }

      // Expressive layered 3D eyes (natural inter-eye spacing, blinkable, zero UV wrap distortion!)
      const eyeX = isFemale ? 0.054 : 0.054;
      const eyeY = isFemale ? 0.020 : 0.024;
      const scleraMat = new THREE.MeshBasicMaterial({ color: 0xfaf7f2 });
      const irisMat = new THREE.MeshBasicMaterial({ color: isFemale ? 0x2d9cb5 : 0x4b3321 });
      const irisRimMat = new THREE.MeshBasicMaterial({ color: isFemale ? 0x6cd8ec : 0x7c5334 });
      const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0f1419 });
      const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const lashMat = matStd(isFemale ? 0x231914 : 0x221712, 0.52, 0.02);
      const browMat = matStd(isFemale ? 0x3b261b : 0x281b14, 0.62, 0.01);

      [-1, 1].forEach(side => {
        const eyeGrp = new THREE.Group();
        // Almond sclera (bright aqua-teal eyes for Scout matching reference!)
        const sclera = new THREE.Mesh(new THREE.CircleGeometry(1, 24), scleraMat);
        sclera.scale.set(isFemale ? 0.029 : 0.027, isFemale ? 0.019 : 0.017, 1);
        eyeGrp.add(sclera);
        // Luminous iris + aqua lower crescent highlight
        const iris = new THREE.Mesh(new THREE.CircleGeometry(isFemale ? 0.0165 : 0.0145, 22), irisMat);
        iris.position.set(-side * 0.001, -0.001, 0.0015);
        eyeGrp.add(iris);
        const irisGlow = new THREE.Mesh(new THREE.CircleGeometry(isFemale ? 0.0125 : 0.0105, 18), irisRimMat);
        irisGlow.scale.set(1, 0.54, 1);
        irisGlow.position.set(-side * 0.001, -0.0055, 0.002);
        eyeGrp.add(irisGlow);
        // Deep pupil
        const pupil = new THREE.Mesh(new THREE.CircleGeometry(isFemale ? 0.0092 : 0.0085, 18), pupilMat);
        pupil.position.set(-side * 0.001, 0.0, 0.0028);
        eyeGrp.add(pupil);
        // Crisp dual specular catchlights
        const glint1 = new THREE.Mesh(new THREE.CircleGeometry(isFemale ? 0.0046 : 0.004, 10), glintMat);
        glint1.position.set(0.0052, 0.0062, 0.004);
        const glint2 = new THREE.Mesh(new THREE.CircleGeometry(isFemale ? 0.0022 : 0.0018, 8), glintMat);
        glint2.position.set(-0.0054, -0.0046, 0.004);
        eyeGrp.add(glint1, glint2);
        // Clean natural upper lash line
        const lashCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-side * (isFemale ? 0.028 : 0.026), -0.001, 0.003),
          new THREE.Vector3(0, isFemale ? 0.0175 : 0.015, 0.005),
          new THREE.Vector3(side * (isFemale ? 0.030 : 0.028), isFemale ? 0.002 : 0.002, 0.002),
        ]);
        const lash = new THREE.Mesh(new THREE.TubeGeometry(lashCurve, 14, isFemale ? 0.0034 : 0.0032, 6, false), lashMat);
        eyeGrp.add(lash);
        placeOnFace(eyeGrp, side * eyeX, eyeY, 0.001);
        eyeGroups.push(eyeGrp);

        // Thick straight-slightly-arched dark brown eyebrows matching reference
        const browGrp = new THREE.Group();
        const browCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-side * 0.030, isFemale ? 0.000 : -0.001, 0.002),
          new THREE.Vector3(side * 0.002, isFemale ? 0.0065 : 0.006, 0.004),
          new THREE.Vector3(side * 0.032, isFemale ? -0.0015 : -0.002, 0.001),
        ]);
        const brow = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 12, isFemale ? 0.0068 : 0.0056, 6, false), browMat);
        browGrp.add(brow);
        placeOnFace(browGrp, side * (isFemale ? 0.054 : 0.054), isFemale ? 0.056 : 0.058, 0.0028);
      });

      // Very soft natural cheek warmth (subtle, no visible oval patches)
      if (isFemale) {
        const blushMat = new THREE.MeshBasicMaterial({ color: 0xe28d7b, transparent: true, opacity: 0.07, depthWrite: false });
        [-1, 1].forEach(side => {
          const blush = new THREE.Mesh(new THREE.CircleGeometry(0.032, 16), blushMat);
          blush.scale.set(1.25, 0.72, 1);
          placeOnFace(blush, side * 0.082, -0.022, 0.0012);
        });
      }

      // Defined straight nose (subtle bridge + rounded tip blended cleanly into skin)
      const noseGrp = new THREE.Group();
      const noseBridge = new THREE.Mesh(new THREE.CylinderGeometry(isFemale ? 0.0085 : 0.0095, isFemale ? 0.012 : 0.013, isFemale ? 0.040 : 0.042, 10), skinMat);
      noseBridge.rotation.x = -0.21;
      noseBridge.position.set(0, 0.008, 0.0025);
      const noseTip = new THREE.Mesh(new THREE.SphereGeometry(isFemale ? 0.013 : 0.014, 12, 10), matStd(isFemale ? 0xdca987 : 0xd3a07c, 0.62, 0.01));
      noseTip.scale.set(1.12, 0.82, 0.95);
      noseTip.position.set(0, -0.009, 0.0095);
      noseGrp.add(noseBridge, noseTip);
      placeOnFace(noseGrp, 0, isFemale ? -0.012 : -0.012, -0.002);

      // Warm, calm closed-mouth smile
      const lipColor = isFemale ? 0xb57162 : 0xa56250;
      const lipMat = matStd(lipColor, 0.48, 0.04);
      const smileGrp = new THREE.Group();
      const smileW = isFemale ? 0.030 : 0.028;
      const smileCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-smileW, 0.004, 0.001),
        new THREE.Vector3(0, -0.0045, 0.004),
        new THREE.Vector3(smileW, 0.005, 0.001),
      ]);
      const smileLine = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 14, isFemale ? 0.0033 : 0.0032, 6, false), lipMat);
      smileGrp.add(smileLine);
      placeOnFace(smileGrp, 0, isFemale ? -0.068 : -0.070, 0.0026);

      if (!isFemale) {
        // Full, thick, natural layered chestnut-brown hair (warm textured strands, zero bald patches, zero forehead visor!)
        const hairTex = makeHairTexture();
        const hairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: hairTex, roughness: 0.50, metalness: 0.06 });
        const hairHiMat = matStd(0x765238, 0.44, 0.08);
        const hairDarkMat = matStd(0x382418, 0.56, 0.05);
        const hairCap = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.167, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.46), hairMat));
        hairCap.scale.set(1.03, 1.07, 1.04);
        hairCap.rotation.x = -0.28;
        hairCap.position.set(0, 0.048, -0.022);
        head.add(hairCap);
        const hairBack = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.159, 22, 16), hairDarkMat));
        hairBack.scale.set(1.03, 0.97, 0.79);
        hairBack.position.set(0, -0.016, -0.072);
        head.add(hairBack);
        // Hair pivot enables subtle living hair bounce & sway during idle/walk/sprint/jump
        hairPivot = new THREE.Group();
        hairPivot.position.set(0, 0.08, 0);
        head.add(hairPivot);
        const hairLocal = m => { m.position.y -= 0.08; return m; };
        // Full, rich layered crown + natural swept quiff above the brow + tapered side locks
        const quiffDefs = [
          // Main crown volume
          [[-0.088, 0.122, 0.066], [-0.018, 0.184, 0.098], [0.082, 0.164, 0.066], 0.043, hairMat],
          [[-0.056, 0.152, 0.006], [0.022, 0.200, 0.048], [0.114, 0.160, 0.016], 0.039, hairHiMat],
          [[-0.116, 0.118, 0.020], [-0.112, 0.158, -0.036], [-0.055, 0.146, -0.100], 0.037, hairMat],
          [[0.025, 0.148, -0.024], [0.096, 0.162, -0.060], [0.110, 0.098, -0.106], 0.035, hairHiMat],
          [[-0.096, 0.110, -0.054], [-0.040, 0.130, -0.114], [0.046, 0.086, -0.132], 0.033, hairDarkMat],
          // Tapered side locks cleanly above/beside ears
          [[-0.128, 0.108, 0.040], [-0.150, 0.052, 0.014], [-0.144, 0.002, -0.022], 0.027, hairMat],
          [[0.128, 0.108, 0.040], [0.150, 0.052, 0.014], [0.144, 0.002, -0.022], 0.027, hairMat],
        ];
        quiffDefs.forEach(([p0, p1, p2, rad, m]) => {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2)
          ]);
          hairPivot.add(hairLocal(castShadow(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, rad, 8, false), m))));
        });
        // Swept upper-forehead quiff & temple framing (stays cleanly ABOVE the sunglasses & brows)
        const fringeDefs = [
          [[-0.078, 0.148, 0.092], [-0.010, 0.138, 0.136], [0.078, 0.120, 0.114], 0.025, hairMat],
          [[-0.048, 0.154, 0.100], [0.024, 0.144, 0.138], [0.096, 0.114, 0.112], 0.020, hairHiMat],
          [[-0.096, 0.140, 0.092], [-0.126, 0.112, 0.098], [-0.142, 0.076, 0.062], 0.022, hairDarkMat],
          [[0.064, 0.138, 0.104], [0.112, 0.112, 0.090], [0.138, 0.076, 0.052], 0.022, hairMat],
        ];
        fringeDefs.forEach(([p0, p1, p2, rad, m]) => {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2)
          ]);
          hairPivot.add(hairLocal(castShadow(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, rad, 10, false), m))));
          const tip = castShadow(new THREE.Mesh(new THREE.SphereGeometry(rad * 0.94, 10, 8), m));
          tip.position.set(...p2);
          hairPivot.add(hairLocal(tip));
        });

        // Sleek rectangular-aviator translucent sunglasses (temple arms attached cleanly to outer rim!)
        const frameMat = matStd(0x1b2128, 0.28, 0.78);
        const lensMat = new THREE.MeshStandardMaterial({
          color: 0x1e2c36, roughness: 0.14, metalness: 0.34, transparent: true, opacity: 0.48
        });
        [-1, 1].forEach(side => {
          const sgGrp = new THREE.Group();
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0038, 8, 22), frameMat);
          rim.scale.set(1.24, 0.78, 1.0);
          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.036, 22), lensMat);
          lens.scale.set(1.21, 0.75, 1.0);
          lens.position.z = 0.001;
          sgGrp.add(rim, lens);
          placeOnFace(sgGrp, side * 0.054, 0.022, 0.015);
          // Continuous curved temple arm from outer frame edge cleanly over ear (no floating dots!)
          const armCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * 0.098, 0.026, 0.142),
            new THREE.Vector3(side * 0.148, 0.026, 0.082),
            new THREE.Vector3(side * 0.156, 0.018, -0.012),
          ]);
          head.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 8, 0.0036, 6, false), frameMat));
        });
        const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.032, 6), frameMat);
        bridge.rotation.z = Math.PI / 2;
        bridge.position.set(0, 0.026, 0.168);
        const browBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.086, 6), frameMat);
        browBar.rotation.z = Math.PI / 2;
        browBar.position.set(0, 0.048, 0.165);
        head.add(bridge, browBar);
      } else {
        // Short messy-layered chestnut-brown hair with side-swept bangs, tapered sides/nape,
        // and TWO thin diagonal gold bobby pins on the character's left temple (+X / viewer's right)
        const hairTex = makeHairTexture();
        const hairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: hairTex, roughness: 0.50, metalness: 0.06 });
        const hairHiMat = matStd(0x7d573b, 0.44, 0.09);
        const hairDarkMat = matStd(0x3a2518, 0.58, 0.05);
        const topHair = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.166, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.46), hairMat));
        topHair.scale.set(1.03, 1.07, 1.04);
        topHair.rotation.x = -0.28;
        topHair.position.set(0, 0.048, -0.022);
        head.add(topHair);
        // Clean tapered short back hugging nape above the knit scarf
        const backShort = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.158, 22, 16), hairDarkMat));
        backShort.scale.set(1.02, 0.96, 0.78);
        backShort.position.set(0, -0.018, -0.074);
        head.add(backShort);
        // Living hair pivot: crown locks, bangs, and bobby pins sway softly together in wind & motion
        hairPivot = new THREE.Group();
        hairPivot.position.set(0, 0.08, 0);
        head.add(hairPivot);
        const hairLocal = m => { m.position.y -= 0.08; return m; };
        // Lifted messy-layered crown locks sweeping naturally across & back
        const crownLocks = [
          [[-0.085, 0.120, 0.065], [-0.02, 0.180, 0.095], [0.080, 0.160, 0.065], 0.042, hairMat],
          [[-0.055, 0.150, 0.005], [0.020, 0.198, 0.045], [0.115, 0.158, 0.015], 0.038, hairHiMat],
          [[-0.115, 0.118, 0.020], [-0.110, 0.158, -0.035], [-0.055, 0.145, -0.098], 0.036, hairMat],
          [[0.025, 0.145, -0.025], [0.095, 0.162, -0.060], [0.110, 0.098, -0.105], 0.034, hairHiMat],
          [[-0.095, 0.110, -0.055], [-0.040, 0.130, -0.115], [0.045, 0.085, -0.132], 0.032, hairDarkMat],
          // Tapered short side locks tucked cleanly above ears
          [[-0.126, 0.108, 0.040], [-0.150, 0.052, 0.014], [-0.144, 0.002, -0.022], 0.026, hairMat],
          [[0.126, 0.108, 0.040], [0.150, 0.052, 0.014], [0.144, 0.002, -0.022], 0.026, hairMat],
        ];
        crownLocks.forEach(([p0, p1, p2, rad, m]) => {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2)
          ]);
          hairPivot.add(hairLocal(castShadow(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, rad, 8, false), m))));
        });
        // Feathered diagonal side-swept bangs across the forehead (rounded tips, above thick eyebrows)
        const bangDefs = [
          [[-0.055, 0.148, 0.092], [0.022, 0.126, 0.138], [0.110, 0.092, 0.102], 0.024, hairMat],
          [[-0.035, 0.142, 0.104], [0.046, 0.112, 0.142], [0.105, 0.078, 0.112], 0.018, hairHiMat],
          [[-0.085, 0.136, 0.098], [-0.020, 0.108, 0.142], [0.040, 0.088, 0.134], 0.016, hairHiMat],
          [[-0.068, 0.142, 0.092], [-0.115, 0.106, 0.108], [-0.142, 0.068, 0.068], 0.020, hairDarkMat],
        ];
        bangDefs.forEach(([p0, p1, p2, rad, m]) => {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2)
          ]);
          hairPivot.add(hairLocal(castShadow(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, rad, 10, false), m))));
          const tip = castShadow(new THREE.Mesh(new THREE.SphereGeometry(rad * 0.96, 10, 8), m));
          tip.position.set(...p2);
          hairPivot.add(hairLocal(tip));
        });
        // Signature pair of thin diagonal gold bobby pins gleaming cleanly on left temple (+X / viewer's right)
        const pinGoldMat = matStd(0xf4d26b, 0.28, 0.58);
        [0, 1].forEach(pi => {
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.0075, 0.010), pinGoldMat);
          pin.position.set(0.108 + pi * 0.006, 0.114 - pi * 0.013, 0.138 - pi * 0.004);
          pin.rotation.z = -0.58;
          pin.rotation.y = 0.72;
          hairPivot.add(hairLocal(pin));
        });
      }

      // Arms (relaxed natural shoulder slope + fitted upper/forearm)
      function makeArm(side) {
        const armPivot = new THREE.Group();
        armPivot.position.set(side * (chestW / 2 + (isFemale ? 0.020 : 0.012)), 0.47, 0);
        const shoulderCap = castShadow(new THREE.Mesh(
          new THREE.SphereGeometry(isFemale ? 0.062 : 0.068, 18, 14),
          vestMat
        ));
        shoulderCap.scale.set(0.96, 0.88, 0.96);
        armPivot.add(shoulderCap);
        const upperArm = castShadow(new THREE.Mesh(
          new THREE.CylinderGeometry(isFemale ? 0.056 : 0.066, isFemale ? 0.048 : 0.058, 0.3, 18),
          vestMat
        ));
        upperArm.position.y = -0.15;
        armPivot.add(upperArm);

        const forearmPivot = new THREE.Group();
        forearmPivot.position.y = -0.3;
        armPivot.add(forearmPivot);

        const forearm = castShadow(new THREE.Mesh(
          new THREE.CylinderGeometry(isFemale ? 0.052 : 0.056, isFemale ? 0.044 : 0.048, 0.26, 18),
          vestMat
        ));
        forearm.position.y = -0.13;
        forearmPivot.add(forearm);
        if (isFemale) {
          const cuff = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.036, 16), matStd(0x455337, 0.90, 0.02)));
          cuff.position.y = -0.242;
          const cuffBtn = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 6), metalMat);
          cuffBtn.position.set(side * 0.046, -0.242, 0.012);
          forearmPivot.add(cuff, cuffBtn);
        }

        const handMat = skinMat;
        const hand = castShadow(new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), handMat));
        hand.position.y = -0.28;
        forearmPivot.add(hand);

        torso.add(armPivot);
        return { armPivot, forearmPivot, hand };
      }

      const leftArm = makeArm(-1);
      const rightArm = makeArm(1);

      // Tool anchor attached to right hand
      const toolAnchor = new THREE.Group();
      toolAnchor.position.set(0, -0.28, 0.04);
      toolAnchor.rotation.x = Math.PI / 2;
      rightArm.forearmPivot.add(toolAnchor);

      // Legs (pivot at hip)
      function makeLeg(side) {
        const legPivot = new THREE.Group();
        legPivot.position.set(side * (isFemale ? 0.1 : 0.115), -0.06, 0);
        const thigh = castShadow(new THREE.Mesh(
          new THREE.CylinderGeometry(isFemale ? 0.095 : 0.105, isFemale ? 0.082 : 0.09, 0.44, 20),
          pantsMat
        ));
        thigh.position.y = -0.22;
        legPivot.add(thigh);
        // Subtle cargo pocket + flap on character's right thigh (-X) matching reference
        if (isFemale && side === -1) {
          const cargo = castShadow(new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.132, 0.098), matStd(0x2b3644, 0.94, 0.01)));
          cargo.position.set(-0.086, -0.19, 0.01);
          const cargoFlap = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.102), matStd(0x384556, 0.92, 0.02));
          cargoFlap.position.set(-0.087, -0.128, 0.01);
          legPivot.add(cargo, cargoFlap);
        }

        const shinPivot = new THREE.Group();
        shinPivot.position.y = -0.44;
        legPivot.add(shinPivot);

        const shin = castShadow(new THREE.Mesh(
          new THREE.CylinderGeometry(isFemale ? 0.078 : 0.085, isFemale ? 0.068 : 0.073, 0.4, 20),
          pantsMat
        ));
        shin.position.y = -0.2;
        shinPivot.add(shin);

        if (isFemale) {
          // Sculpted worn brown leather lace-up hiking/combat boot with padded collar & lugged sole
          const bootGrp = new THREE.Group();
          const bootCollarMat = matStd(0x3a2417, 0.72, 0.03);
          const soleMat = matStd(0x221710, 0.96, 0.02);
          const laceMat = matStd(0x7c5b41, 0.88, 0.02);
          const shaft = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.073, 0.17, 16), bootMat));
          shaft.position.set(0, -0.335, 0.008);
          const cuffCollar = castShadow(new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.017, 8, 18), bootCollarMat));
          cuffCollar.rotation.x = Math.PI / 2;
          cuffCollar.position.set(0, -0.258, 0.008);
          const vamp = castShadow(new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), bootMat));
          vamp.scale.set(0.079, 0.059, 0.144);
          vamp.position.set(0, -0.405, 0.060);
          const sole = castShadow(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.036, 18), soleMat));
          sole.scale.set(0.084, 1, 0.146);
          sole.position.set(0, -0.450, 0.058);
          bootGrp.add(shaft, cuffCollar, vamp, sole);
          // Criss-cross leather laces + antique brass eyelets on instep
          for (let li = 0; li < 4; li++) {
            const ly = -0.375 + li * 0.027;
            const lz = 0.088 - li * 0.008;
            const lace = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.009, 0.012), laceMat);
            lace.position.set(0, ly, lz);
            bootGrp.add(lace);
            [-0.041, 0.041].forEach(ex => {
              const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 6, 6), metalMat);
              eye.position.set(ex, ly, lz + 0.004);
              bootGrp.add(eye);
            });
          }
          shinPivot.add(bootGrp);
        } else {
          const boot = castShadow(new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), bootMat));
          boot.scale.set(0.085, 0.055, 0.15);
          boot.position.set(0, -0.39, 0.055);
          shinPivot.add(boot);
        }

        hips.add(legPivot);
        return { legPivot, shinPivot };
      }

      const leftLeg = makeLeg(-1);
      const rightLeg = makeLeg(1);

      // Soft foot ring indicator pointing to objective
      const dirRing = new THREE.Group();
      dirRing.position.y = 0.06;
      const ringGeo = new THREE.RingGeometry(0.55, 0.65, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xfbbf24, transparent: true, opacity: 0.45, side: THREE.DoubleSide
      }));
      dirRing.add(ringMesh);
      const ptr = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 3), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
      ptr.rotation.x = Math.PI / 2;
      ptr.position.set(0, 0.04, 0.88);
      dirRing.add(ptr);
      root.add(dirRing);
      const contactShadow = makeContactShadow(0.36, 0.28, 0.48);
      contactShadow.position.y = 0.008;
      root.add(contactShadow);

      return {
        root, hips, torso, head, leftArm, rightArm, leftLeg, rightLeg,
        toolAnchor, dirRing, contactShadow,
        eyeGroups, scarfTailPivot, cloakPivot, hairPivot,
        blinkTimer: 2.2 + Math.random() * 2.5, blinkPhase: 0
      };
    }

    // ---------- First-Person Hand & Equipped Tool Viewmodel (shoulder-anchored) ----------
    scene.add(camera);
    const fpHandGroup = new THREE.Group();
    // Anchor pivot back at the right shoulder so swinging NEVER detaches the sleeve off-screen
    const fpHandPivot = new THREE.Group();
    const fpArmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.072, 0.72, 12),
      matStd(0x2f6ba3, 0.78)
    );
    fpArmMesh.rotation.x = Math.PI * 0.48;
    fpArmMesh.rotation.z = 0.14;
    fpArmMesh.position.set(-0.04, 0.04, -0.22);
    const fpCuffMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054, 0.056, 0.055, 12),
      matStd(0x2b323b, 0.85)
    );
    fpCuffMesh.rotation.x = Math.PI * 0.48;
    fpCuffMesh.rotation.z = 0.14;
    fpCuffMesh.position.set(-0.088, 0.068, -0.54);
    const fpPalmMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.056, 12, 10),
      matStd(0xf1c29d, 0.65)
    );
    fpPalmMesh.scale.set(0.95, 0.84, 1.15);
    fpPalmMesh.position.set(-0.1, 0.082, -0.60);
    const fpThumbMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 8, 8),
      matStd(0xf1c29d, 0.65)
    );
    fpThumbMesh.scale.set(0.9, 1.1, 1.45);
    fpThumbMesh.position.set(-0.142, 0.098, -0.618);
    const fpToolAnchor = new THREE.Group();
    fpToolAnchor.position.set(-0.115, 0.095, -0.635);
    fpToolAnchor.rotation.set(-0.34, 0.22, 0.14);
    fpHandPivot.add(fpArmMesh, fpCuffMesh, fpPalmMesh, fpThumbMesh, fpToolAnchor);
    fpHandGroup.add(fpHandPivot);
    fpHandGroup.position.set(0.36, -0.32, -0.06);
    fpHandGroup.scale.setScalar(0.95);
    fpHandGroup.visible = false;
    camera.add(fpHandGroup);

    function syncFirstPersonHandStyle(type) {
      const isScout = type === 'scout';
      fpArmMesh.material.color.setHex(isScout ? 0x505c40 : 0x2f6ba3);
      fpCuffMesh.material.color.setHex(isScout ? 0x3b2a1c : 0x234f7a);
      const skinHex = isScout ? 0xf6d4bc : 0xf1c29d;
      fpPalmMesh.material.color.setHex(skinHex);
      fpThumbMesh.material.color.setHex(skinHex);
    }

    function updateHeroToolVisual() {
      if (!heroRig) return;
      const anchor = heroRig.toolAnchor;
      while (anchor.children.length) anchor.remove(anchor.children[0]);
      while (fpToolAnchor.children.length) fpToolAnchor.remove(fpToolAnchor.children[0]);

      const usingAxe = player.activeTool === 2 && player.hasAxe;
      if (usingAxe) {
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.72, 8), matStd(0x6b3e1f, 0.85));
        handle.position.y = 0.28;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.24), matStd(0x94a3b8, 0.3, 0.85));
        blade.position.set(0, 0.56, 0.09);
        handle.castShadow = blade.castShadow = true;
        anchor.add(handle, blade);
      } else if (player.knifeTier === 1) {
        // Sharp stone
        const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), matStd(0x8c96a0, 0.9));
        stone.scale.set(0.55, 1.35, 0.85);
        stone.position.y = 0.1;
        anchor.add(stone);
      } else if (player.knifeTier === 2) {
        // Real Knife
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.2, 8), matStd(0x4b2e19, 0.8));
        grip.position.y = 0.06;
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 0.12), matStd(0xd4af37, 0.3, 0.85));
        guard.position.y = 0.16;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.36, 0.08), matStd(0xe2e8f0, 0.2, 0.95));
        blade.position.y = 0.34;
        anchor.add(grip, guard, blade);
      } else if (player.knifeTier >= 3) {
        // Hunter's Blade (glowing golden-edge sword)
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 8), matStd(0x3a2010, 0.8));
        grip.position.y = 0.06;
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.22), matStd(0xfbbf24, 0.25, 0.9));
        guard.position.y = 0.18;
        const bladeMat = new THREE.MeshStandardMaterial({
          color: 0xfef3c7, emissive: 0xf59e0b, emissiveIntensity: 0.45, roughness: 0.18, metalness: 0.92
        });
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.68, 0.1), bladeMat);
        blade.position.y = 0.52;
        anchor.add(grip, guard, blade);
      }
      // Mirror equipped tool cleanly into the First-Person hand viewmodel
      for (const child of anchor.children) {
        fpToolAnchor.add(child.clone(true));
      }
    }

    let heroRig = null;
    let activeMountObj = null;
    let activeMountMeshId = null;
    function setHeroModel(type) {
      if (heroRig) scene.remove(heroRig.root);
      heroRig = createHumanCharacter(type);
      heroRig.root.position.set(player.x, 0, player.z);
      heroRig.root.rotation.y = player.rotY;
      scene.add(heroRig.root);
      syncFirstPersonHandStyle(type);
      updateHeroToolVisual();
    }

    // ---------- Build 3D World ----------
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    let trees = [], rocks = [], bushes = [], fishes = [], particles = [], monsters = [], fireFlames = [], fireflies = [];
    let monsterSpawnTimer = 3;
    // ---------- Unlockable Elemental & Combat Skills ----------
    const skillCooldowns = { thunder: 0, frost: 0, ember: 0, dash: 0 };
    const skillVfx = []; // { obj, life, maxLife, kind, expandTo?, baseY? }
    const skillFlashLight = new THREE.PointLight(0x93c5fd, 0, 48, 1.4);
    skillFlashLight.position.set(0, 12, 0);
    scene.add(skillFlashLight);
    let skillFlashTimer = 0;
    const _skillRingGeo = new THREE.RingGeometry(0.78, 1.0, 32);
    _skillRingGeo.rotateX(-Math.PI / 2);
    const _skillSpikeGeo = new THREE.ConeGeometry(0.32, 1.65, 6);
    const _boltSegGeo = new THREE.CylinderGeometry(0.055, 0.085, 1, 6);
    const _boltHaloGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 6);
    const _boltCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98 });
    const _boltGlowMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.34, depthWrite: false });
    const _boltUp = new THREE.Vector3(0, 1, 0);
    const _boltDir = new THREE.Vector3();
    const _boltMid = new THREE.Vector3();
    const _frostSpikeMat = new THREE.MeshStandardMaterial({
      color: 0xbaf2ff, emissive: 0x38bdf8, emissiveIntensity: 0.55,
      transparent: true, opacity: 0.82, roughness: 0.12, metalness: 0.25,
    });
    const PACK_RESPAWN_SECS = 120;
    const packCooldowns = new Map(); // chunkKey -> timestamp (elapsedTime) when pack can respawn
    const spawnedPackChunks = new Set();
    let sharpStoneObj = null;
    let cabinStages = [];
    let cabinBedGroup = null;
    let cabinDoorOpen = false;
    let cabinDoorPivot = null;
    let cabinRoofGroup = null;
    let boarBoss = null;
    let beaconGroup = null;
    let floatingMsgs = [];
    let nextChatMessageId = 0;

    function isRiver(x, z = player ? player.z : 0) {
      return isRiverAt(x, z);
    }

    // Safe zone: a capsule around the campfire <-> cabin path. The line itself does not
    // drain HP; outside it at night, visible creatures can approach and attack.
    function isSafeZone(x, z) {
      const ax = CAMPFIRE_POS.x, az = CAMPFIRE_POS.z;
      const bx = CABIN_POS.x, bz = CABIN_POS.z;
      const abx = bx - ax, abz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz)));
      const cx = ax + abx * t, cz = az + abz * t;
      return Math.hypot(x - cx, z - cz) <= SAFE_ZONE_R;
    }
    function isNightNow() { return timeOfDay >= 0.78; }
    function resetDailyGoalsIfNeeded() {
      if (player.dailyGoals.day === dayNumber) return;
      player.dailyGoals = createDailyGoalsState(dayNumber);
    }
    function renderDailyGoals() {
      const list = document.getElementById('dailyGoalsList');
      if (!list) return;
      resetDailyGoalsIfNeeded();
      const done = player.dailyGoals.claimed || [];
      document.getElementById('dailyGoalsCount').textContent = `${done.length}/3`;
      const signature = `${player.dailyGoals.day}:${JSON.stringify(player.dailyGoals.progress)}:${done.join(',')}`;
      if (list.dataset.signature === signature) return;
      list.dataset.signature = signature;
      list.innerHTML = DAILY_GOAL_DEFS.map(g => {
        const n = Math.min(g.target, Number(player.dailyGoals.progress[g.id]) || 0);
        const claimed = done.includes(g.id);
        return `<div style="display:flex;justify-content:space-between;gap:10px;color:${claimed ? '#e3b959' : '#a7b8ad'}"><span>${claimed ? '✓ ' : ''}${g.label}</span><span>${claimed ? 'Done' : `${n}/${g.target}`}</span></div>`;
      }).join('');
    }
    function recordDailyGoal(id, amount = 1) {
      resetDailyGoalsIfNeeded();
      const goal = findDailyGoal(id);
      if (!goal || player.dailyGoals.claimed.includes(id)) return;
      player.dailyGoals.progress[id] = Math.min(goal.target, (Number(player.dailyGoals.progress[id]) || 0) + amount);
      if (player.dailyGoals.progress[id] >= goal.target) {
        player.dailyGoals.claimed.push(id);
        player.embers += goal.reward;
        gainExp(goal.xp);
        addFloatMsg(player.x, 2.8, player.z, `Daily goal complete · +${goal.reward} Embers`, '#e3b959');
      }
      renderDailyGoals();
    }
    const FLARE_RADIUS = 8;
    function isInFlareField(x, z) {
      return !!(flareField && flareField.timer > 0 && Math.hypot(x - flareField.x, z - flareField.z) <= FLARE_RADIUS);
    }
    function deployCampFlare() {
      if (player.flares <= 0 || (flareField && flareField.timer > 0)) return;
      player.flares--;
      createFlareField(player.x, player.z, 90);
      AudioSys.flare();
      spawnBurst(player.x, 0.8, player.z, 0xe3b959, 14, 4.2);
      addFloatMsg(player.x, 2.5, player.z, 'Camp flare lit · creatures keep clear', '#e3b959');
      updateHUD(); renderBag();
    }
    function createFlareField(x, z, timer) {
      clearFlareField();
      const group = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(FLARE_RADIUS - 0.12, FLARE_RADIUS, 64), new THREE.MeshBasicMaterial({ color: 0xe3b959, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.5, 8), new THREE.MeshBasicMaterial({ color: 0xe3b959 }));
      core.position.y = 0.75;
      group.add(ring, core); group.position.set(x, 0, z); worldGroup.add(group);
      flareField = { x, z, timer, mesh: group };
    }
    function clearFlareField() {
      if (flareField && flareField.mesh) {
        worldGroup.remove(flareField.mesh);
        disposeObject3D(flareField.mesh);
      }
      flareField = null;
    }

    function buildStaticEnvironment() {
      // Ground & river strips are streamed per-chunk by updateChunkStreaming().
      sharedGrassTex = makeGrassTexture();
      initChunkAssets();

      // Subtle dirt clearing around campfire (Chunk 0,0)
      const clearing = new THREE.Mesh(
        new THREE.CircleGeometry(5.8, 32),
        matStd(0x52412f, 0.98)
      );
      clearing.rotation.x = -Math.PI / 2;
      clearing.position.set(0, 0.015, 0);
      clearing.receiveShadow = true;
      worldGroup.add(clearing);

      // Dirt path from campfire to cabin
      const path = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 10.5), matStd(0x634d36, 0.98));
      path.rotation.x = -Math.PI / 2;
      path.rotation.z = -0.9;
      path.position.set(4.5, 0.018, -3.4);
      path.receiveShadow = true;
      worldGroup.add(path);

      // Safe-zone boundary: amber line + lantern posts around the camp capsule
      {
        const ax = CAMPFIRE_POS.x, az = CAMPFIRE_POS.z, bx = CABIN_POS.x, bz = CABIN_POS.z;
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        const ux = dx / len, uz = dz / len, pxv = -uz, pzv = ux;
        const pts = [];
        const pushPt = (x, z) => pts.push(new THREE.Vector3(x, 0.07, z));
        pushPt(ax + pxv * SAFE_ZONE_R, az + pzv * SAFE_ZONE_R);
        pushPt(bx + pxv * SAFE_ZONE_R, bz + pzv * SAFE_ZONE_R);
        for (let i = 1; i < 8; i++) { const a = Math.atan2(pzv, pxv) - (Math.PI * i) / 8; pushPt(bx + Math.cos(a) * SAFE_ZONE_R, bz + Math.sin(a) * SAFE_ZONE_R); }
        pushPt(bx - pxv * SAFE_ZONE_R, bz - pzv * SAFE_ZONE_R);
        pushPt(ax - pxv * SAFE_ZONE_R, az - pzv * SAFE_ZONE_R);
        for (let i = 1; i < 8; i++) { const a = Math.atan2(-pzv, -pxv) - (Math.PI * i) / 8; pushPt(ax + Math.cos(a) * SAFE_ZONE_R, az + Math.sin(a) * SAFE_ZONE_R); }
        const curve = new THREE.CatmullRomCurve3(pts, true);
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 140, 0.055, 6, true),
          new THREE.MeshStandardMaterial({ color: 0xe3b959, emissive: 0x8a6414, roughness: 0.5 })
        );
        worldGroup.add(tube);
        const postMat = matStd(0x5a4028, 0.9);
        const lampMat = new THREE.MeshStandardMaterial({ color: 0xe3b959, emissive: 0xa87c22, emissiveIntensity: 0.9, roughness: 0.4 });
        for (let i = 0; i < pts.length; i += 3) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.15, 6), postMat);
          post.position.set(pts[i].x, 0.57, pts[i].z); post.castShadow = true;
          worldGroup.add(post);
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), lampMat);
          lamp.position.set(pts[i].x, 1.22, pts[i].z);
          worldGroup.add(lamp);
        }
      }

      // Campfire ring + logs + flames
      const fireGroup = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), matStd(0x64748b, 0.95));
        st.position.set(Math.cos(a) * 0.78, 0.12, Math.sin(a) * 0.78);
        st.castShadow = true;
        fireGroup.add(st);
      }
      for (let i = 0; i < 3; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.1, 7), matStd(0x4b2e19, 0.92));
        log.position.y = 0.16;
        log.rotation.z = Math.PI / 2;
        log.rotation.y = (i * Math.PI) / 3;
        fireGroup.add(log);
      }
      fireFlames = [];
      for (let i = 0; i < 4; i++) {
        const fm = new THREE.Mesh(
          new THREE.ConeGeometry(0.28 - i * 0.04, 0.95 - i * 0.12, 7),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff7a1a : 0xfde047, transparent: true, opacity: 0.9 })
        );
        fm.position.set((Math.random() - 0.5) * 0.18, 0.48, (Math.random() - 0.5) * 0.18);
        fireGroup.add(fm);
        fireFlames.push(fm);
      }
      worldGroup.add(fireGroup);

      // Objective Golden Beacon
      beaconGroup = new THREE.Group();
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.55, 11, 14, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
      );
      beam.position.y = 5.5;
      const bRing = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 0.92, 24),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
      );
      bRing.rotation.x = -Math.PI / 2;
      bRing.position.y = 0.08;
      beaconGroup.add(beam, bRing);
      worldGroup.add(beaconGroup);

      // Cabin 3-Stage Build Site
      buildCabinSite();

      // Ambient fireflies
      fireflies = [];
      const ffGeo = new THREE.SphereGeometry(0.06, 6, 6);
      const ffMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      for (let i = 0; i < 38; i++) {
        const ff = new THREE.Mesh(ffGeo, ffMat);
        ff.userData = {
          baseX: (Math.random() - 0.5) * 58,
          baseZ: (Math.random() - 0.5) * 58,
          baseY: 0.8 + Math.random() * 2.8,
          phase: Math.random() * Math.PI * 2
        };
        ff.position.set(ff.userData.baseX, ff.userData.baseY, ff.userData.baseZ);
        worldGroup.add(ff);
        fireflies.push(ff);
      }
    }

    function buildCabinSite() {
      const site = new THREE.Group();
      site.position.set(CABIN_POS.x, 0, CABIN_POS.z);
      worldGroup.add(site);

      // Stage 0: Wooden stake blueprint
      const s0 = new THREE.Group();
      [[-2.5, -2.2], [2.5, -2.2], [-2.5, 2.2], [2.5, 2.2]].forEach(([x, z]) => {
        const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.7, 6), matStd(0x8c5a32, 0.9));
        stake.position.set(x, 0.35, z);
        s0.add(stake);
      });
      const outline = new THREE.Mesh(
        new THREE.RingGeometry(3.2, 3.35, 4),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
      );
      outline.rotation.x = -Math.PI / 2;
      outline.rotation.z = Math.PI / 4;
      outline.position.y = 0.05;
      s0.add(outline);
      site.add(s0);

      // Stage 1: Timber Foundation & Floor
      const s1 = new THREE.Group();
      const floor = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.38, 4.6), matStd(0x6e4726, 0.92));
      floor.position.y = 0.19;
      floor.castShadow = floor.receiveShadow = true;
      s1.add(floor);
      s1.visible = false;
      site.add(s1);

      // Stage 2: Log Walls & Door Frame
      const s2 = new THREE.Group();
      const wallMat = matStd(0x7c4f2b, 0.9);
      const backW = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.6, 0.32), wallMat);
      backW.position.set(0, 1.65, -2.1); backW.castShadow = backW.receiveShadow = true;
      const leftW = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.6, 4.5), wallMat);
      leftW.position.set(-2.45, 1.65, 0); leftW.castShadow = leftW.receiveShadow = true;
      const rightW = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.6, 4.5), wallMat);
      rightW.position.set(2.45, 1.65, 0); rightW.castShadow = rightW.receiveShadow = true;
      const frontL = new THREE.Mesh(new THREE.BoxGeometry(1.85, 2.6, 0.32), wallMat);
      frontL.position.set(-1.68, 1.65, 2.1); frontL.castShadow = true;
      const frontR = new THREE.Mesh(new THREE.BoxGeometry(1.85, 2.6, 0.32), wallMat);
      frontR.position.set(1.68, 1.65, 2.1); frontR.castShadow = true;
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 0.34), wallMat);
      lintel.position.set(0, 2.6, 2.1);
      s2.add(backW, leftW, rightW, frontL, frontR, lintel);
      s2.visible = false;
      site.add(s2);

      // Stage 3: Pitched Roof, Chimney, Glowing Window & Hinged Door
      const s3 = new THREE.Group();
      const roofGroup = new THREE.Group();
      const roofMat = matStd(0x3b2618, 0.88);
      const roofL = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.28, 3.35), roofMat);
      roofL.position.set(0, 3.62, -1.32); roofL.rotation.x = -0.52; roofL.castShadow = true;
      const roofR = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.28, 3.35), roofMat);
      roofR.position.set(0, 3.62, 1.32); roofR.rotation.x = 0.52; roofR.castShadow = true;
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.4, 0.75), matStd(0x64748b, 0.95));
      chimney.position.set(1.5, 4.25, -1.2); chimney.castShadow = true;
      roofGroup.add(roofL, roofR, chimney);
      cabinRoofGroup = roofGroup;
      const winGlow = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.75, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffa838, emissiveIntensity: 1.4 })
      );
      winGlow.position.set(-1.68, 1.75, 2.26);
      // Hinged door pivoted on its left edge so pressing F swings it open smoothly
      const doorPivot = new THREE.Group();
      doorPivot.position.set(-0.65, 1.32, 2.08);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.9, 0.12), matStd(0x4b2a14, 0.88));
      door.position.set(0.65, 0, 0);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), matStd(0xe3b959, 0.35, 0.6));
      knob.position.set(1.12, -0.05, 0.1);
      doorPivot.add(door, knob);
      cabinDoorPivot = doorPivot;
      // Cozy Cabin Bed (unlocked in Craft menu for 12 Wood; tucked in back-right corner)
      const bed = new THREE.Group();
      bed.position.set(1.35, 0.36, -1.05);
      const bedWood = matStd(0x4b2e19, 0.88);
      const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.24, 2.05), bedWood);
      bedFrame.position.y = 0.26; bedFrame.castShadow = true;
      const headBoard = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.88, 0.16), bedWood);
      headBoard.position.set(0, 0.56, -0.96); headBoard.castShadow = true;
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.22, 1.88), matStd(0xf3efe4, 0.92));
      mattress.position.set(0, 0.45, 0.02);
      const blanket = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.18, 1.28), matStd(0x8a5f2b, 0.9));
      blanket.position.set(0, 0.52, 0.34); blanket.castShadow = true;
      const blanketFold = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.12, 0.22), matStd(0xe3b959, 0.86));
      blanketFold.position.set(0, 0.58, -0.22);
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 0.44), matStd(0xfdfbf7, 0.94));
      pillow.position.set(0, 0.62, -0.64);
      bed.add(bedFrame, headBoard, mattress, blanket, blanketFold, pillow);
      for (const [lx, lz] of [[-0.7, -0.95], [0.7, -0.95], [-0.7, 0.95], [0.7, 0.95]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.14), bedWood);
        leg.position.set(lx, 0.12, lz);
        bed.add(leg);
      }
      bed.visible = false;
      cabinBedGroup = bed;
      s3.add(roofGroup, winGlow, doorPivot, bed);
      s3.visible = false;
      site.add(s3);

      cabinStages = [s0, s1, s2, s3];
    }

    function pushOutCircle(pos, cx, cz, minDist) {
      collisionPushOutCircle(pos, cx, cz, minDist);
    }

    function pushOutAABB(pos, r, minX, maxX, minZ, maxZ) {
      const closestX = Math.max(minX, Math.min(pos.x, maxX));
      const closestZ = Math.max(minZ, Math.min(pos.z, maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const dSq = dx * dx + dz * dz;
      if (dSq >= r * r) return;
      if (dSq > 0.00001) {
        const d = Math.sqrt(dSq);
        const push = r - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      } else {
        // Inside AABB: push out along nearest edge
        const left = pos.x - minX, right = maxX - pos.x;
        const back = pos.z - minZ, front = maxZ - pos.z;
        const m = Math.min(left, right, back, front);
        if (m === left) pos.x = minX - r;
        else if (m === right) pos.x = maxX + r;
        else if (m === back) pos.z = minZ - r;
        else pos.z = maxZ + r;
      }
    }

    function resolveWorldCollision(x, z, radius = 0.42, includeBoss = false, allowSwim = false) {
      const pos = { x, z };

      // Run 2 iterations so corners/clusters always resolve cleanly
      for (let iter = 0; iter < 2; iter++) {
        // River banks block everyone EXCEPT swimmers (player passes allowSwim=true)
        if (!allowSwim) {
          const rcx = riverCenterX(pos.z);
          const riverMin = rcx - RIVER_HALF_W - radius;
          const riverMax = rcx + RIVER_HALF_W + radius;
          if (pos.x > riverMin && pos.x < riverMax) {
            pos.x = (pos.x < rcx) ? riverMin : riverMax;
          }
        }

        // Solid campfire stone ring
        pushOutCircle(pos, CAMPFIRE_POS.x, CAMPFIRE_POS.z, 1.04 + radius);

        // Solid pine tree trunks (nearby filter keeps checks O(1) even across 25 chunks)
        for (let i = 0; i < trees.length; i++) {
          const t = trees[i];
          if (!t.alive) continue;
          if (Math.abs(t.x - pos.x) > 4 || Math.abs(t.z - pos.z) > 4) continue;
          pushOutCircle(pos, t.x, t.z, 0.52 * t.scale + radius);
        }

        // Solid rocks / stones
        for (let i = 0; i < rocks.length; i++) {
          const r = rocks[i];
          if (!r.alive) continue;
          if (Math.abs(r.x - pos.x) > 4 || Math.abs(r.z - pos.z) > 4) continue;
          pushOutCircle(pos, r.x, r.z, 0.88 * r.scale + radius);
        }

        // Solid berry bushes
        for (let i = 0; i < bushes.length; i++) {
          const b = bushes[i];
          if (Math.abs(b.x - pos.x) > 3.5 || Math.abs(b.z - pos.z) > 3.5) continue;
          pushOutCircle(pos, b.x, b.z, 0.78 + radius);
        }

        // Solid far-wilderness landmarks (ruin pillars & elder monoliths)
        for (const ch of loadedChunks.values()) {
          for (let i = 0; i < ch.landmarks.length; i++) {
            const lm = ch.landmarks[i];
            if (Math.abs(lm.x - pos.x) > lm.radius + 3 || Math.abs(lm.z - pos.z) > lm.radius + 3) continue;
            if (lm.type === 'elder_monolith') {
              pushOutCircle(pos, lm.x, lm.z, 1.15 + radius);
            } else {
              for (let p = 0; p < 5; p++) {
                const a = (p / 5) * Math.PI * 2;
                pushOutCircle(pos, lm.x + Math.cos(a) * lm.radius, lm.z + Math.sin(a) * lm.radius, 0.55 + radius);
              }
            }
          }
        }

        // Solid cabin / house
        const cx = CABIN_POS.x, cz = CABIN_POS.z;
        if (player.cabinStage === 0) {
          // Blueprint corner stakes
          pushOutCircle(pos, cx - 2.5, cz - 2.2, 0.14 + radius);
          pushOutCircle(pos, cx + 2.5, cz - 2.2, 0.14 + radius);
          pushOutCircle(pos, cx - 2.5, cz + 2.2, 0.14 + radius);
          pushOutCircle(pos, cx + 2.5, cz + 2.2, 0.14 + radius);
        } else if (player.cabinStage === 1) {
          // Raised timber foundation
          pushOutAABB(pos, radius, cx - 2.7, cx + 2.7, cz - 2.3, cz + 2.3);
        } else if (player.cabinStage === 2 || (player.cabinStage >= 3 && cabinDoorOpen)) {
          // Exact log walls with open doorway on front (+Z) — walkable when door is open!
          pushOutAABB(pos, radius, cx - 2.6, cx + 2.6, cz - 2.26, cz - 1.94); // back wall
          pushOutAABB(pos, radius, cx - 2.61, cx - 2.29, cz - 2.25, cz + 2.25); // left wall
          pushOutAABB(pos, radius, cx + 2.29, cx + 2.61, cz - 2.25, cz + 2.25); // right wall
          pushOutAABB(pos, radius, cx - 2.6, cx - 0.75, cz + 1.94, cz + 2.26); // front-left wall
          pushOutAABB(pos, radius, cx + 0.75, cx + 2.6, cz + 1.94, cz + 2.26); // front-right wall
        } else {
          // Completed house (closed door + walls)
          pushOutAABB(pos, radius, cx - 2.7, cx + 2.7, cz - 2.32, cz + 2.32);
        }

        // Solid Alpha Boar body (for player only)
        if (includeBoss && boarBoss && boarBoss.alive) {
          pushOutCircle(pos, boarBoss.x, boarBoss.z, 1.15 + radius);
        }

        // Player-built modular walls, fences, closed doors, worktables & chests
        if (buildRenderer) {
          buildRenderer.resolveCollisions(pos, radius);
        }
      }

      return pos;
    }

    function ensurePlayerClearOfCabin() {
      if (isRiver(player.x, player.z)) return; // swimming: never teleport a saved swimmer to a bank
      const resolved = resolveWorldCollision(player.x, player.z, 0.44, false);
      if (Math.hypot(resolved.x - player.x, resolved.z - player.z) > 0.01) {
        player.x = resolved.x;
        player.z = resolved.z;
      }
    }

    function updateCabinVisuals() {
      cabinStages[0].visible = player.cabinStage === 0;
      cabinStages[1].visible = player.cabinStage >= 1;
      cabinStages[2].visible = player.cabinStage >= 2;
      cabinStages[3].visible = player.cabinStage >= 3;
      if (cabinBedGroup) cabinBedGroup.visible = player.cabinStage >= 3 && !!player.hasCabinBed;
      cabinLight.intensity = player.cabinStage >= 3 ? 2.6 : 0;
      if (player.cabinStage >= 1) ensurePlayerClearOfCabin();
    }

    function initChunkAssets() {
      if (chunkAssets) return;
      sharedWaterMat = new THREE.MeshStandardMaterial({
        color: 0x1a7f9e, roughness: 0.14, metalness: 0.35, transparent: true, opacity: 0.84
      });
      chunkAssets = {
        groundGeo: new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE),
        groundMats: new Map(),
        sandMat: matStd(0x8d7952, 0.95),
        deepMidMat: new THREE.MeshStandardMaterial({ color: 0x0d5a76, roughness: 0.45, metalness: 0.08 }),
        deepCoreMat: new THREE.MeshStandardMaterial({ color: 0x06394f, roughness: 0.45, metalness: 0.08 }),
        trunkGeo: new THREE.CylinderGeometry(0.24, 0.36, 2.2, 7),
        trunkMat: matStd(0x4d311c, 0.94),
        elderTrunkMat: matStd(0x3a2a24, 0.95),
        coneGeos: [
          new THREE.ConeGeometry(1.85, 2.35, 8),
          new THREE.ConeGeometry(1.43, 2.1, 8),
          new THREE.ConeGeometry(1.01, 1.85, 8),
        ],
        leafMats: [matStd(0x1c4a2e, 0.9), matStd(0x225a37, 0.9), matStd(0x2d6e43, 0.9)],
        elderLeafMats: [matStd(0x15403a, 0.9), matStd(0x1c544b, 0.9), matStd(0x277164, 0.9)],
        rockGeo: new THREE.DodecahedronGeometry(0.85, 0),
        rockMat: matStd(0x717d8a, 0.95),
        bushGeo: new THREE.DodecahedronGeometry(0.75, 1),
        bushMat: matStd(0x285c35, 0.9),
        berryGeo: new THREE.SphereGeometry(0.11, 7, 7),
        berryMat: matStd(0xe11d48, 0.45),
        fishBodyGeo: new THREE.LatheGeometry([
          new THREE.Vector2(0.004, -0.36),
          new THREE.Vector2(0.048, -0.26),
          new THREE.Vector2(0.115, -0.10),
          new THREE.Vector2(0.155, 0.08),
          new THREE.Vector2(0.132, 0.24),
          new THREE.Vector2(0.068, 0.34),
          new THREE.Vector2(0.004, 0.39),
        ], 12),
        fishBodyMat: matStd(0x63bddb, 0.28, 0.34),
        fishBellyGeo: new THREE.SphereGeometry(0.13, 10, 8),
        fishBellyMat: matStd(0xf7e7d4, 0.42, 0.08),
        fishTailGeo: new THREE.ConeGeometry(0.105, 0.26, 4),
        fishTailMat: new THREE.MeshStandardMaterial({ color: 0xf0935b, roughness: 0.42, metalness: 0.1, side: THREE.DoubleSide }),
        fishDorsalGeo: new THREE.ConeGeometry(0.085, 0.20, 4),
        fishPecGeo: new THREE.ConeGeometry(0.055, 0.16, 4),
        fishEyeGeo: new THREE.SphereGeometry(0.024, 6, 6),
        fishEyeMat: new THREE.MeshBasicMaterial({ color: 0x0f172a }),
        pillarGeo: new THREE.CylinderGeometry(0.38, 0.48, 3.8, 6),
        pillarMat: matStd(0x646e75, 0.92),
        monolithGeo: new THREE.CylinderGeometry(0.5, 1.05, 5.2, 5),
        monolithMat: matStd(0x3e5250, 0.9),
        runeMat: new THREE.MeshStandardMaterial({ color: 0xe3b959, emissive: 0xa87c22, emissiveIntensity: 1.0, roughness: 0.4 }),
        runeGeo: new THREE.BoxGeometry(0.18, 0.55, 0.18),
      };
    }

    function getGroundMatForBiome(biome) {
      let mat = chunkAssets.groundMats.get(biome.id);
      if (!mat) {
        const tint = new THREE.Color(biome.groundColor);
        mat = new THREE.MeshStandardMaterial({ map: sharedGrassTex, color: tint, roughness: 0.96, metalness: 0.0 });
        chunkAssets.groundMats.set(biome.id, mat);
      }
      return mat;
    }

    function getActiveChunkRadius() {
      return gameSettings.quality === 'low' ? 1 : 2;
    }

    // ---------- 3D Mount Meshes (Trail Bike, Forest Horse, Giant Dire Dog, Elder Dragon) ----------
    function createMountMesh(mountId) {
      const def = findMountDef(mountId);
      if (!def) return null;
      const g = new THREE.Group();
      const bodyPivot = new THREE.Group();
      g.add(bodyPivot);
      const parts = { wheels: [], legs: [], wings: [], tail: null, neck: null, ears: [], bodyPivot, shadow: null };
      const isLow = gameSettings.quality === 'low';
      const sh = (m) => { m.castShadow = !isLow; m.receiveShadow = !isLow; return m; };

      if (mountId === 'bike') {
        const frameMat = matStd(0x1f262a, 0.45, 0.55);
        const accentMat = matStd(0xe3b959, 0.32, 0.48);
        const tireMat = matStd(0x14161a, 0.9);
        const metalMat = matStd(0xa7b8ad, 0.3, 0.78);
        const gripMat = matStd(0x2d3238, 0.85, 0.1);
        // Spoked wheels (front +Z, rear -Z)
        [-0.82, 0.82].forEach(wz => {
          const wPivot = new THREE.Group();
          wPivot.position.set(0, 0.38, wz);
          const tire = sh(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.082, 10, 20), tireMat));
          tire.rotation.y = Math.PI / 2;
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 6, 18), metalMat);
          rim.rotation.y = Math.PI / 2;
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.14, 10), metalMat);
          hub.rotation.z = Math.PI / 2;
          wPivot.add(tire, rim, hub);
          for (let s = 0; s < 4; s++) {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.48, 0.022), metalMat);
            spoke.rotation.x = (s * Math.PI) / 4;
            wPivot.add(spoke);
          }
          bodyPivot.add(wPivot);
          parts.wheels.push(wPivot);
        });
        // Rounded engine core & chassis
        const engine = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.32, 10), metalMat));
        engine.rotation.z = Math.PI / 2;
        engine.position.set(0, 0.46, 0.08);
        const frameSpine = sh(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 1.38), frameMat));
        frameSpine.position.set(0, 0.62, -0.02);
        // Contoured amber fuel tank
        const tank = sh(new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), accentMat));
        tank.scale.set(0.84, 0.68, 1.28);
        tank.position.set(0, 0.84, 0.24);
        // Sculpted leather saddle
        const seat = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.58, 10), tireMat));
        seat.rotation.x = Math.PI / 2;
        seat.scale.set(1.0, 1.0, 0.48);
        seat.position.set(0, 0.78, -0.34);
        // Front & rear fenders
        const fFender = sh(new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.045, 6, 12, Math.PI * 0.65), frameMat));
        fFender.rotation.y = Math.PI / 2;
        fFender.rotation.z = Math.PI * 0.18;
        fFender.position.set(0, 0.38, 0.82);
        const rFender = sh(new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.045, 6, 12, Math.PI * 0.55), frameMat));
        rFender.rotation.y = Math.PI / 2;
        rFender.rotation.z = Math.PI * 0.36;
        rFender.position.set(0, 0.38, -0.82);
        // Dual fork tubes & handlebars
        [-0.09, 0.09].forEach(fx => {
          const fork = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.72, 8), metalMat));
          fork.position.set(fx, 0.72, 0.66);
          fork.rotation.x = -0.34;
          bodyPivot.add(fork);
          const exhaust = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 0.78, 8), metalMat));
          exhaust.rotation.x = Math.PI / 2 + 0.08;
          exhaust.position.set(fx * 1.9, 0.4, -0.52);
          bodyPivot.add(exhaust);
        });
        const bar = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.78, 8), metalMat));
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, 1.07, 0.5);
        [-0.36, 0.36].forEach(gx => {
          const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.14, 8), gripMat);
          grip.rotation.z = Math.PI / 2;
          grip.position.set(gx, 1.07, 0.5);
          bodyPivot.add(grip);
        });
        // Headlamp + tail light
        const lampHousing = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.12, 10), frameMat));
        lampHousing.rotation.x = Math.PI / 2;
        lampHousing.position.set(0, 0.94, 0.74);
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.092, 10), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
        lamp.position.set(0, 0.94, 0.805);
        const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: 0xe0544e }));
        tailLight.position.set(0, 0.78, -0.92);
        bodyPivot.add(engine, frameSpine, tank, seat, fFender, rFender, lampHousing, lamp, tailLight);
        parts.shadow = makeContactShadow(0.55, 1.15, 0.45);
        g.add(parts.shadow);
      } else if (mountId === 'horse') {
        const coatMat = matStd(0x7c4b27, 0.86);
        const bellyMat = matStd(0x966037, 0.9);
        const maneMat = matStd(0x2a1d14, 0.94);
        const saddleMat = matStd(0x4a2f18, 0.8);
        const blanketMat = matStd(0x20352d, 0.92);
        const trimMat = matStd(0xe3b959, 0.45, 0.45);
        // Sculpted barrel torso (cylinder + rounded chest & haunches)
        const barrel = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 1.32, 14), coatMat));
        barrel.rotation.x = Math.PI / 2;
        barrel.scale.set(1.02, 1.0, 1.08);
        barrel.position.set(0, 1.06, -0.04);
        const chestBall = sh(new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), coatMat));
        chestBall.scale.set(0.98, 1.04, 1.05);
        chestBall.position.set(0, 1.08, 0.6);
        const haunch = sh(new THREE.Mesh(new THREE.SphereGeometry(0.37, 12, 10), coatMat));
        haunch.scale.set(1.02, 1.06, 1.08);
        haunch.position.set(0, 1.08, -0.68);
        // Saddle blanket with amber trim + contoured leather saddle + stirrups
        const blanket = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.72, 12, 1, true, -Math.PI * 0.48, Math.PI * 0.96), blanketMat));
        blanket.rotation.z = Math.PI / 2;
        blanket.rotation.y = Math.PI / 2;
        blanket.position.set(0, 1.08, -0.06);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.72), trimMat);
        trim.position.set(0, 1.41, -0.06);
        const saddle = sh(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.56), saddleMat));
        saddle.position.set(0, 1.45, -0.08);
        const pommel = sh(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), saddleMat));
        pommel.scale.set(1.5, 0.6, 0.5);
        pommel.position.set(0, 1.51, 0.16);
        const cantle = sh(new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), saddleMat));
        cantle.scale.set(1.6, 0.7, 0.5);
        cantle.position.set(0, 1.52, -0.32);
        // Articulated arched neck & sculpted head
        const neckPivot = new THREE.Group();
        neckPivot.position.set(0, 1.24, 0.68);
        const neck = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.86, 10), coatMat));
        neck.position.set(0, 0.32, 0.16);
        neck.rotation.x = 0.5;
        const head = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 0.64, 10), coatMat));
        head.rotation.x = Math.PI / 2 + 0.32;
        head.position.set(0, 0.62, 0.56);
        const muzzle = sh(new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), bellyMat));
        muzzle.scale.set(1.0, 0.88, 1.15);
        muzzle.position.set(0, 0.52, 0.84);
        [-0.08, 0.08].forEach(ex => {
          const ear = sh(new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.2, 5), coatMat));
          ear.position.set(ex, 0.82, 0.36);
          ear.rotation.x = 0.15;
          neckPivot.add(ear);
          parts.ears.push(ear);
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshBasicMaterial({ color: 0x161210 }));
          eye.position.set(ex * 1.4, 0.66, 0.56);
          neckPivot.add(eye);
        });
        // Multi-tuft flowing mane
        for (let m = 0; m < 4; m++) {
          const tuft = sh(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.16), maneMat));
          tuft.position.set(0, 0.2 + m * 0.19, 0.0 + m * 0.09);
          tuft.rotation.x = 0.45;
          neckPivot.add(tuft);
        }
        neckPivot.add(neck, head, muzzle);
        parts.neck = neckPivot;
        // Flowing animated tail pivot
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0, 1.2, -0.98);
        const tailUpper = sh(new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.72, 7), maneMat));
        tailUpper.position.set(0, -0.32, -0.14);
        tailUpper.rotation.x = 0.32;
        tailPivot.add(tailUpper);
        parts.tail = tailPivot;
        bodyPivot.add(barrel, chestBall, haunch, blanket, trim, saddle, pommel, cantle, neckPivot, tailPivot);
        [[-0.24, 0.58], [0.24, 0.58], [-0.25, -0.66], [0.25, -0.66]].forEach(([lx, lz]) => {
          const p = new THREE.Group();
          p.position.set(lx, 0.9, lz);
          const upper = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.48, 8), coatMat));
          upper.position.y = -0.24;
          const lower = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.4, 8), coatMat));
          lower.position.y = -0.66;
          const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.086, 0.11, 8), maneMat);
          hoof.position.y = -0.84;
          p.add(upper, lower, hoof);
          bodyPivot.add(p);
          parts.legs.push(p);
        });
        parts.shadow = makeContactShadow(0.75, 1.25, 0.46);
        g.add(parts.shadow);
      } else if (mountId === 'wolf') {
        const furMat = matStd(0x4b5563, 0.94);
        const ruffMat = matStd(0x7c8594, 0.96);
        const darkMat = matStd(0x28303b, 0.94);
        const harnessMat = matStd(0x4a2f18, 0.78);
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe3b959 });
        // Muscular athletic torso + deep chest
        const torso = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 1.28, 12), furMat));
        torso.rotation.x = Math.PI / 2;
        torso.scale.set(1.12, 1.0, 1.05);
        torso.position.set(0, 0.9, -0.08);
        const chest = sh(new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), ruffMat));
        chest.scale.set(1.06, 0.96, 0.92);
        chest.position.set(0, 0.96, 0.46);
        const rump = sh(new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), furMat));
        rump.position.set(0, 0.88, -0.68);
        // Layered ruff fur spikes
        for (let r = 0; r < 6; r++) {
          const a = (r / 6) * Math.PI * 2;
          const tuft = sh(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 5), ruffMat));
          tuft.position.set(Math.sin(a) * 0.34, 0.96 + Math.cos(a) * 0.28, 0.56);
          tuft.rotation.x = -Math.PI / 2 - 0.35;
          tuft.rotation.z = -a * 0.35;
          bodyPivot.add(tuft);
        }
        // Leather riding harness
        const strap = sh(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.045, 6, 14), harnessMat));
        strap.position.set(0, 0.9, -0.08);
        const saddlePad = sh(new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.1, 0.56), matStd(0x283630, 0.9)));
        saddlePad.position.set(0, 1.24, -0.08);
        // Sculpted dire wolf head & muzzle
        const neckPivot = new THREE.Group();
        neckPivot.position.set(0, 1.14, 0.72);
        const head = sh(new THREE.Mesh(new THREE.SphereGeometry(0.31, 10, 8), furMat));
        head.scale.set(1.06, 0.92, 1.12);
        head.position.set(0, 0.14, 0.2);
        const snout = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 0.44, 8), ruffMat));
        snout.rotation.x = Math.PI / 2;
        snout.position.set(0, 0.08, 0.52);
        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), darkMat);
        nose.position.set(0, 0.1, 0.74);
        [-0.19, 0.19].forEach(ex => {
          const ear = sh(new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.3, 4), darkMat));
          ear.position.set(ex, 0.44, 0.12);
          ear.rotation.z = -ex * 0.55;
          neckPivot.add(ear);
          parts.ears.push(ear);
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.052, 6, 6), eyeMat);
          eye.position.set(ex * 0.85, 0.2, 0.44);
          neckPivot.add(eye);
        });
        neckPivot.add(head, snout, nose);
        parts.neck = neckPivot;
        // Bushy animated tail
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0, 0.98, -0.96);
        const tail = sh(new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.98, 7), ruffMat));
        tail.position.set(0, 0.1, -0.44);
        tail.rotation.x = -Math.PI / 2 + 0.35;
        tailPivot.add(tail);
        parts.tail = tailPivot;
        bodyPivot.add(torso, chest, rump, strap, saddlePad, neckPivot, tailPivot);
        [[-0.29, 0.52], [0.29, 0.52], [-0.28, -0.62], [0.28, -0.62]].forEach(([lx, lz]) => {
          const p = new THREE.Group();
          p.position.set(lx, 0.76, lz);
          const leg = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.085, 0.7, 8), furMat));
          leg.position.y = -0.35;
          const paw = sh(new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), darkMat));
          paw.scale.set(1.0, 0.6, 1.35);
          paw.position.set(0, -0.71, 0.05);
          p.add(leg, paw);
          bodyPivot.add(p);
          parts.legs.push(p);
        });
        parts.shadow = makeContactShadow(0.8, 1.22, 0.48);
        g.add(parts.shadow);
      } else if (mountId === 'dragon') {
        const scaleMat = matStd(0x16424a, 0.48, 0.38);
        const bellyMat = matStd(0xe3b959, 0.4, 0.42);
        const boneMat = matStd(0xcaa042, 0.45, 0.4);
        const wingMat = new THREE.MeshStandardMaterial({ color: 0x0f2e34, roughness: 0.65, side: THREE.DoubleSide });
        const emberMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
        // Rounded serpentine torso + armored golden belly
        const torso = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 1.65, 12), scaleMat));
        torso.rotation.x = Math.PI / 2;
        torso.scale.set(1.06, 1.0, 0.96);
        torso.position.set(0, 0.9, 0);
        const chest = sh(new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), scaleMat));
        chest.position.set(0, 0.92, 0.78);
        const belly = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 1.5, 10), bellyMat));
        belly.rotation.x = Math.PI / 2;
        belly.scale.set(1.05, 1.0, 0.55);
        belly.position.set(0, 0.62, 0.04);
        const coreGlow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), emberMat);
        coreGlow.position.set(0, 0.78, 0.98);
        // Ridged dorsal spine crest
        for (let i = 0; i < 6; i++) {
          const spike = sh(new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.28 + (i % 2) * 0.08, 4), bellyMat));
          spike.position.set(0, 1.32, 0.62 - i * 0.3);
          spike.rotation.x = -0.35;
          bodyPivot.add(spike);
        }
        // Arched curved neck & fierce horned head
        const neckPivot = new THREE.Group();
        neckPivot.position.set(0, 1.08, 0.86);
        const neck = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.94, 10), scaleMat));
        neck.position.set(0, 0.36, 0.22);
        neck.rotation.x = 0.56;
        const head = sh(new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.92, 6), scaleMat));
        head.rotation.x = Math.PI / 2 + 0.12;
        head.scale.set(1.15, 1.0, 0.82);
        head.position.set(0, 0.66, 0.68);
        [-0.2, 0.2].forEach(hx => {
          const horn = sh(new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.56, 5), boneMat));
          horn.position.set(hx, 0.94, 0.34);
          horn.rotation.x = -0.78;
          horn.rotation.z = -hx * 0.6;
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), emberMat);
          eye.position.set(hx * 0.88, 0.74, 0.68);
          neckPivot.add(horn, eye);
        });
        neckPivot.add(neck, head);
        parts.neck = neckPivot;
        // Swept multi-panel membrane wings with golden wing bones
        [-1, 1].forEach(side => {
          const wPivot = new THREE.Group();
          wPivot.position.set(side * 0.42, 1.12, 0.26);
          const innerMem = sh(new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 1.18), wingMat));
          innerMem.position.set(side * 0.68, 0, -0.18);
          innerMem.rotation.y = -side * 0.08;
          const outerMem = sh(new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.045, 0.92), wingMat));
          outerMem.position.set(side * 1.82, 0.04, -0.08);
          outerMem.rotation.y = -side * 0.14;
          const mainBone = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.55, 6), boneMat));
          mainBone.rotation.z = Math.PI / 2;
          mainBone.position.set(side * 1.24, 0.04, 0.34);
          mainBone.rotation.y = -side * 0.14;
          const midRib = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 1.15, 5), boneMat));
          midRib.rotation.x = Math.PI / 2;
          midRib.position.set(side * 1.18, 0.03, -0.18);
          midRib.rotation.z = -side * 0.18;
          wPivot.add(innerMem, outerMem, mainBone, midRib);
          bodyPivot.add(wPivot);
          parts.wings.push({ pivot: wPivot, side });
        });
        // Long undulating spiked tail
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0, 0.88, -0.82);
        const tail = sh(new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.75, 7), scaleMat));
        tail.position.set(0, -0.02, -0.86);
        tail.rotation.x = -Math.PI / 2 + 0.08;
        const tailTip = sh(new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 4), bellyMat));
        tailTip.rotation.x = -Math.PI / 2;
        tailTip.position.set(0, 0.04, -1.72);
        tailPivot.add(tail, tailTip);
        parts.tail = tailPivot;
        bodyPivot.add(torso, chest, belly, coreGlow, neckPivot, tailPivot);
        parts.shadow = makeContactShadow(1.35, 1.6, 0.34);
        g.add(parts.shadow);
      }

      return {
        id: mountId,
        def,
        group: g,
        parts,
        phase: 0,
        animate(dt, elapsed, moving, speed) {
          this.phase += dt * (moving ? (4.4 + speed * 0.62) : 2.2);
          if (this.parts.wheels.length) {
            const spin = moving ? dt * speed * 2.15 : 0;
            this.parts.wheels.forEach(w => { w.rotation.x += spin; });
            this.parts.bodyPivot.rotation.z = moving ? Math.sin(elapsed * 4.5) * 0.035 : 0;
          }
          if (this.parts.legs.length) {
            const amp = moving ? (mountId === 'horse' ? 0.62 : 0.68) : 0.04;
            this.parts.legs.forEach((leg, i) => {
              const offset = mountId === 'wolf'
                ? (i < 2 ? 0 : Math.PI * 0.85) // heavy bounding gait
                : ((i === 0 || i === 3) ? 0 : Math.PI); // smooth horse gallop
              leg.rotation.x = Math.sin(this.phase + offset) * amp;
            });
            if (this.parts.neck) {
              this.parts.neck.rotation.x = moving ? Math.sin(this.phase * 1.0) * 0.09 : Math.sin(elapsed * 2) * 0.03;
            }
          }
          if (this.parts.wings.length) {
            const flap = Math.sin(elapsed * (moving ? 5.8 : 3.1));
            this.parts.wings.forEach(w => {
              w.pivot.rotation.z = w.side * (0.16 + flap * 0.44);
            });
            this.parts.bodyPivot.rotation.z = moving ? Math.sin(elapsed * 1.9) * 0.06 : 0;
            if (this.parts.neck) {
              this.parts.neck.rotation.x = Math.sin(elapsed * 2.6) * 0.06;
            }
          }
          if (this.parts.tail) {
            this.parts.tail.rotation.y = Math.sin(elapsed * (moving ? 7.8 : 2.8)) * (mountId === 'dragon' ? 0.28 : 0.34);
          }
          if (this.parts.shadow && this.def.hoverY > 0) {
            // Keep dragon's contact shadow grounded beneath hover height
            this.parts.shadow.position.y = 0.03 - this.def.hoverY - Math.sin(elapsed * 3.1) * 0.14;
          }
        }
      };
    }

    function syncPlayerMountMesh() {
      const wantId = (player && player.mounted && player.activeMount) ? player.activeMount : null;
      if (activeMountMeshId === wantId) return;
      if (activeMountObj) {
        worldGroup.remove(activeMountObj.group);
        disposeObject3D(activeMountObj.group);
        activeMountObj = null;
      }
      activeMountMeshId = wantId;
      if (wantId) {
        activeMountObj = createMountMesh(wantId);
        if (activeMountObj) worldGroup.add(activeMountObj.group);
      }
    }

    function dismountPlayer(reason, silent = false) {
      if (!player || !player.mounted) return;
      player.mounted = false;
      syncPlayerMountMesh();
      recomputeMaxHp();
      if (!silent && reason) addFloatMsg(player.x, 2.3, player.z, reason, '#a7b8ad');
      updateHUD();
      renderBag();
    }

    function toggleMount() {
      if (!player || gameMode !== 'playing') return;
      if (!player.activeMount) {
        addFloatMsg(player.x, 2.3, player.z, 'No mount owned — visit the Market (K)', '#e3b959');
        return;
      }
      const def = findMountDef(player.activeMount);
      if (!def) return;
      if (player.mounted) {
        dismountPlayer(`Dismounted ${def.name}`);
        AudioSys.click();
      } else {
        if (player.swimming && !def.canFlyOverWater) {
          addFloatMsg(player.x, 2.3, player.z, `${def.name} can't be summoned in deep water`, '#e0544e');
          return;
        }
        if (player.stance !== 'stand') standUp(true);
        player.mounted = true;
        player.swimming = false;
        syncPlayerMountMesh();
        recomputeMaxHp();
        AudioSys.craft();
        addFloatMsg(player.x, 2.6, player.z, `${def.icon} Mounted ${def.name}! (+${Math.round(def.speedBonus * 100)}% speed)`, '#e3b959');
        updateHUD();
        renderBag();
      }
    }

    function createPineTree(x, z, scale = 1, parent = worldGroup, chunkKeyStr = null, localId = -1, elder = false) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.scale.setScalar(scale);
      const isLow = gameSettings.quality === 'low';
      const trunk = new THREE.Mesh(chunkAssets.trunkGeo, elder ? chunkAssets.elderTrunkMat : chunkAssets.trunkMat);
      trunk.position.y = 1.1; trunk.castShadow = !isLow; trunk.receiveShadow = !isLow;
      g.add(trunk);
      const lMats = elder ? chunkAssets.elderLeafMats : chunkAssets.leafMats;
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(chunkAssets.coneGeos[i], lMats[i]);
        cone.position.y = 2.6 + i * 1.35;
        cone.castShadow = !isLow; cone.receiveShadow = !isLow;
        g.add(cone);
      }
      parent.add(g);
      return { mesh: g, x, z, hp: elder ? 4 : 3, maxHp: elder ? 4 : 3, alive: true, respawnTimer: 0, shake: 0, scale, elder, chunkKey: chunkKeyStr, localId };
    }

    function createRock(x, z, scale = 1, parent = worldGroup, chunkKeyStr = null, localId = -1, rotY = 0) {
      const isLow = gameSettings.quality === 'low';
      const m = new THREE.Mesh(chunkAssets.rockGeo, chunkAssets.rockMat);
      m.position.set(x, 0.45 * scale, z);
      m.scale.set(1.15 * scale, 0.8 * scale, 1.0 * scale);
      m.rotation.set(rotY * 0.3, rotY, rotY * 0.15);
      m.castShadow = !isLow; m.receiveShadow = !isLow;
      parent.add(m);
      return { mesh: m, x, z, hp: 3, maxHp: 3, alive: true, respawnTimer: 0, shake: 0, scale, chunkKey: chunkKeyStr, localId };
    }

    function createBerryBush(x, z, parent = worldGroup, chunkKeyStr = null, localId = -1) {
      const isLow = gameSettings.quality === 'low';
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const leaf = new THREE.Mesh(chunkAssets.bushGeo, chunkAssets.bushMat);
      leaf.position.y = 0.52; leaf.scale.set(1.1, 0.82, 1.05);
      leaf.castShadow = !isLow; leaf.receiveShadow = !isLow;
      g.add(leaf);
      const berries = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const b = new THREE.Mesh(chunkAssets.berryGeo, chunkAssets.berryMat);
        b.position.set(Math.cos(a) * 0.62, 0.58 + (i % 2) * 0.16, Math.sin(a) * 0.62);
        g.add(b); berries.push(b);
      }
      parent.add(g);
      return { mesh: g, berries, x, z, hasBerries: true, respawnTimer: 0, chunkKey: chunkKeyStr, localId };
    }

    function createFish(x, z, parent = worldGroup, opts = {}) {
      const g = new THREE.Group();
      // Streamlined trout/river-fish silhouette facing +Z
      const body = new THREE.Mesh(chunkAssets.fishBodyGeo, chunkAssets.fishBodyMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(0.56, 1.0, 0.92);
      const belly = new THREE.Mesh(chunkAssets.fishBellyGeo, chunkAssets.fishBellyMat);
      belly.scale.set(0.46, 0.48, 1.85);
      belly.position.set(0, -0.055, 0.05);
      // Dorsal ridge fin
      const dorsal = new THREE.Mesh(chunkAssets.fishDorsalGeo, chunkAssets.fishTailMat);
      dorsal.scale.set(0.24, 1.0, 1.15);
      dorsal.rotation.x = -0.58;
      dorsal.position.set(0, 0.155, -0.02);
      // Forked wagging tail pivot
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0, -0.33);
      const tailTop = new THREE.Mesh(chunkAssets.fishTailGeo, chunkAssets.fishTailMat);
      tailTop.scale.set(0.22, 1.0, 0.95);
      tailTop.rotation.x = -Math.PI / 2 - 0.48;
      tailTop.position.set(0, 0.068, -0.105);
      const tailBot = new THREE.Mesh(chunkAssets.fishTailGeo, chunkAssets.fishTailMat);
      tailBot.scale.set(0.22, 1.0, 0.95);
      tailBot.rotation.x = -Math.PI / 2 + 0.48;
      tailBot.position.set(0, -0.068, -0.105);
      tailPivot.add(tailTop, tailBot);
      // Paired pectoral fins + dark eyes
      [-1, 1].forEach(side => {
        const fin = new THREE.Mesh(chunkAssets.fishPecGeo, chunkAssets.fishTailMat);
        fin.scale.set(0.25, 1.0, 0.85);
        fin.position.set(side * 0.088, -0.025, 0.10);
        fin.rotation.set(-0.25, side * 0.55, -side * 1.12);
        const eye = new THREE.Mesh(chunkAssets.fishEyeGeo, chunkAssets.fishEyeMat);
        eye.position.set(side * 0.066, 0.036, 0.245);
        g.add(fin, eye);
      });
      g.add(body, belly, dorsal, tailPivot);
      g.position.set(x, 0.12, z);
      parent.add(g);
      return {
        mesh: g, tailPivot, x, z,
        minZ: opts.minZ ?? (z - 16), maxZ: opts.maxZ ?? (z + 16),
        dir: opts.dir ?? (Math.random() > 0.5 ? 1 : -1),
        speed: opts.speed ?? (1.8 + Math.random() * 1.4),
        alive: true, respawnTimer: 0,
        phase: opts.phase ?? (Math.random() * 6),
      };
    }

    function buildChunkRiverGeometry(minZ, maxZ, segs) {
      const addStrip = (xOffset, width, y, mat, parent, disposables) => {
        const positions = [];
        const indices = [];
        for (let i = 0; i <= segs; i++) {
          const z = minZ + ((maxZ - minZ) * i) / segs;
          const cx = riverCenterX(z) + xOffset;
          positions.push(cx - width / 2, y, z, cx + width / 2, y, z);
          if (i < segs) {
            const v = i * 2;
            indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        parent.add(mesh);
        disposables.push(geo);
      };
      return addStrip;
    }

    function buildChunkMesh(cx, cz) {
      const data = generateChunkData(cx, cz);
      const group = new THREE.Group();
      const disposables = [];
      const isLow = gameSettings.quality === 'low';

      // Biome-tinted ground tile (shared geometry & cached material)
      const ground = new THREE.Mesh(chunkAssets.groundGeo, getGroundMatForBiome(data.biome));
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
      ground.receiveShadow = !isLow;
      group.add(ground);

      // Seamless curved river strip (only for chunks touched by the river)
      if (chunkHasRiver(cx, cz)) {
        const addStrip = buildChunkRiverGeometry(data.minZ - 0.1, data.maxZ + 0.1, 8);
        addStrip(-(RIVER_HALF_W + 0.6), 2.2, 0.02, chunkAssets.sandMat, group, disposables);
        addStrip(+(RIVER_HALF_W + 0.6), 2.2, 0.02, chunkAssets.sandMat, group, disposables);
        addStrip(0, RIVER_HALF_W * 2, 0.05, sharedWaterMat, group, disposables);
        addStrip(0, RIVER_HALF_W * 1.3, 0.035, chunkAssets.deepMidMat, group, disposables);
        addStrip(0, RIVER_HALF_W * 0.62, 0.045, chunkAssets.deepCoreMat, group, disposables);
      }

      // Far-wilderness landmarks (ancient ruin ring or elder monolith)
      for (const lm of data.landmarks) {
        if (lm.type === 'elder_monolith') {
          const mono = new THREE.Mesh(chunkAssets.monolithGeo, chunkAssets.monolithMat);
          mono.position.set(lm.x, 2.6, lm.z);
          mono.castShadow = !isLow; mono.receiveShadow = !isLow;
          group.add(mono);
          const rune = new THREE.Mesh(chunkAssets.runeGeo, chunkAssets.runeMat);
          rune.position.set(lm.x, 2.8, lm.z + 0.62);
          group.add(rune);
        } else {
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            const px = lm.x + Math.cos(a) * lm.radius;
            const pz = lm.z + Math.sin(a) * lm.radius;
            const pillar = new THREE.Mesh(chunkAssets.pillarGeo, chunkAssets.pillarMat);
            pillar.position.set(px, 1.9, pz);
            pillar.castShadow = !isLow; pillar.receiveShadow = !isLow;
            group.add(pillar);
            if (p % 2 === 0) {
              const rune = new THREE.Mesh(chunkAssets.runeGeo, chunkAssets.runeMat);
              rune.position.set(px, 2.2, pz);
              group.add(rune);
            }
          }
        }
      }

      // Deterministic resources with saved deltas applied
      const cTrees = data.trees.map(spec => {
        const t = createPineTree(spec.x, spec.z, spec.scale, group, data.key, spec.id, !!spec.elder);
        const timer = getDeltaTimer(worldDeltas, data.key, 't', spec.id);
        if (timer > 0) { t.alive = false; t.respawnTimer = timer; t.mesh.visible = false; }
        return t;
      });
      const cRocks = data.rocks.map(spec => {
        const r = createRock(spec.x, spec.z, spec.scale, group, data.key, spec.id, spec.rotY);
        const timer = getDeltaTimer(worldDeltas, data.key, 'r', spec.id);
        if (timer > 0) { r.alive = false; r.respawnTimer = timer; r.mesh.visible = false; }
        return r;
      });
      const cBushes = data.bushes.map(spec => {
        const b = createBerryBush(spec.x, spec.z, group, data.key, spec.id);
        const timer = getDeltaTimer(worldDeltas, data.key, 'b', spec.id);
        if (timer > 0) { b.hasBerries = false; b.respawnTimer = timer; b.berries.forEach(bm => { bm.visible = false; }); }
        return b;
      });
      const cFishes = data.fishes.map(spec =>
        createFish(spec.x, spec.z, group, {
          minZ: data.minZ + 2, maxZ: data.maxZ - 2,
          dir: spec.dir, speed: spec.speed, phase: spec.phase,
        })
      );

      worldGroup.add(group);
      return {
        cx, cz, key: data.key, biome: data.biome, group, disposables,
        trees: cTrees, rocks: cRocks, bushes: cBushes, fishes: cFishes,
        landmarks: data.landmarks,
      };
    }

    function unloadChunk(key) {
      const ch = loadedChunks.get(key);
      if (!ch) return;
      worldGroup.remove(ch.group);
      for (let i = 0; i < ch.disposables.length; i++) {
        ch.disposables[i].dispose();
      }
      loadedChunks.delete(key);
    }

    function clearAllChunks() {
      for (const key of Array.from(loadedChunks.keys())) {
        unloadChunk(key);
      }
      trees = []; rocks = []; bushes = []; fishes = [];
      lastPlayerChunkKey = '';
    }

    function rebuildChunkEntityLists() {
      trees = []; rocks = []; bushes = []; fishes = [];
      for (const ch of loadedChunks.values()) {
        for (let i = 0; i < ch.trees.length; i++) trees.push(ch.trees[i]);
        for (let i = 0; i < ch.rocks.length; i++) rocks.push(ch.rocks[i]);
        for (let i = 0; i < ch.bushes.length; i++) bushes.push(ch.bushes[i]);
        for (let i = 0; i < ch.fishes.length; i++) fishes.push(ch.fishes[i]);
      }
    }

    function updateChunkStreaming(force = false) {
      if (!chunkAssets || !player) return;
      const { cx, cz } = worldToChunk(player.x, player.z);
      const key = chunkKey(cx, cz);
      if (!force && key === lastPlayerChunkKey) return;
      lastPlayerChunkKey = key;

      const rad = getActiveChunkRadius();
      const needed = new Set();
      for (let dx = -rad; dx <= rad; dx++) {
        for (let dz = -rad; dz <= rad; dz++) {
          const ncx = cx + dx, ncz = cz + dz;
          const nkey = chunkKey(ncx, ncz);
          needed.add(nkey);
          if (!loadedChunks.has(nkey)) {
            loadedChunks.set(nkey, buildChunkMesh(ncx, ncz));
          }
        }
      }
      for (const existingKey of Array.from(loadedChunks.keys())) {
        if (!needed.has(existingKey)) {
          unloadChunk(existingKey);
        }
      }
      rebuildChunkEntityLists();
    }

    // ---------- Night monsters (danger zone: spiders & wild boars) ----------
    function createSpider(x, z) {
      const g = new THREE.Group();
      const bodyMat = matStd(0x241a2e, 0.7, 0.15);
      const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), bodyMat);
      abdomen.scale.set(1, 0.75, 1.25); abdomen.position.set(0, 0.42, -0.2); abdomen.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 8), bodyMat);
      head.position.set(0, 0.4, 0.34); head.castShadow = true;
      g.add(abdomen, head);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3548 });
      [-0.11, 0.11].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), eyeMat);
        eye.position.set(ex, 0.48, 0.58);
        g.add(eye);
      });
      const legs = [];
      [-1, 1].forEach(side => {
        for (let i = 0; i < 4; i++) {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.18, 0.4, 0.32 - i * 0.22);
          pivot.rotation.y = (i - 1.5) * 0.38 * side;
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.018, 0.9, 5), bodyMat);
          leg.rotation.z = side * 1.0;
          leg.position.set(side * 0.38, -0.16, 0);
          leg.castShadow = true;
          pivot.add(leg);
          g.add(pivot);
          legs.push(pivot);
        }
      });
      g.position.set(x, 0, z);
      worldGroup.add(g);
      const hp = nightCreatureMaxHp('spider', player.level);
      return { type: 'spider', mesh: g, legs, x, z, rotY: 0, hp, maxHp: hp, attackCooldown: 0, wanderPhase: Math.random() * 6.28, fleeTimer: 0 };
    }

    function createWildBoar(x, z) {
      const g = new THREE.Group();
      const furMat = matStd(0x4a3421, 0.92);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.85, 1.5), furMat);
      body.position.y = 0.72; body.castShadow = true;
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.38, 0.45), matStd(0x6b4a33, 0.85));
      snout.position.set(0, 0.62, 0.9); snout.castShadow = true;
      g.add(body, snout);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
      [-0.22, 0.22].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), eyeMat);
        eye.position.set(ex, 0.88, 0.78);
        g.add(eye);
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.4, 5), matStd(0xfef3c7, 0.35));
        tusk.position.set(ex * 1.4, 0.58, 1.05);
        tusk.rotation.x = 0.65;
        g.add(tusk);
      });
      const legs = [];
      [[-0.34, 0.47], [0.34, 0.47], [-0.34, -0.47], [0.34, -0.47]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.22), furMat);
        leg.position.set(lx, 0.25, lz); leg.castShadow = true;
        g.add(leg); legs.push(leg);
      });
      g.position.set(x, 0, z);
      worldGroup.add(g);
      const hp = nightCreatureMaxHp('boar', player.level);
      return { type: 'boar', mesh: g, legs, x, z, rotY: 0, hp, maxHp: hp, attackCooldown: 0, wanderPhase: Math.random() * 6.28, fleeTimer: 0 };
    }

    function packHash(cx, cz) {
      let h = (cx * 374761393 + cz * 668265263) | 0;
      h = ((h ^ (h >> 13)) * 1274126177) | 0;
      return ((h ^ (h >> 16)) >>> 0) / 4294967295;
    }

    function updateForestPacks() {
      // Sparse proximity-triggered monster groups everywhere outside the safe zone (max 2 packs nearby)
      const activePackIds = new Set();
      for (const m of monsters) {
        if (m.isPack && m.packId) activePackIds.add(m.packId);
      }
      const pChunk = worldToChunk(player.x, player.z);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (activePackIds.size >= 2) return;
          const cx = pChunk.cx + dx;
          const cz = pChunk.cz + dz;
          const pk = `${cx},${cz}`;
          if (activePackIds.has(pk) || spawnedPackChunks.has(pk)) continue;
          const cd = packCooldowns.get(pk) || 0;
          if (elapsedTime < cd) continue;
          // ~30% of outer chunks get a small pack (not exaggerated!)
          const h1 = packHash(cx, cz);
          if (h1 > 0.32) continue;
          const h2 = packHash(cx + 17, cz - 29);
          const h3 = packHash(cx - 41, cz + 13);
          const px = cx * CHUNK_SIZE + (h2 - 0.5) * 24;
          const pz = cz * CHUNK_SIZE + (h3 - 0.5) * 24;
          if (Math.hypot(px, pz) < 34 || isSafeZone(px, pz) || isRiverAt(px, pz)) continue;
          if (Math.hypot(px - player.x, pz - player.z) > 58) continue;
          const count = h1 < 0.14 ? 3 : 2;
          const spawnBiome = getBiomeForCoords(px, pz);
          for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2 + h2 * 3;
            const sx = px + Math.cos(ang) * 2.1;
            const sz = pz + Math.sin(ang) * 2.1;
            if (isSafeZone(sx, sz) || isRiverAt(sx, sz)) continue;
            const m = i === 0 ? createWildBoar(sx, sz) : createSpider(sx, sz);
            m.maxHp = Math.round(m.maxHp * spawnBiome.monsterHpMult);
            m.hp = m.maxHp;
            m.biomeDmgBonus = spawnBiome.monsterDmgBonus;
            m.biomeXpMult = spawnBiome.xpMult;
            m.biomeDropChance = spawnBiome.dropChance;
            m.isPack = true;
            m.packId = pk;
            m.homeX = px;
            m.homeZ = pz;
            m.aggro = false;
            monsters.push(m);
          }
          spawnedPackChunks.add(pk);
          activePackIds.add(pk);
        }
      }
      // Clean up far-away un-aggroed packs so distant chunks stay light
      for (let i = monsters.length - 1; i >= 0; i--) {
        const m = monsters[i];
        if (!m.isPack) continue;
        if (Math.hypot(m.homeX - player.x, m.homeZ - player.z) > 72) {
          spawnedPackChunks.delete(m.packId);
          worldGroup.remove(m.mesh);
          disposeObject3D(m.mesh);
          monsters.splice(i, 1);
        }
      }
    }

    function alertPack(packId) {
      let alerted = false;
      for (const m of monsters) {
        if (m.isPack && m.packId === packId && !m.aggro) {
          m.aggro = true;
          alerted = true;
        }
      }
      if (alerted) {
        AudioSys.telegraph();
        addFloatMsg(player.x, 2.7, player.z, 'Pack alerted!', '#dd8a3e');
      }
    }

    function updateMonsters(dt) {
      const night = isNightNow();
      const playerSafe = isSafeZone(player.x, player.z) || isInFlareField(player.x, player.z);
      const bloodMoon = bloodMoonActive(dayNumber, timeOfDay) || (forcedBloodMoonDay === dayNumber && isNightNow());
      const biome = getBiomeForCoords(player.x, player.z);
      updateForestPacks();
      // Spawn at night, only outside the safe line, on a ring around the player
      if (night && !playerSafe) {
        monsterSpawnTimer -= dt;
        const maxM = Math.min(bloodMoon ? 10 : 8, 2 + Math.floor(player.level / 15) + (bloodMoon ? 2 : 0) + biome.monsterCapBonus);
        const nightCount = monsters.filter(m => !m.isPack).length;
        if (monsterSpawnTimer <= 0 && nightCount < maxM) {
          monsterSpawnTimer = bloodMoon ? 2.6 + Math.random() * 2.0 : Math.max(2.5, 5 - biome.monsterCapBonus * 0.7) + Math.random() * 3.5;
          for (let tries = 0; tries < 6; tries++) {
            const a = Math.random() * Math.PI * 2;
            const d = 14 + Math.random() * 6;
            const sx = player.x + Math.cos(a) * d;
            const sz = player.z + Math.sin(a) * d;
            if (isSafeZone(sx, sz) || isInFlareField(sx, sz) || isRiverAt(sx, sz)) continue; // never spawn inside a refuge or river
            const spawnBiome = getBiomeForCoords(sx, sz);
            const m = Math.random() < 0.6 ? createSpider(sx, sz) : createWildBoar(sx, sz);
            m.maxHp = Math.round(m.maxHp * spawnBiome.monsterHpMult);
            m.hp = m.maxHp;
            m.biomeDmgBonus = spawnBiome.monsterDmgBonus;
            m.biomeXpMult = spawnBiome.xpMult;
            m.biomeDropChance = spawnBiome.dropChance;
            monsters.push(m);
            break;
          }
        }
      }
      for (let i = monsters.length - 1; i >= 0; i--) {
        const m = monsters[i];
        const dx = player.x - m.x, dz = player.z - m.z;
        const distP = Math.hypot(dx, dz);
        let mx = 0, mz = 0, spd = 0;
        let canStrike = false;
        if (m.isPack) {
          const distHome = Math.hypot(m.x - m.homeX, m.z - m.homeZ);
          if (!playerSafe && !m.aggro && distP < 10.5) alertPack(m.packId);
          if (m.aggro && (playerSafe || distP > 24 || distHome > 26)) m.aggro = false;
          if (m.aggro && !playerSafe && distP > 0.01) {
            mx = dx / distP; mz = dz / distP;
            spd = m.type === 'spider' ? 4.4 : 3.5;
            m.rotY = Math.atan2(mx, mz);
            canStrike = true;
          } else if (distHome > 3.2) {
            const hx = m.homeX - m.x, hz = m.homeZ - m.z;
            mx = hx / distHome; mz = hz / distHome;
            spd = 2.6;
            m.rotY = Math.atan2(mx, mz);
          } else {
            m.wanderPhase += dt * 0.55;
            const tx = m.homeX + Math.sin(m.wanderPhase) * 2.2;
            const tz = m.homeZ + Math.cos(m.wanderPhase * 0.85) * 2.2;
            const vx = tx - m.x, vz = tz - m.z;
            const vd = Math.hypot(vx, vz);
            if (vd > 0.2) {
              mx = vx / vd; mz = vz / vd;
              spd = 0.9;
              m.rotY = Math.atan2(mx, mz);
            }
          }
        } else if (!night || playerSafe) {
          // Daybreak or player reached safety: flee away and despawn
          m.fleeTimer += dt;
          if (distP > 0.01) { mx = -dx / distP; mz = -dz / distP; }
          spd = m.type === 'spider' ? 5 : 4;
          m.rotY = Math.atan2(mx, mz);
          if (m.fleeTimer > 4 || distP > 30) {
            worldGroup.remove(m.mesh);
            disposeObject3D(m.mesh);
            monsters.splice(i, 1);
            continue;
          }
        } else if (distP < 20 && distP > 0.01) {
          mx = dx / distP; mz = dz / distP;
          spd = m.type === 'spider' ? 4.6 : 3.6;
          m.rotY = Math.atan2(mx, mz);
          canStrike = true;
        } else {
          m.wanderPhase += dt * 0.7;
          mx = Math.sin(m.wanderPhase); mz = Math.cos(m.wanderPhase * 0.9);
          spd = 1.4;
          m.rotY = Math.atan2(mx, mz);
        }
        if (spd > 0) {
          if (m.freezeTimer > 0) {
            m.freezeTimer = Math.max(0, m.freezeTimer - dt);
            spd *= 0.28;
          }
          let nx = m.x + mx * spd * dt;
          let nz = m.z + mz * spd * dt;
          const resolved = resolveWorldCollision(nx, nz, m.type === 'spider' ? 0.55 : 0.8, false);
          nx = resolved.x; nz = resolved.z;
          // The safe line stops them: slide along it instead of entering camp
          if ((isSafeZone(nx, nz) || isInFlareField(nx, nz)) && !(isSafeZone(m.x, m.z) || isInFlareField(m.x, m.z))) {
            if (!isSafeZone(nx, m.z) && !isInFlareField(nx, m.z)) nz = m.z;
            else if (!isSafeZone(m.x, nz) && !isInFlareField(m.x, nz)) nx = m.x;
            else { nx = m.x; nz = m.z; }
          }
          m.x = nx; m.z = nz;
        }
        m.attackCooldown = Math.max(0, m.attackCooldown - dt);
        m.telegraphTimer = Math.max(0, (m.telegraphTimer || 0) - dt);
        const attackRange = m.type === 'spider' ? 1.7 : 2.1;
        // Legible wind-up telegraph before a bite lands so the player can dodge or strike back
        if (canStrike && !playerSafe && distP < attackRange && m.attackCooldown <= 0 && !m.telegraphing) {
          m.telegraphing = true;
          m.telegraphTimer = 0.42;
          AudioSys.telegraph();
        }
        if (m.telegraphing) {
          if (!canStrike || playerSafe || distP > attackRange + 0.9) {
            m.telegraphing = false;
            m.telegraphTimer = 0;
          } else if (m.telegraphTimer <= 0) {
            m.telegraphing = false;
            m.attackCooldown = 1.25;
            const dmg = nightCreatureDamage(m.type, player.level, bloodMoon) + (m.biomeDmgBonus || 0);
            player.hp = Math.max(0, player.hp - dmg);
            screenShake = Math.max(screenShake, 0.18);
            AudioSys.hurt();
            addFloatMsg(player.x, 2.4, player.z, `-${dmg} HP`, '#fda4af');
            if (player.hp <= 0) showEndModal(false);
          }
        }
        const moving = spd > 0 && !m.telegraphing;
        const windupPitch = m.telegraphing ? -0.26 * Math.sin((1 - m.telegraphTimer / 0.42) * Math.PI) : 0;
        const windupScale = m.telegraphing ? 1 + 0.08 * Math.sin((1 - m.telegraphTimer / 0.42) * Math.PI) : 1;
        m.mesh.position.set(m.x, m.type === 'spider' && moving ? Math.abs(Math.sin(elapsedTime * 10 + m.wanderPhase)) * 0.05 : (m.telegraphing ? 0.08 : 0), m.z);
        m.mesh.rotation.y = m.rotY;
        m.mesh.rotation.x = windupPitch;
        m.mesh.scale.setScalar(windupScale);
        if (m.type === 'spider') m.mesh.rotation.z = moving ? Math.sin(elapsedTime * 10 + m.wanderPhase) * 0.05 : 0;
        const legSwing = moving ? Math.sin(elapsedTime * (m.type === 'spider' ? 20 : 11) + m.wanderPhase * 3) : 0;
        m.legs.forEach((leg, li) => { leg.rotation.x = legSwing * (li % 2 ? -0.4 : 0.4) * (m.type === 'spider' ? 1 : 0.7); });
      }
    }

    // ---------- Fellow survivors (Global / Private server population) ----------
    let companions = [];
    const BOT_LINES_GLOBAL = ['anyone got spare wood?', 'just hit lvl 12, lets go!', 'grinding boars tonight', 'nice cabin btw', 'trading stone at camp', 'swords are in the market btw', 'gg last night', 'careful, spiders after dark'];
    const BOT_LINES_PRIVATE = ['hey! you made it', 'ready to grind?', 'found a fish spot west', 'lets hit the boar later'];
    const RBAC_SESSION_KEY = 'wildbound_rbac_session';
    let syncState = 'local'; // 'local' | 'syncing' | 'saved' | 'error'
    let cloudSaveCache = null;
    let cloudSaveUpdatedMs = 0;
    let cloudSaveLoaded = false;
    let cloudSaveLoadedSlot = '';
    let lastCloudSaveAt = 0;
    let authPending = false;
    let authTimer = 0;
    let pendingAuthCb = null;
    let pendingStartCloudLoad = false;
    let pendingNewGameConfirm = false;
    let pendingNewGameTimer = 0;

    function getSessionToken() {
      return safeGetItem(RBAC_SESSION_KEY) || '';
    }
    function setSyncState(next) {
      syncState = next;
      setNetworkStatus(network.connected);
      const badge = document.getElementById('saveSyncStatus');
      if (badge) {
        badge.textContent = formatSyncStatusLabel(syncState);
        badge.style.color = syncState === 'saved' ? '#e3b959' : syncState === 'error' ? '#e0544e' : '#93a89c';
      }
    }
    function dismissSaveConflict() {
      const el = document.getElementById('saveConflictBar');
      if (el) el.remove();
    }
    function showSaveConflictBar(cloudSave, localSave, preferred) {
      dismissSaveConflict();
      const bar = document.createElement('div');
      bar.id = 'saveConflictBar';
      bar.setAttribute('role', 'alertdialog');
      bar.setAttribute('aria-label', 'Save conflict');
      const text = document.createElement('span');
      text.textContent = `Cloud ${formatSaveSummary(cloudSave)} vs Local ${formatSaveSummary(localSave)}`;
      const btnCloud = document.createElement('button');
      btnCloud.type = 'button';
      btnCloud.className = preferred === 'cloud' ? 'craft-btn' : 'save-ghost-btn';
      btnCloud.textContent = 'Use Cloud';
      const btnLocal = document.createElement('button');
      btnLocal.type = 'button';
      btnLocal.className = preferred === 'local' ? 'craft-btn' : 'save-ghost-btn';
      btnLocal.textContent = 'Use Local';
      btnCloud.addEventListener('click', () => {
        AudioSys.click();
        applySaveData(cloudSave);
        safeWriteJson(saveKeyFor(currentWorldKey()), cloudSave);
        setSyncState('saved');
        dismissSaveConflict();
        addFloatMsg(player.x, 2.6, player.z, `Loaded cloud save (${formatSaveSummary(cloudSave)})`, '#e3b959');
      });
      btnLocal.addEventListener('click', () => {
        AudioSys.click();
        applySaveData(localSave);
        saveGame(true);
        dismissSaveConflict();
        addFloatMsg(player.x, 2.6, player.z, `Kept local save (${formatSaveSummary(localSave)})`, '#e3b959');
      });
      bar.append(text, btnCloud, btnLocal);
      document.body.appendChild(bar);
    }

    const network = { socket: null, id: null, connected: false, sessionAuthed: false, sendTimer: 0, retryTimer: 0, retryCount: 0, boss: null, intentionalClose: false };
    function setNetworkStatus(online) {
      const dot = document.getElementById('chatStatus');
      const label = document.getElementById('chatRoomLabel');
      if (!dot || !label) return;
      dot.classList.toggle('online', online);
      dot.title = online ? 'Connected to multiplayer server' : 'Offline — local world';
      const roomTxt = online ? (selectedServer === 'private' ? `PRIVATE · ${roomCode || 'WILDBOUND-1'}` : 'GLOBAL · ONLINE') : 'OFFLINE · LOCAL WORLD';
      label.textContent = `${roomTxt} · ${formatSyncStatusLabel(syncState)}`;
    }
    function sendWsRaw(type, data = {}) {
      if (!network.socket || network.socket.readyState !== WebSocket.OPEN) return false;
      try {
        network.socket.send(JSON.stringify({ type, ...data }));
        return true;
      } catch {
        return false;
      }
    }
    function sendNetwork(type, data = {}) {
      if (!network.connected) return false;
      return sendWsRaw(type, data);
    }
    function requestCloudSaveLoad() {
      const tok = getSessionToken();
      if (!tok || !network.socket || network.socket.readyState !== WebSocket.OPEN) return false;
      const slot = safeSlotKey(selectedServer, roomCode);
      return sendWsRaw('save_load', { slot, sessionToken: tok });
    }
    function pushCloudSave(data, force = false) {
      const tok = getSessionToken();
      if (!tok || !network.sessionAuthed || !network.socket || network.socket.readyState !== WebSocket.OPEN) {
        if (syncState !== 'local') setSyncState('local');
        return false;
      }
      const now = Date.now();
      if (!force && now - lastCloudSaveAt < CLOUD_SAVE_MIN_INTERVAL_MS) return false;
      if (!isSaveWithinSizeLimit(data)) {
        setSyncState('error');
        return false;
      }
      const slot = safeSlotKey(selectedServer, roomCode);
      lastCloudSaveAt = now;
      setSyncState('syncing');
      return sendWsRaw('save_put', { slot, data, force: !!force, sessionToken: tok });
    }
    function deleteCloudSave() {
      const tok = getSessionToken();
      if (!tok || !network.socket || network.socket.readyState !== WebSocket.OPEN) return false;
      const slot = safeSlotKey(selectedServer, roomCode);
      return sendWsRaw('save_delete', { slot, sessionToken: tok });
    }
    function removeNetworkPeer(id) {
      const i = companions.findIndex(c => c.networkId === id);
      if (i < 0) return;
      const [c] = companions.splice(i, 1);
      worldGroup.remove(c.mesh);
      if (c.mountObj) { worldGroup.remove(c.mountObj.group); disposeObject3D(c.mountObj.group); }
      if (c.tag) c.tag.remove();
    }
    function addNetworkPeer(p) {
      if (!p || !p.id || p.id === network.id) return;
      let c = companions.find(x => x.networkId === p.id);
      if (!c) {
        c = createCompanion(String(p.name || 'Survivor').slice(0, 16), Number(p.x) || 0, Number(p.z) || 0, p.hero === 'scout' ? 0x9e7a9e : 0x7a9e7e, p.hero === 'scout' ? 'scout' : 'ranger');
        c.networkId = p.id;
        c.networkLevel = Number(p.level) || 1;
        c.tag.textContent = `${c.name} · Lv ${c.networkLevel}`;
        c.targetRotY = Number(p.rotY) || 0;
      }
      c.targetX = Number(p.x) || 0;
      c.targetZ = Number(p.z) || 0;
      c.targetRotY = Number(p.rotY) || 0;
      c.networkLevel = Number(p.level) || c.networkLevel || 1;
      const peerMountId = isMountId(p.mount) ? p.mount : null;
      if (c.mountId !== peerMountId) {
        if (c.mountObj) { worldGroup.remove(c.mountObj.group); disposeObject3D(c.mountObj.group); c.mountObj = null; }
        c.mountId = peerMountId;
        if (peerMountId) {
          c.mountObj = createMountMesh(peerMountId);
          if (c.mountObj) worldGroup.add(c.mountObj.group);
        }
      }
      c.tag.textContent = `${c.name} · Lv ${c.networkLevel}`;
    }
    function applyNetworkBoss(b) {
      if (!b) return;
      network.boss = b;
      player.bossTier = Number(b.tier) || 0;
      if (player.chapter < 6) return;
      if (!boarBoss && b.alive) boarBoss = createAlphaBoar(b.tier || 0);
      if (!boarBoss) return;
      if (boarBoss.tier !== b.tier) {
        worldGroup.remove(boarBoss.mesh);
        disposeObject3D(boarBoss.mesh);
        boarBoss = createAlphaBoar(b.tier || 0);
      }
      boarBoss.x = Number(b.x) || 17;
      boarBoss.z = Number(b.z) || -14;
      boarBoss.hp = Number(b.hp) || 0;
      boarBoss.maxHp = Number(b.maxHp) || boarBoss.maxHp;
      boarBoss.alive = !!b.alive;
      boarBoss.respawnTimer = Number(b.respawnTimer) || 0;
      boarBoss.mesh.position.set(boarBoss.x, 0, boarBoss.z);
      boarBoss.mesh.rotation.y = boarBoss.rotY = Number(b.rotY) || boarBoss.rotY || 0;
      boarBoss.mesh.visible = boarBoss.alive && isNightNow();
      document.getElementById('bossBarContainer').classList.toggle('hidden', !(boarBoss.alive && isNightNow()));
    }
    function handleNetworkMessage(msg) {
      if (msg.type === 'welcome') {
        network.id = msg.id;
        network.connected = true;
        network.retryCount = 0;
        setNetworkStatus(true);
        companions.filter(c => !c.networkId).forEach(c => {
          worldGroup.remove(c.mesh);
          disposeObject3D(c.mesh);
          if (c.mountObj) { worldGroup.remove(c.mountObj.group); disposeObject3D(c.mountObj.group); }
          if (c.tag) c.tag.remove();
        });
        companions = companions.filter(c => c.networkId);
        (msg.players || []).forEach(addNetworkPeer);
        if (msg.boss) applyNetworkBoss(msg.boss);
      } else if (msg.type === 'build_place') {
        // Ignored — freeform building disabled cleanly per user preference
      } else if (msg.type === 'build_remove' && buildRenderer) {
        buildRenderer.removePiece(buildDeltas, Number(msg.gx) || 0, Number(msg.gz) || 0, Number(msg.layer) || 0);
        saveGame(false);
      } else if (msg.type === 'build_error' && msg.error) {
        addFloatMsg(player.x, 2.5, player.z, String(msg.error), '#e0544e');
      } else if (msg.type === 'boss_reward') {
        const rxp = Math.max(0, Math.round(Number(msg.xp) || 0));
        const rem = Math.max(0, Math.round(Number(msg.embers) || 0));
        const rfg = Math.max(0, Math.round(Number(msg.fangs) || 0));
        player.embers = (player.embers || 0) + rem;
        player.fangs = (player.fangs || 0) + rfg;
        if (rxp > 0) gainExp(rxp);
        const count = Number(msg.participants) || 1;
        addFloatMsg(player.x, 3.0, player.z, `Co-op Boss Down (${count})! +${rxp} XP · +${rem} Embers`, '#e3b959');
        updateHUD();
      } else if (msg.type === 'build_toggle' && buildRenderer) {
        buildRenderer.toggleDoor(buildDeltas, Number(msg.gx) || 0, Number(msg.gz) || 0, Number(msg.layer) || 0, !!msg.open);
      } else if (msg.type === 'join') addNetworkPeer(msg.player);
      else if (msg.type === 'state') {
        const c = companions.find(x => x.networkId === msg.id);
        if (c && msg.state) addNetworkPeer({ ...msg.state, id: msg.id, name: c.name, level: msg.state.level });
      } else if (msg.type === 'peer_profile') {
        const c = companions.find(x => x.networkId === msg.id);
        if (c) {
          c.name = String(msg.name || c.name).slice(0, 16);
          c.tag.textContent = `${c.name} · Lv ${c.networkLevel || 1}`;
          if (msg.hero === 'scout' || msg.hero === 'ranger') {
            if (c.heroType !== msg.hero) {
              c.heroType = msg.hero;
              const oldMesh = c.mesh;
              const rig = createHumanCharacter(msg.hero);
              if (rig.dirRing) rig.dirRing.visible = false;
              rig.root.position.copy(oldMesh.position);
              rig.root.rotation.copy(oldMesh.rotation);
              worldGroup.remove(oldMesh);
              disposeObject3D(oldMesh);
              worldGroup.add(rig.root);
              c.mesh = rig.root;
              c.rig = rig;
            }
          }
        }
      } else if (msg.type === 'leave') removeNetworkPeer(msg.id);
      else if (msg.type === 'chat') {
        const c = companions.find(x => x.networkId === msg.id);
        if (c && msg.id !== network.id) addFloatMsg(c.x, 2.55, c.z, `${msg.name}: ${msg.text}`, '#f3f1ea', {
          duration: 5,
          riseSpeed: 0.12,
          className: 'chat-bubble',
          chatKey: `speaker:${msg.id}`
        });
      } else if (msg.type === 'boss') {
        const wasAlive = !!(boarBoss && boarBoss.alive);
        applyNetworkBoss(msg.boss);
        if (wasAlive && msg.boss && !msg.boss.alive) {
          if (msg.killer === network.id) {
            const bossXp = Math.round(150 * Math.pow(1.35, Math.max(0, (msg.boss.tier || 0) - 1)));
            player.fangs += 3; player.silk += 1; gainExp(bossXp);
            spawnBurst(msg.boss.x, 1.2, msg.boss.z, 0xfbbf24, 28, 7.5);
            addFloatMsg(msg.boss.x, 3.4, msg.boss.z, `Alpha Boar defeated! +${bossXp} XP · +3 Fangs +1 Silk`, '#e3b959');
          } else addFloatMsg(msg.boss.x, 3.2, msg.boss.z, 'The Alpha Boar was defeated!', '#e3b959');
        }
        if (msg.respawned) addFloatMsg(msg.boss.x, 3.2, msg.boss.z, `The Alpha Boar returns! Tier ${msg.boss.tier}`, '#e0544e');
      } else if (msg.type === 'announcement') {
        showAdminBanner(`ANNOUNCEMENT · ${String(msg.text || '')}`, 8000);
        AudioSys.pickup();
      } else if (msg.type === 'kicked') {
        network.intentionalClose = true;
        network.connected = false;
        setNetworkStatus(false);
        showAdminBanner(`Disconnected: ${String(msg.reason || 'Removed by server admin')}`, 9000);
        if (network.socket) { try { network.socket.close(); } catch { /* ignore */ } }
        spawnCompanions();
      } else if (msg.type === 'muted_notice') {
        const muted = !!msg.muted;
        showAdminBanner(muted ? 'You have been muted in chat by a server admin.' : 'Your chat mute has been lifted.', 6000);
      } else if (msg.type === 'auth_ok') {
        if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
        authPending = false;
        const uname = String(msg.username || '');
        const tok = String(msg.sessionToken || '');
        const role = (msg.role === 'admin' || msg.role === 'mod') ? msg.role : 'player';
        if (tok) safeSetItem(RBAC_SESSION_KEY, tok);
        if (uname) {
          safeSetItem('wildbound_session', uname);
          const accounts = loadAccounts();
          const k = uname.toLowerCase();
          if (!accounts[k]) {
            accounts[k] = { name: uname, serverBacked: true, createdAt: new Date().toISOString() };
            safeWriteJson('wildbound_accounts', accounts);
          }
        }
        network.sessionAuthed = true;
        accountMode = 'signin';
        window.dispatchEvent(new CustomEvent('wildbound:role-changed', { detail: { username: uname, role } }));
        if (pendingAuthCb) { const cb = pendingAuthCb; pendingAuthCb = null; cb({ ok: true, username: uname, role }); }
        refreshAccountUI();
        requestCloudSaveLoad();
      } else if (msg.type === 'auth_error') {
        if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
        authPending = false;
        if (msg.expired) {
          safeRemoveItem(RBAC_SESSION_KEY);
          network.sessionAuthed = false;
          setSyncState('local');
        }
        if (pendingAuthCb) { const cb = pendingAuthCb; pendingAuthCb = null; cb({ ok: false, error: String(msg.error || 'Authentication failed.') }); }
      } else if (msg.type === 'role_changed') {
        window.dispatchEvent(new CustomEvent('wildbound:role-changed', { detail: { username: String(msg.username || ''), role: String(msg.role || 'player') } }));
      } else if (msg.type === 'save_data') {
        const expectedSlot = safeSlotKey(selectedServer, roomCode);
        if (msg.slot && msg.slot !== expectedSlot) return;
        cloudSaveLoaded = true;
        cloudSaveLoadedSlot = expectedSlot;
        cloudSaveCache = msg.data && typeof msg.data === 'object' ? msg.data : null;
        cloudSaveUpdatedMs = Number(msg.updatedMs) || 0;
        setSyncState(cloudSaveCache ? 'saved' : 'local');
        updateStartButton();
        if (gameMode === 'playing' && pendingStartCloudLoad) {
          pendingStartCloudLoad = false;
          const localSave = loadSaveRaw(currentWorldKey());
          const res = resolveSaveSource(localSave, cloudSaveCache, cloudSaveUpdatedMs);
          if (res.kind === 'cloud') {
            applySaveData(res.data);
            safeWriteJson(saveKeyFor(currentWorldKey()), res.data);
            setSyncState('saved');
            addFloatMsg(player.x, 2.6, player.z, `Cloud save loaded (${formatSaveSummary(res.data)})`, '#e3b959');
          } else if (res.kind === 'local') {
            pushCloudSave(res.data, true);
          } else if (res.kind === 'conflict') {
            applySaveData(res.preferred === 'cloud' ? res.cloud : res.local);
            showSaveConflictBar(res.cloud, res.local, res.preferred);
          }
        }
      } else if (msg.type === 'save_ack') {
        cloudSaveUpdatedMs = Number(msg.updatedMs) || Date.now();
        setSyncState('saved');
      } else if (msg.type === 'save_deleted') {
        cloudSaveCache = null;
        cloudSaveUpdatedMs = 0;
        setSyncState('local');
      } else if (msg.type === 'save_error') {
        if (msg.code === 'unauthorized') {
          network.sessionAuthed = false;
          safeRemoveItem(RBAC_SESSION_KEY);
          setSyncState('local');
        } else if (msg.code !== 'rate_limited') {
          setSyncState('error');
        }
      } else if (msg.type === 'blood_moon_event') {
        forcedBloodMoonDay = dayNumber;
        if (timeOfDay < 0.78) timeOfDay = 0.79;
        showAdminBanner('BLOOD MOON · Server event triggered!', 7000);
        AudioSys.hurt();
      }
    }
    function connectNetwork(joinGame = true) {
      if (!window.WebSocket || document.hidden) return;
      if (network.socket && network.socket.readyState === WebSocket.OPEN) {
        if (joinGame && !network.connected && gameMode === 'playing') {
          const acc = signedInAccount();
          sendWsRaw('join', {
            server: selectedServer === 'private' ? `private:${roomCode || 'wildbound-1'}` : 'global',
            name: player.name || safeGetItem('wildbound_name') || acc || 'Survivor',
            account: acc || '',
            hero: selectedHero,
            sessionToken: getSessionToken() || undefined,
          });
        }
        return;
      }
      if (network.socket && network.socket.readyState === WebSocket.CONNECTING) return;
      network.intentionalClose = false;
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = (import.meta as any).env?.VITE_WS_URL || `${proto}//${location.host}/ws`;
      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setSyncState('local');
        setNetworkStatus(false);
        return;
      }
      network.socket = ws;
      ws.addEventListener('open', () => {
        if (network.socket !== ws || ws.readyState !== WebSocket.OPEN) return;
        network.retryCount = 0;
        const tok = getSessionToken();
        if (tok) sendWsRaw('auth_resume', { sessionToken: tok });
        if (pendingAuthCb && !authPending) {
          // Wait for explicit submitAccount send
        }
        if (joinGame && gameMode === 'playing') {
          const acc = signedInAccount();
          sendWsRaw('join', {
            server: selectedServer === 'private' ? `private:${roomCode || 'wildbound-1'}` : 'global',
            name: player.name || safeGetItem('wildbound_name') || acc || 'Survivor',
            account: acc || '',
            hero: selectedHero,
            sessionToken: tok || undefined,
          });
        }
      });
      ws.addEventListener('message', e => {
        if (network.socket !== ws) return;
        try { handleNetworkMessage(JSON.parse(e.data)); } catch (err) { console.warn('Multiplayer message ignored', err); }
      });
      ws.addEventListener('close', () => {
        if (network.socket !== ws) return;
        network.socket = null;
        network.connected = false; network.sessionAuthed = false; network.id = null;
        setSyncState('local');
        setNetworkStatus(false);
        companions.filter(c => c.networkId).forEach(c => removeNetworkPeer(c.networkId));
        if (pendingAuthCb) {
          if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
          authPending = false;
          const cb = pendingAuthCb; pendingAuthCb = null; cb({ ok: false, offline: true });
        }
        if (!network.intentionalClose && gameMode === 'playing') {
          if (companions.length === 0) spawnCompanions();
          // Exponential backoff (5s -> 10s -> 20s -> 30s) avoids spamming console when offline
          network.retryTimer = Math.min(30, 5 * Math.pow(2, Math.min(network.retryCount, 3)));
          network.retryCount++;
        }
      });
      ws.addEventListener('error', () => {
        if (network.socket !== ws) return;
        try { ws.close(); } catch (_) {}
      });
    }
    function closeNetwork() {
      network.intentionalClose = true; network.retryTimer = 0; network.retryCount = 0; network.connected = false; network.sessionAuthed = false; network.id = null;
      const ws = network.socket;
      network.socket = null;
      if (ws) { try { ws.close(); } catch (_) {} }
      setNetworkStatus(false);
    }
    function submitChat() {
      const input = document.getElementById('chatInput');
      const text = input.value.trim();
      if (!text) return;
      if (sendNetwork('chat', { text })) addFloatMsg(player.x, 2.55, player.z, `${player.name}: ${text}`, '#f3f1ea', {
        duration: 5,
        riseSpeed: 0.12,
        className: 'chat-bubble',
        chatKey: `speaker:${network.id || 'local'}`
      });
      else addFloatMsg(player.x, 2.55, player.z, 'Multiplayer server is offline.', '#a7b8ad');
      input.value = '';
    }
    function createCompanion(name, x, z, hue, heroType = 'ranger') {
      const rig = createHumanCharacter(heroType === 'scout' ? 'scout' : 'ranger');
      if (rig.dirRing) rig.dirRing.visible = false;
      const g = rig.root;
      g.position.set(x, 0, z);
      worldGroup.add(g);
      const tag = document.createElement('div');
      tag.className = 'bot-tag';
      tag.textContent = name;
      document.getElementById('floatingLayer').appendChild(tag);
      return { name, mesh: g, rig, tag, x, z, rotY: Math.random() * 6.28, targetX: x, targetZ: z, retargetTimer: Math.random() * 5, chatTimer: 10 + Math.random() * 30, speed: 1.7 + Math.random() * 0.7, phase: Math.random() * 6.28 };
    }
    function spawnCompanions() {
      companions.forEach(c => {
        worldGroup.remove(c.mesh);
        disposeObject3D(c.mesh);
        if (c.mountObj) { worldGroup.remove(c.mountObj.group); disposeObject3D(c.mountObj.group); }
        if (c.tag) c.tag.remove();
      });
      companions = [];
      const defs = selectedServer === 'private' ? [{ name: 'Buddy' }] : ['Nova', 'Kai', 'Luna', 'Rex', 'Ivy'].map(n => ({ name: n }));
      const hues = [0x7a9e7e, 0x9e7a5a, 0x5a7a9e, 0x9e5a7a, 0x8a8a5a];
      defs.forEach((d, i) => {
        let x = 0, z = 0, tries = 0;
        do { x = -32 + Math.random() * 64; z = -32 + Math.random() * 64; tries++; } while (tries < 12 && (isRiver(x, z) || Math.hypot(x, z) < 3));
        companions.push(createCompanion(d.name, x, z, hues[i % hues.length], i % 2 === 0 ? 'ranger' : 'scout'));
      });
    }
    function updateCompanions(dt) {
      companions.forEach(c => {
        if (c.networkId) {
          const dx = c.targetX - c.x, dz = c.targetZ - c.z;
          const d = Math.hypot(dx, dz), step = Math.min(1, dt * 12);
          c.x += dx * step; c.z += dz * step;
          c.rotY += ((((c.targetRotY || 0) - c.rotY + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * step;
          const peerMoving = d > 0.08;
          const peerMountDef = c.mountId ? findMountDef(c.mountId) : null;
          const peerHover = peerMountDef && peerMountDef.hoverY > 0 ? peerMountDef.hoverY + Math.sin(elapsedTime * 3.1 + c.phase) * 0.14 : 0;
          const peerSeatY = peerMountDef ? peerMountDef.seatY + peerHover : Math.min(0.08, d * 0.04);
          c.mesh.position.set(c.x, peerSeatY, c.z);
          c.mesh.rotation.y = c.rotY;
          if (c.mountObj) {
            c.mountObj.group.position.set(c.x, peerHover, c.z);
            c.mountObj.group.rotation.y = c.rotY;
            c.mountObj.animate(dt, elapsedTime, peerMoving, peerMoving ? 7 : 0);
          }
          if (c.rig) {
            if (peerMountDef) {
              c.rig.leftLeg.legPivot.rotation.x = -1.05;
              c.rig.rightLeg.legPivot.rotation.x = -1.05;
              c.rig.leftLeg.shinPivot.rotation.x = 1.15;
              c.rig.rightLeg.shinPivot.rotation.x = 1.15;
              c.rig.leftArm.armPivot.rotation.x = -0.68;
              c.rig.rightArm.armPivot.rotation.x = -0.68;
            } else {
              c.rig.leftLeg.legPivot.rotation.x = 0;
              c.rig.rightLeg.legPivot.rotation.x = 0;
              c.rig.leftLeg.shinPivot.rotation.x = 0;
              c.rig.rightLeg.shinPivot.rotation.x = 0;
              c.rig.leftArm.armPivot.rotation.x = 0;
              c.rig.rightArm.armPivot.rotation.x = 0;
            }
          }
          _projVec.set(c.x, 2.3 + (peerMountDef ? peerSeatY : 0), c.z).project(camera);
          const behind = _projVec.z > 1;
          c.tag.style.display = behind ? 'none' : 'block';
          if (!behind) { c.tag.style.left = `${(_projVec.x * 0.5 + 0.5) * window.innerWidth}px`; c.tag.style.top = `${(-_projVec.y * 0.5 + 0.5) * window.innerHeight}px`; }
          return;
        }
        c.retargetTimer -= dt;
        const dx = c.targetX - c.x, dz = c.targetZ - c.z;
        const dist = Math.hypot(dx, dz);
        let moving = false;
        if (c.retargetTimer <= 0 || dist < 0.6) {
          c.retargetTimer = 6 + Math.random() * 8;
          for (let t = 0; t < 8; t++) {
            const nx = c.x + (Math.random() - 0.5) * 32;
            const nz = c.z + (Math.random() - 0.5) * 32;
            if (!isRiver(nx, nz)) { c.targetX = nx; c.targetZ = nz; break; }
          }
        } else if (dist > 0.6) {
          const vx = dx / dist, vz = dz / dist;
          let nx = c.x + vx * c.speed * dt;
          let nz = c.z + vz * c.speed * dt;
          const res = resolveWorldCollision(nx, nz, 0.45, true);
          c.x = res.x; c.z = res.z;
          if (isRiver(c.x, c.z)) c.retargetTimer = 0;
          c.rotY = Math.atan2(vx, vz);
          moving = true;
        }
        c.mesh.position.set(c.x, moving ? Math.abs(Math.sin(elapsedTime * 9 + c.phase)) * 0.04 : 0, c.z);
        c.mesh.rotation.y = c.rotY;
        if (c.rig) {
          const swing = moving ? Math.sin(elapsedTime * 9 + c.phase) * 0.52 : 0;
          c.rig.leftLeg.legPivot.rotation.x = swing;
          c.rig.rightLeg.legPivot.rotation.x = -swing;
          c.rig.leftLeg.shinPivot.rotation.x = moving ? Math.max(0, -swing * 0.5) : 0;
          c.rig.rightLeg.shinPivot.rotation.x = moving ? Math.max(0, swing * 0.5) : 0;
          c.rig.leftArm.armPivot.rotation.x = -swing * 0.7;
          c.rig.rightArm.armPivot.rotation.x = swing * 0.7;
        }
        _projVec.set(c.x, 2.3, c.z).project(camera);
        const behind = _projVec.z > 1;
        c.tag.style.display = behind ? 'none' : 'block';
        if (!behind) {
          c.tag.style.left = `${(_projVec.x * 0.5 + 0.5) * window.innerWidth}px`;
          c.tag.style.top = `${(-_projVec.y * 0.5 + 0.5) * window.innerHeight}px`;
        }
        c.chatTimer -= dt;
        if (c.chatTimer <= 0) {
          c.chatTimer = 25 + Math.random() * 35;
          if (gameMode === 'playing' && Math.hypot(player.x - c.x, player.z - c.z) < 26) {
            const lines = selectedServer === 'private' ? BOT_LINES_PRIVATE : BOT_LINES_GLOBAL;
            addFloatMsg(c.x, 2.4, c.z, lines[Math.floor(Math.random() * lines.length)], '#e3b959', {
              duration: 5,
              riseSpeed: 0.12,
              className: 'chat-bubble',
              chatKey: `speaker:${c.networkId || c.name}`
            });
          }
        }
      });
    }

    function createAlphaBoar(tier = 0) {
      const g = new THREE.Group();
      const furMat = matStd(0x2b1d18, 0.92);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.35, 2.4), furMat);
      body.position.y = 1.08; body.castShadow = true;
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.7), matStd(0x523730, 0.85));
      snout.position.set(0, 0.88, 1.38); snout.castShadow = true;
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
      [-0.36, 0.36].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), eyeMat);
        eye.position.set(ex, 1.28, 1.22);
        g.add(eye);
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.65, 6), matStd(0xfef3c7, 0.35));
        tusk.position.set(ex * 1.15, 0.92, 1.6);
        tusk.rotation.x = 0.65;
        g.add(tusk);
      });
      const legs = [];
      [[-0.55, 0.75], [0.55, 0.75], [-0.55, -0.75], [0.55, -0.75]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.78, 0.34), furMat);
        leg.position.set(lx, 0.39, lz); leg.castShadow = true;
        g.add(leg); legs.push(leg);
      });
      g.add(body, snout);
      g.position.set(17, 0, -14);
      g.scale.setScalar(1 + tier * 0.05);
      worldGroup.add(g);
      const bossHp = 280 + tier * 140;
      return {
        mesh: g, legs, x: 17, z: -14, rotY: 0,
        hp: bossHp, maxHp: bossHp, alive: true, tier, respawnTimer: 0,
        chargeTimer: 2.2, attackCooldown: 0, flash: 0
      };
    }

    function clearDynamicObjects() {
      clearAllChunks();
      monsters.forEach(m => { worldGroup.remove(m.mesh); disposeObject3D(m.mesh); });
      companions.forEach(c => {
        worldGroup.remove(c.mesh);
        disposeObject3D(c.mesh);
        if (c.mountObj) { worldGroup.remove(c.mountObj.group); disposeObject3D(c.mountObj.group); }
        if (c.tag) c.tag.remove();
      });
      if (activeMountObj) { worldGroup.remove(activeMountObj.group); disposeObject3D(activeMountObj.group); activeMountObj = null; activeMountMeshId = null; }
      particles.forEach(p => scene.remove(p.mesh));
      if (sharpStoneObj) { worldGroup.remove(sharpStoneObj.mesh); disposeObject3D(sharpStoneObj.mesh); sharpStoneObj = null; }
      if (boarBoss) { worldGroup.remove(boarBoss.mesh); disposeObject3D(boarBoss.mesh); boarBoss = null; }
      clearFlareField();
      particles = []; monsters = []; companions = [];
    }

    function initWorld() {
      clearDynamicObjects();
      worldDeltas = {};
      buildDeltas = {};
      if (!buildRenderer) buildRenderer = new BuildWorldRenderer(THREE, worldGroup);
      buildRenderer.setLowQuality(gameSettings.quality === 'low');
      buildRenderer.rebuild(buildDeltas);
      setBuildMode(false);
      resetPlayerData();
      setHeroModel(selectedHero);
      updateCabinVisuals();
      document.getElementById('bossBarContainer').classList.add('hidden');
      document.getElementById('endModal').classList.add('hidden');
      timeOfDay = 0.22;
      dayNumber = 1;
      endlessMode = false;
      _lastBiomeId = '';
      camCurrentDist = camDist;
      hitStopTimer = 0;

      // Sharp Stone starter pickup right near campfire (Chunk 0,0)
      const sMesh = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.32, 0),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, emissive: 0xfbbf24, emissiveIntensity: 0.4, roughness: 0.5 })
      );
      sMesh.scale.set(0.75, 1.35, 0.9);
      sMesh.position.set(3.2, 0.45, 2.2);
      sMesh.castShadow = true;
      worldGroup.add(sMesh);
      sharpStoneObj = { mesh: sMesh, x: 3.2, z: 2.2, collected: false };

      // Stream deterministic chunks around starting camp
      updateChunkStreaming(true);

      if (!network.connected) spawnCompanions();
      updateHUD();
    }

    // ---------- Particles & Floating Text ----------
    function spawnBurst(x, y, z, color, count = 10, speed = 4.2) {
      const mat = getBurstMat(color);
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(_burstGeo, mat);
        m.position.set(x, y, z);
        scene.add(m);
        particles.push({
          mesh: m,
          vx: (Math.random() - 0.5) * speed,
          vy: 1.8 + Math.random() * speed * 0.7,
          vz: (Math.random() - 0.5) * speed,
          life: 0.45 + Math.random() * 0.3
        });
      }
    }

    function addFloatMsg(wx, wy, wz, text, color = '#f3f1ea', options = {}) {
      const el = document.createElement('div');
      const duration = Number(options.duration) > 0 ? Number(options.duration) : 1.05;
      const riseSpeed = Number.isFinite(options.riseSpeed) ? options.riseSpeed : 1.15;
      el.className = `float-msg ${options.className || ''}`.trim();
      // Consistent 2-color system: plain off-white info, amber only for standout moments.
      const clean = String(text).replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();
      const shown = clean || text;
      const upper = shown.toUpperCase();
      const standout = upper.includes('BUNNY HOP') || upper.includes('LEVEL UP') || upper.includes('TUTORIAL COMPLETE');
      el.style.color = upper.includes('DANGER') ? '#e0544e' : (standout ? '#e3b959' : '#f3f1ea');
      el.textContent = shown;
      document.getElementById('floatingLayer').appendChild(el);
      floatingMsgs.push({
        el, x: wx, y: wy, z: wz, life: duration, riseSpeed,
        chatKey: options.chatKey || '',
        chatOrder: options.chatKey ? nextChatMessageId++ : 0,
        stackOffset: 0
      });
    }

    // ---------- Progression & Story ----------
    function showStory(ch) {
      const data = STORY_CHAPTERS[ch];
      if (!data || player.storyShown[ch]) return;
      player.storyShown[ch] = true;
      document.getElementById('storyAvatar').textContent = data.avatar;
      document.getElementById('storyChapter').textContent = data.chapter;
      document.getElementById('storySpeaker').textContent = data.speaker;
      document.getElementById('storyTitle').textContent = data.title;
      document.getElementById('storyText').textContent = data.text;
      document.getElementById('storyModal').classList.remove('hidden');
    }

    function hideStory() {
      AudioSys.click();
      document.getElementById('storyModal').classList.add('hidden');
    }

    // ---------- Tutorial (in-game tips at adventure start) ----------
    function startTutorial(force) {
      const storedDone = safeGetItem('wildbound_tutorial_done') === '1';
      if (storedDone && !force) return;
      TUTORIAL_STEPS.forEach(st => { tutorialDone[st.id] = false; });
      tutorialDragged = false;
      tutorialStepShown = -1;
      tutorialActive = true;
      document.getElementById('tutorialBox').classList.remove('hidden');
      updateTutorial(true);
    }

    function finishTutorial(completed) {
      tutorialActive = false;
      document.getElementById('tutorialBox').classList.add('hidden');
      safeSetItem('wildbound_tutorial_done', '1');
      if (completed && gameMode === 'playing') {
        addFloatMsg(player.x, 2.6, player.z, '🎓 Tutorial complete! Good luck, survivor!', '#fde047');
      }
    }

    function updateTutorial(force) {
      if (!tutorialActive || gameMode !== 'playing') return;
      if (player.speed > 0.2) tutorialDone.move = true;
      if (tutorialDragged) tutorialDone.drag = true;
      if (!player.grounded) tutorialDone.jump = true;
      if (player.stance === 'sit') tutorialDone.sit = true;
      if (player.stance === 'lie') tutorialDone.lie = true;
      if (player.swimming) tutorialDone.swim = true;
      if (player.bunnyHop) tutorialDone.bunny = true;
      if (player.swingTimer > 0) tutorialDone.action = true;
      if (!document.getElementById('craftModal').classList.contains('hidden')) tutorialDone.craft = true;

      const idx = TUTORIAL_STEPS.findIndex(st => !tutorialDone[st.id]);
      if (idx === -1) { finishTutorial(true); return; }
      if (force || idx !== tutorialStepShown) {
        tutorialStepShown = idx;
        const step = TUTORIAL_STEPS[idx];
        document.getElementById('tutorialKeys').textContent = step.keys;
        document.getElementById('tutorialText').textContent = step.text;
        document.getElementById('tutorialProgress').textContent = `${idx + 1} / ${TUTORIAL_STEPS.length}`;
      }
    }

    // ---------- Save / Load (per-survivor autosave in this browser) ----------
    function currentLoginName() {
      const input = document.getElementById('playerNameInput');
      return (input && input.value.trim()) || signedInAccount() || safeGetItem('wildbound_name') || (selectedHero === 'scout' ? 'Scout' : 'Ranger');
    }

    function collectSaveData() {
      return {
        version: 1,
        saveVersion: CURRENT_SAVE_VERSION,
        savedAt: new Date().toISOString(),
        selectedHero,
        timeOfDay, dayNumber, elapsedTime, endlessMode,
        player: {
          name: player.name,
          personality: player.personality || 'brave',
          bio: player.bio || '',
          x: player.x, z: player.z, rotY: player.rotY,
          hp: player.hp, maxHp: player.maxHp, hunger: player.hunger,
          exp: player.exp, nextExp: player.nextExp, level: player.level,
          wood: player.wood, stone: player.stone, food: player.food,
          knifeTier: player.knifeTier, hasAxe: player.hasAxe, activeTool: player.activeTool,
          cabinStage: player.cabinStage, hasCabinBed: !!player.hasCabinBed, chapter: player.chapter,
          fishCaught: player.fishCaught, woodChopped: player.woodChopped, bossTier: player.bossTier || 0,
          swordTier: player.swordTier || 0, gearVitality: !!player.gearVitality, gearWard: !!player.gearWard, swiftBoots: !!player.swiftBoots,
          embers: player.embers || 0, fangs: player.fangs || 0, silk: player.silk || 0,
          flares: player.flares || 0, dailyGoals: player.dailyGoals,
          cookedFish: player.cookedFish || 0, berryTonic: player.berryTonic || 0,
          buffRegenTimer: player.buffRegenTimer || 0, buffSpeedTimer: player.buffSpeedTimer || 0,
          perks: player.perks, perksClaimed: player.perksClaimed,
          mysticGear: player.mysticGear, dailyClaimed: player.dailyClaimed,
          droppedWeapons: player.droppedWeapons || [],
          equippedWeapon: player.equippedWeapon || null,
          ownedMounts: player.ownedMounts || [],
          activeMount: player.activeMount || null,
          mounted: !!player.mounted,
          storyShown: player.storyShown
        },
        worldDeltas,
        buildDeltas,
        sharpStoneCollected: sharpStoneObj ? !!sharpStoneObj.collected : false,
        flare: flareField ? { x: flareField.x, z: flareField.z, timer: flareField.timer } : null,
        boss: boarBoss ? { x: boarBoss.x, z: boarBoss.z, rotY: boarBoss.rotY, hp: boarBoss.hp, alive: boarBoss.alive, respawnTimer: boarBoss.respawnTimer || 0 } : null
      };
    }

    function saveGame(force) {
      if (!force && gameMode !== 'playing') return;
      const payload = collectSaveData();
      safeWriteJson(saveKeyFor(currentWorldKey()), payload);
      pushCloudSave(payload, !!force);
    }

    function loadSaveRaw(name) {
      return safeReadJson(saveKeyFor(name), null);
    }

    function clearSaveGame(name, alsoCloud = false) {
      safeRemoveItem(saveKeyFor(name));
      if (alsoCloud) deleteCloudSave();
    }

    function applySaveData(rawData) {
      try {
        const data = migrateSaveData(rawData) || rawData;
        const p = data.player || {};
        ['x', 'z', 'rotY', 'hp', 'maxHp', 'hunger', 'exp', 'nextExp', 'level', 'wood', 'stone', 'food',
         'knifeTier', 'hasAxe', 'activeTool', 'cabinStage', 'hasCabinBed', 'chapter', 'fishCaught', 'woodChopped', 'bossTier',
         'swordTier', 'gearVitality', 'gearWard', 'swiftBoots',
         'embers', 'fangs', 'silk', 'cookedFish', 'berryTonic', 'buffRegenTimer', 'buffSpeedTimer']
          .forEach(f => { if (p[f] !== undefined) player[f] = p[f]; });
        if (typeof p.name === 'string' && p.name.trim()) {
          player.name = p.name.trim().slice(0, 16);
          safeSetItem('wildbound_name', player.name);
        }
        if (p.personality || p.bio !== undefined) {
          const normProf = normalizeProfile({ name: player.name, hero: data.selectedHero || selectedHero, personality: p.personality, bio: p.bio }, selectedHero);
          player.personality = normProf.personality;
          player.bio = normProf.bio;
          safeWriteJson('wildbound_profile', normProf);
        }
        if (p.perks && typeof p.perks === 'object') player.perks = Object.assign({ damage: 0, speed: 0, regen: 0 }, p.perks);
        if (p.perksClaimed && typeof p.perksClaimed === 'object') player.perksClaimed = Object.assign({ 25: false, 50: false, 75: false }, p.perksClaimed);
        if (Array.isArray(p.mysticGear)) player.mysticGear = p.mysticGear.slice(0, 6);
        if (Array.isArray(p.droppedWeapons)) player.droppedWeapons = p.droppedWeapons.filter(id => !!findWeaponDrop(id)).slice(0, MAX_DROPPED_WEAPONS);
        player.equippedWeapon = (typeof p.equippedWeapon === 'string' && player.droppedWeapons.includes(p.equippedWeapon)) ? p.equippedWeapon : null;
        const ms = normalizeMountState(p.ownedMounts, p.activeMount, p.mounted);
        player.ownedMounts = ms.ownedMounts;
        player.activeMount = ms.activeMount;
        player.mounted = ms.mounted;
        syncPlayerMountMesh();
        if (p.dailyClaimed && typeof p.dailyClaimed === 'object') player.dailyClaimed = p.dailyClaimed;
        player.flares = Math.max(0, Number(p.flares) || 0);
        if (p.dailyGoals && typeof p.dailyGoals === 'object') player.dailyGoals = normalizeDailyGoalsState(p.dailyGoals);
        recomputeMaxHp();
        // Migrate to the endless curve (old saves used the exponential curve)
        player.level = Math.max(1, Math.min(LEVEL_CAP, player.level || 1));
        player.nextExp = xpRequiredForLevel(player.level);
        if (player.level >= LEVEL_CAP) player.exp = 0;
        if (p.storyShown && typeof p.storyShown === 'object') player.storyShown = p.storyShown;
        player.y = 0; player.vy = 0; player.grounded = true;
        player.stance = 'stand'; player.crawling = false; player.sleeping = false; player.swimming = false;
        if (typeof data.timeOfDay === 'number') timeOfDay = data.timeOfDay;
        if (data.dayNumber) dayNumber = data.dayNumber;
        if (typeof data.elapsedTime === 'number') elapsedTime = data.elapsedTime;
        endlessMode = !!data.endlessMode;
        if (data.flare && Number(data.flare.timer) > 0) createFlareField(Number(data.flare.x) || 0, Number(data.flare.z) || 0, Math.min(90, Number(data.flare.timer)));
        if (data.selectedHero === 'ranger' || data.selectedHero === 'scout') {
          selectedHero = data.selectedHero;
          setHeroModel(selectedHero);
        }
        worldDeltas = normalizeWorldDeltas(data.worldDeltas);
        // Clear accidentally placed build pieces so camp stays open and unobstructed
        buildDeltas = {};
        if (buildRenderer) buildRenderer.rebuild(buildDeltas);
        clearAllChunks();
        updateChunkStreaming(true);
        if (data.sharpStoneCollected && sharpStoneObj && !sharpStoneObj.collected) {
          sharpStoneObj.collected = true;
          worldGroup.remove(sharpStoneObj.mesh);
        }
        updateCabinVisuals();
        if (data.boss && player.chapter >= 6 && !boarBoss) {
          boarBoss = createAlphaBoar(player.bossTier || 0);
          boarBoss.respawnTimer = data.boss.respawnTimer || 0;
          boarBoss.x = data.boss.x; boarBoss.z = data.boss.z;
          boarBoss.rotY = data.boss.rotY || 0;
          boarBoss.hp = data.boss.hp; boarBoss.alive = data.boss.alive !== false;
          boarBoss.mesh.position.set(boarBoss.x, 0, boarBoss.z);
          boarBoss.mesh.rotation.y = boarBoss.rotY;
          if (!boarBoss.alive) {
            worldGroup.remove(boarBoss.mesh);
            document.getElementById('bossBarContainer').classList.add('hidden');
          } else {
            document.getElementById('bossBarContainer').classList.remove('hidden');
          }
        }
        updateHeroToolVisual();
        updateHUD();
        return true;
      } catch (err) {
        console.error('Save load failed', err);
        return false;
      }
    }

    // ---------- Accounts (local, this browser) + server selection ----------
    let accountMode = 'signin';
    let selectedServer = safeGetItem('wildbound_server') || 'global';
    let roomCode = (safeGetItem('wildbound_room') || '').toLowerCase();
    function hashPassword(pw) {
      // Demo-grade local hash (accounts live only in this browser, not a real server)
      let h = 5381;
      for (let i = 0; i < pw.length; i++) h = ((h << 5) + h + pw.charCodeAt(i)) >>> 0;
      return 'h' + h.toString(16);
    }
    function loadAccounts() {
      const parsed = safeReadJson('wildbound_accounts', {});
      return parsed && typeof parsed === 'object' ? parsed : {};
    }
    function signedInAccount() {
      const name = safeGetItem('wildbound_session');
      if (!name) return null;
      return loadAccounts()[name.toLowerCase()] ? name : null;
    }
    function currentWorldKey() {
      const acc = (signedInAccount() || 'guest').toLowerCase();
      return selectedServer === 'private' ? acc + '-room-' + (roomCode || 'wildbound-1') : acc + '-global';
    }
    function updateStartButton() {
      const btn = document.getElementById('startGameBtn');
      if (!btn) return;
      const hasAnySave = !!loadSaveRaw(currentWorldKey()) || (cloudSaveLoadedSlot === safeSlotKey(selectedServer, roomCode) && !!cloudSaveCache);
      if (!signedInAccount()) btn.textContent = 'Sign In to Continue';
      else btn.textContent = hasAnySave ? 'Continue Adventure' : 'Start 3D Adventure';
    }
    function refreshAccountUI() {
      const acc = signedInAccount();
      const isCreate = !acc && accountMode === 'create';
      const isReset = !acc && accountMode === 'reset';

      const cardHdr = document.getElementById('authCardHeader');
      const hdrTitle = document.getElementById('authHeaderTitle');
      const backBtn = document.getElementById('accModeSignIn');
      const createLink = document.getElementById('accModeCreate');
      const form = document.getElementById('accountForm');
      const row = document.getElementById('signedInRow');
      const modeRow = document.getElementById('accModeRow');
      const heroSec = document.getElementById('heroSection');
      const serverSec = document.getElementById('serverSection');
      const heroNameSec = document.getElementById('heroNameSection');
      const startBtn = document.getElementById('startGameBtn');

      if (cardHdr) cardHdr.classList.toggle('hidden', !!acc);
      if (hdrTitle) hdrTitle.textContent = isCreate ? 'Create a New Hero' : isReset ? 'Reset Password' : 'Sign In';
      if (backBtn) backBtn.classList.toggle('hidden', !isCreate && !isReset);
      if (form) form.classList.toggle('hidden', !!acc);
      if (row) row.classList.toggle('hidden', !acc);
      if (modeRow) modeRow.classList.toggle('hidden', !!acc || isCreate);
      if (createLink) createLink.classList.toggle('hidden', isCreate || isReset);
      if (heroSec) heroSec.classList.toggle('hidden', !isCreate);
      if (serverSec) serverSec.classList.toggle('hidden', !acc);
      if (heroNameSec) heroNameSec.classList.toggle('hidden', !isCreate && !acc);
      if (startBtn) startBtn.classList.toggle('hidden', !acc);

      if (acc) {
        const n = document.getElementById('signedInName');
        if (n) n.textContent = acc;
      }
      const act = document.getElementById('accountActionBtn');
      if (act) act.textContent = isCreate ? 'Create Hero' : isReset ? 'Reset Password' : 'Sign In';
      const passEl = document.getElementById('accountPassInput');
      if (passEl) {
        passEl.placeholder = isReset ? 'New password (4+ chars)' : 'Password';
        passEl.autocomplete = isCreate || isReset ? 'new-password' : 'current-password';
      }
      const forgotBtn = document.getElementById('forgotPassBtn');
      if (forgotBtn) {
        forgotBtn.classList.toggle('hidden', isCreate);
        forgotBtn.textContent = isReset ? 'Back to Sign In' : 'Forgot password?';
      }
      document.querySelectorAll('[data-server]').forEach(b => b.classList.toggle('active', b.dataset.server === selectedServer));
      const roomRow = document.getElementById('roomCodeRow');
      if (roomRow) roomRow.classList.toggle('hidden', selectedServer !== 'private');
      const roomInput = document.getElementById('roomCodeInput');
      if (roomInput && document.activeElement !== roomInput) roomInput.value = roomCode;
      // Lock Hero Name input on login once signed in with an existing save (editable via Profile)
      const heroNameEl = document.getElementById('playerNameInput');
      const hintEl = document.getElementById('loginProfileHint');
      const hasSavedProfile = !!acc && (!!loadSaveRaw(currentWorldKey()) || (cloudSaveLoadedSlot === safeSlotKey(selectedServer, roomCode) && !!cloudSaveCache));
      if (heroNameEl) {
        heroNameEl.readOnly = hasSavedProfile;
        heroNameEl.classList.toggle('input-locked', hasSavedProfile);
      }
      if (hintEl) hintEl.classList.toggle('hidden', !hasSavedProfile);
      updateStartButton();
    }
    function refreshSaveInfo() { refreshAccountUI(); }
    function submitLocalFallback(name, pass, accounts, key, msg, keepMsg = false) {
      const fail = t => { if (msg) msg.textContent = t; };
      if (accountMode === 'create') {
        if (accounts[key]) { fail('That username is taken — switch to Sign In.'); return; }
        accounts[key] = { name, passHash: hashPassword(pass), createdAt: new Date().toISOString() };
        safeWriteJson('wildbound_accounts', accounts);
        safeSetItem('wildbound_session', name);
      } else if (accountMode === 'reset') {
        const acc = accounts[key];
        if (!acc) { fail('No local account found for that username.'); return; }
        acc.passHash = hashPassword(pass);
        safeWriteJson('wildbound_accounts', accounts);
        safeSetItem('wildbound_session', acc.name);
        accountMode = 'signin';
      } else {
        const acc = accounts[key];
        if (!acc || acc.serverBacked || acc.passHash !== hashPassword(pass)) {
          fail('Server offline — wrong local username or password.');
          return;
        }
        safeSetItem('wildbound_session', acc.name);
      }
      setSyncState('local');
      if (msg && !keepMsg) msg.textContent = '';
      const passEl = document.getElementById('accountPassInput');
      if (passEl) passEl.value = '';
      AudioSys.init(); AudioSys.click();
      refreshAccountUI();
    }
    function submitAccount() {
      const nameEl = document.getElementById('accountNameInput');
      const passEl = document.getElementById('accountPassInput');
      const msg = document.getElementById('accountMsg');
      const name = nameEl.value.trim();
      const pass = passEl.value;
      const fail = t => { if (msg) msg.textContent = t; };
      if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) { fail('Username: 3–16 characters (letters, numbers, _).'); return; }
      if (pass.length < 4) { fail('Password must be at least 4 characters.'); return; }
      if (accountMode === 'create') {
        const heroNameVal = (document.getElementById('playerNameInput')?.value || '').trim();
        if (heroNameVal) safeSetItem('wildbound_name', heroNameVal);
        safeSetItem('wildbound_hero', selectedHero);
      }
      const accounts = loadAccounts();
      const key = name.toLowerCase();
      if (accountMode === 'reset' || !window.WebSocket) {
        submitLocalFallback(name, pass, accounts, key, msg);
        return;
      }
      if (authPending) return;
      authPending = true;
      if (msg) msg.textContent = accountMode === 'create' ? 'Creating account…' : 'Signing in…';
      const sendAuth = () => {
        const ok = sendWsRaw(accountMode === 'create' ? 'auth_register' : 'auth_login', { username: name, password: pass });
        if (!ok) {
          authPending = false;
          if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
          pendingAuthCb = null;
          submitLocalFallback(name, pass, accounts, key, msg);
        }
      };
      pendingAuthCb = (res) => {
        if (res && res.ok) {
          if (msg) msg.textContent = '';
          passEl.value = '';
          AudioSys.init(); AudioSys.click();
        } else if (res && res.offline) {
          submitLocalFallback(name, pass, accounts, key, msg);
        } else {
          fail((res && res.error) || 'Wrong username or password.');
        }
      };
      if (authTimer) clearTimeout(authTimer);
      authTimer = setTimeout(() => {
        if (!authPending) return;
        authPending = false;
        pendingAuthCb = null;
        if (msg) msg.textContent = 'Server unreachable — using offline local mode (not saved to server).';
        submitLocalFallback(name, pass, accounts, key, msg, true);
      }, 8000);

      connectNetwork(false);
      if (network.socket && network.socket.readyState === WebSocket.OPEN) {
        sendAuth();
      } else if (network.socket && network.socket.readyState === WebSocket.CONNECTING) {
        const ws = network.socket;
        ws.addEventListener('open', () => {
          if (network.socket === ws && authPending) sendAuth();
        }, { once: true });
      } else {
        clearTimeout(authTimer); authTimer = 0;
        authPending = false; pendingAuthCb = null;
        submitLocalFallback(name, pass, accounts, key, msg);
      }
    }



    // ---------- Maps (player-centered scrolling minimap + full world map) ----------
    function drawWorldMap(canvasEl, size, full) {
      if (!canvasEl || gameMode !== 'playing') return;
      const ctx = canvasEl.getContext('2d');
      const S = size;
      const viewSpan = full ? 200 : 88; // world units visible across map width
      const viewHalf = viewSpan / 2;
      const u = S / viewSpan; // px per world unit
      const toMapX = x => S / 2 + (x - player.x) * u;
      const toMapZ = z => S / 2 + (z - player.z) * u;

      ctx.clearRect(0, 0, S, S);
      ctx.fillStyle = '#0d1512';
      ctx.fillRect(0, 0, S, S);

      // Biome-colored chunk tiles covering the visible viewport
      const minC = worldToChunk(player.x - viewHalf, player.z - viewHalf);
      const maxC = worldToChunk(player.x + viewHalf, player.z + viewHalf);
      for (let cx = minC.cx; cx <= maxC.cx; cx++) {
        for (let cz = minC.cz; cz <= maxC.cz; cz++) {
          const cc = chunkCenter(cx, cz);
          const biome = getBiomeForCoords(cc.x, cc.z);
          ctx.fillStyle = biome.mapColor;
          ctx.fillRect(
            toMapX(cx * CHUNK_SIZE - CHUNK_SIZE / 2),
            toMapZ(cz * CHUNK_SIZE - CHUNK_SIZE / 2),
            CHUNK_SIZE * u + 0.5,
            CHUNK_SIZE * u + 0.5
          );
        }
      }

      // Continuous meandering river with deep center channel
      const drawRiverLayer = (halfWidth, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = halfWidth * 2 * u;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const steps = full ? 48 : 24;
        for (let i = 0; i <= steps; i++) {
          const wz = player.z - viewHalf + (viewSpan * i) / steps;
          const mx = toMapX(riverCenterX(wz));
          const mz = toMapZ(wz);
          if (i === 0) ctx.moveTo(mx, mz);
          else ctx.lineTo(mx, mz);
        }
        ctx.stroke();
      };
      drawRiverLayer(RIVER_HALF_W, '#1a7f9e');
      drawRiverLayer(RIVER_HALF_W * 0.65, '#0d5a76');
      drawRiverLayer(RIVER_HALF_W * 0.31, '#06394f');

      const inView = (x, z, pad = 6) =>
        Math.abs(x - player.x) <= viewHalf + pad && Math.abs(z - player.z) <= viewHalf + pad;

      // Camp clearing & safe-zone capsule (only when nearby)
      if (inView(CAMPFIRE_POS.x, CAMPFIRE_POS.z, 25)) {
        ctx.fillStyle = 'rgba(227,185,89,0.16)';
        ctx.beginPath(); ctx.arc(toMapX(0), toMapZ(0), 5.8 * u, 0, Math.PI * 2); ctx.fill();

        const ax2 = toMapX(CAMPFIRE_POS.x), ay2 = toMapZ(CAMPFIRE_POS.z);
        const bx2 = toMapX(CABIN_POS.x), by2 = toMapZ(CABIN_POS.z);
        const r2 = SAFE_ZONE_R * u;
        const ang2 = Math.atan2(by2 - ay2, bx2 - ax2);
        ctx.beginPath();
        ctx.arc(bx2, by2, r2, ang2 - Math.PI / 2, ang2 + Math.PI / 2);
        ctx.lineTo(ax2 + Math.cos(ang2 + Math.PI / 2) * r2, ay2 + Math.sin(ang2 + Math.PI / 2) * r2);
        ctx.arc(ax2, ay2, r2, ang2 + Math.PI / 2, ang2 + Math.PI * 1.5);
        ctx.closePath();
        ctx.fillStyle = 'rgba(227,185,89,0.08)'; ctx.fill();
        ctx.strokeStyle = 'rgba(227,185,89,0.85)'; ctx.lineWidth = full ? 3 : 2; ctx.stroke();
      }

      // Active flare field ring
      if (flareField && flareField.timer > 0 && inView(flareField.x, flareField.z, FLARE_RADIUS)) {
        ctx.strokeStyle = 'rgba(227,185,89,0.8)';
        ctx.lineWidth = full ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.arc(toMapX(flareField.x), toMapZ(flareField.z), FLARE_RADIUS * u, 0, Math.PI * 2);
        ctx.stroke();
      }

      const dot = (x, z, r, color) => {
        if (!inView(x, z, 2)) return;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(toMapX(x), toMapZ(z), r, 0, Math.PI * 2); ctx.fill();
      };

      // Far-wilderness landmarks
      for (const ch of loadedChunks.values()) {
        for (const lm of ch.landmarks) {
          if (!inView(lm.x, lm.z, lm.radius)) continue;
          ctx.strokeStyle = 'rgba(227,185,89,0.55)';
          ctx.lineWidth = full ? 2.5 : 1.5;
          ctx.beginPath();
          ctx.arc(toMapX(lm.x), toMapZ(lm.z), lm.radius * u, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      trees.forEach(t => { if (t.alive) dot(t.x, t.z, full ? 4 : 2.2, t.elder ? '#2b7a6b' : '#2f5240'); });
      rocks.forEach(r => { if (r.alive) dot(r.x, r.z, full ? 3.4 : 2, '#93a1ad'); });
      bushes.forEach(b => {
        dot(b.x, b.z, full ? 4.4 : 2.4, '#3d6a4c');
        if (b.hasBerries) dot(b.x, b.z, full ? 1.8 : 1.1, '#e0544e');
      });
      fishes.forEach(f => { if (f.alive) dot(f.x, f.z, full ? 3.6 : 2, '#8fd3f4'); });

      // Campfire & Cabin when on-screen
      dot(0, 0, full ? 6.5 : 3.6, '#e3b959');
      if (inView(CABIN_POS.x, CABIN_POS.z, 8)) {
        const cabS = full ? 28 : 14;
        ctx.fillStyle = player.cabinStage > 0 ? 'rgba(227,185,89,0.35)' : 'rgba(227,185,89,0.08)';
        ctx.strokeStyle = '#e3b959';
        ctx.lineWidth = full ? 3 : 2;
        ctx.beginPath();
        ctx.rect(toMapX(CABIN_POS.x) - cabS / 2, toMapZ(CABIN_POS.z) - cabS / 2, cabS, cabS);
        ctx.fill(); ctx.stroke();
      }

      // Objective marker (pulsing gold)
      const obj = getObjectivePos();
      if (obj && inView(obj.x, obj.z, 10)) {
        const ox = toMapX(obj.x), oy = toMapZ(obj.z);
        const pr = (full ? 20 : 11) + Math.sin(elapsedTime * 4) * (full ? 5 : 3);
        ctx.strokeStyle = '#e3b959';
        ctx.lineWidth = full ? 4 : 2.5;
        ctx.beginPath(); ctx.arc(ox, oy, pr, 0, Math.PI * 2); ctx.stroke();
        dot(obj.x, obj.z, full ? 7 : 4, '#e3b959');
      }

      // Alpha Boar, monsters, companions
      if (boarBoss && boarBoss.alive) dot(boarBoss.x, boarBoss.z, full ? 8 : 4.5, '#e0544e');
      monsters.forEach(m => dot(m.x, m.z, full ? 5 : 3, m.type === 'spider' ? '#b48ce0' : '#e08a4e'));
      companions.forEach(c => dot(c.x, c.z, full ? 6 : 3.5, '#f3f1ea'));

      // Off-screen rim directional indicator helper (Camp, Active Flare, Active Alpha Boar at night)
      const drawRimArrow = (wx, wz, color, label) => {
        const d = Math.hypot(wx - player.x, wz - player.z);
        if (d <= viewHalf * 0.85) return;
        const ang = Math.atan2(wz - player.z, wx - player.x);
        const rimR = full ? (S / 2 - 48) : (S / 2 - 22);
        const ax = S / 2 + Math.cos(ang) * rimR;
        const ay = S / 2 + Math.sin(ang) * rimR;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang + Math.PI / 2);
        ctx.fillStyle = color;
        ctx.strokeStyle = '#0d1512';
        ctx.lineWidth = full ? 3 : 2;
        const cs = full ? 16 : 9;
        ctx.beginPath();
        ctx.moveTo(0, -cs);
        ctx.lineTo(cs * 0.72, cs * 0.65);
        ctx.lineTo(-cs * 0.72, cs * 0.65);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();
        if (full) {
          ctx.fillStyle = color;
          ctx.font = '700 20px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${label} ${Math.round(d)}m`, ax, ay + (Math.sin(ang) > 0.35 ? -24 : 30));
        }
      };

      const campDist = Math.hypot(player.x, player.z);
      drawRimArrow(0, 0, '#e3b959', 'CAMP');
      if (flareField && flareField.timer > 0) drawRimArrow(flareField.x, flareField.z, '#f3d078', 'FLARE');
      if (boarBoss && boarBoss.alive && isNightNow()) drawRimArrow(boarBoss.x, boarBoss.z, '#e0544e', 'BOAR');

      // Player arrow at map center
      const as = full ? 15 : 9;
      ctx.save();
      ctx.translate(S / 2, S / 2);
      ctx.rotate(Math.PI - player.rotY);
      ctx.fillStyle = '#f3f1ea';
      ctx.strokeStyle = '#0d1512';
      ctx.lineWidth = full ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -as);
      ctx.lineTo(as * 0.62, as * 0.8);
      ctx.lineTo(0, as * 0.32);
      ctx.lineTo(-as * 0.62, as * 0.8);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();

      // North marker
      ctx.fillStyle = '#e3b959';
      ctx.font = '700 ' + (full ? 26 : 15) + 'px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', S / 2, full ? 36 : 20);

      // Coordinates & current biome readout
      const curBiome = getBiomeForCoords(player.x, player.z);
      const coordTxt = `${Math.round(player.x)}, ${Math.round(player.z)}`;
      if (full) {
        ctx.font = '700 22px "Segoe UI", sans-serif';
        ctx.fillStyle = '#f3f1ea';
        ctx.textAlign = 'left';
        ctx.fillText(`${curBiome.label}`, 24, S - 52);
        ctx.fillStyle = '#a7b8ad';
        ctx.font = '700 19px "Segoe UI", sans-serif';
        ctx.fillText(`POS ${coordTxt} · CAMP ${Math.round(campDist)}m`, 24, S - 24);
        if (inView(0, 0, 12)) {
          ctx.fillStyle = '#e3b959';
          ctx.font = '700 20px "Segoe UI", sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText('CAMP', toMapX(0) - 14, toMapZ(0) - 12);
        }
        if (inView(CABIN_POS.x, CABIN_POS.z, 12)) {
          ctx.fillStyle = '#e3b959';
          ctx.font = '700 20px "Segoe UI", sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText('CABIN', toMapX(CABIN_POS.x) + 18, toMapZ(CABIN_POS.z) - 12);
        }
        ctx.strokeStyle = 'rgba(243,241,234,0.22)';
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, S - 4, S - 4);
      } else {
        ctx.font = '700 13px "Segoe UI", sans-serif';
        ctx.fillStyle = '#f3f1ea';
        ctx.textAlign = 'center';
        ctx.fillText(coordTxt, S / 2, S - 16);
      }
    }

    function toggleMap() {
      const m = document.getElementById('mapModal');
      const opening = m.classList.contains('hidden');
      m.classList.toggle('hidden', !opening);
      if (opening) {
        AudioSys.click();
        drawWorldMap(document.getElementById('mapCanvas'), 1040, true);
      }
    }

    // ---------- Endless leveling: grind to Level 100, no final ending ----------
    // XP required to advance FROM `level` TO `level + 1`:
    //  Lv 1-34:  steady linear climb (40 -> 535)
    //  Lv 35-49: noticeably slower each level (550 -> ~4,400, x1.16 per level)
    //  Lv 50-99: extreme grind (4,500 -> ~1.1M, x1.12 per level)

    // ---------- Derived stats (Market gear + Mystery accessories + Perks + Food buffs) ----------
    function gearBonus(key) {
      return (player.mysticGear || []).reduce((sum, g) => sum + (Number(g[key]) || 0), 0);
    }
    function equippedWeaponDef() {
      return findWeaponDrop(player.equippedWeapon);
    }
    function triggerFarmDrop(source, x, z) {
      const biome = getBiomeForCoords(x, z);
      const drop = rollFarmDrop(source, biome.xpMult);
      if (!drop) return;
      if (drop.kind === 'normal') {
        const d = drop.item;
        if (d.wood) { player.wood += d.wood; player.woodChopped += d.wood; }
        if (d.stone) player.stone += d.stone;
        if (d.food) player.food += d.food;
        if (d.embers) player.embers += d.embers;
        addFloatMsg(x, 2.5, z, `${d.icon} ${d.name} (${formatNormalDropGain(d)})`, '#a7b8ad', { duration: 1.8 });
        return;
      }
      const w = drop.item;
      const color = WEAPON_RARITY_COLOR[w.rarity] || '#e3b959';
      if (!Array.isArray(player.droppedWeapons)) player.droppedWeapons = [];
      if (player.droppedWeapons.length >= MAX_DROPPED_WEAPONS) {
        player.embers += w.salvageEmbers;
        addFloatMsg(x, 2.8, z, `✦ ${w.name} → +${w.salvageEmbers} Embers (Bag full)`, color, { duration: 2.4 });
        AudioSys.pickup();
        return;
      }
      player.droppedWeapons.push(w.id);
      const cur = equippedWeaponDef();
      const autoEquipped = getWeaponPower(w) > getWeaponPower(cur);
      if (autoEquipped) {
        player.equippedWeapon = w.id;
        recomputeMaxHp();
      }
      spawnBurst(x, 1.4, z, w.rarity === 'Relic' ? 0xe3b959 : w.rarity === 'Rare' ? 0xb48ce0 : 0x5b9bd5, w.rarity === 'Relic' ? 24 : 16, 5.5);
      if (w.rarity === 'Relic') AudioSys.levelUp();
      else AudioSys.craft();
      addFloatMsg(
        x, 2.9, z,
        `✦ ${w.rarity.toUpperCase()} DROP · ${w.name}! (${formatWeaponStats(w)})${autoEquipped ? ' · Equipped' : ''}`,
        color,
        { duration: 2.8 }
      );
      renderBag();
    }
    function salvageDroppedWeapon(idx) {
      if (!Array.isArray(player.droppedWeapons)) return;
      const id = player.droppedWeapons[idx];
      const w = findWeaponDrop(id);
      if (!w) return;
      player.droppedWeapons.splice(idx, 1);
      if (player.equippedWeapon === id && !player.droppedWeapons.includes(id)) {
        player.equippedWeapon = null;
      }
      player.embers += w.salvageEmbers;
      recomputeMaxHp();
      AudioSys.pickup();
      addFloatMsg(player.x, 2.4, player.z, `Salvaged ${w.name} → +${w.salvageEmbers} Embers`, '#e3b959');
      updateHUD(); renderMarket(); renderBag();
    }
    function recomputeMaxHp() {
      const ew = equippedWeaponDef();
      const target = 100 + (player.level - 1) * 20
        + (player.gearVitality ? 40 : 0) + (player.gearWard ? 80 : 0) + gearBonus('hp')
        + (ew ? ew.hpBonus : 0) + getMountHpBonus(player.activeMount, !!player.mounted);
      if (target > player.maxHp) player.hp += (target - player.maxHp);
      player.maxHp = target;
      player.hp = Math.min(player.hp, player.maxHp);
    }
    function weaponDamage() {
      const ew = equippedWeaponDef();
      const base = player.knifeTier >= 3 ? 42 : player.knifeTier === 2 ? 22 : player.hasAxe ? 18 : 12;
      const mult = 1 + (player.swordTier || 0) * 0.4 + (player.perks.damage || 0) * 0.15
        + gearBonus('dmg') / 100 + (ew ? ew.dmgPct / 100 : 0) + getMountDmgBonus(player.activeMount, !!player.mounted);
      return Math.round(base * mult);
    }
    function moveSpeedMult() {
      const ew = equippedWeaponDef();
      return 1 + (player.swiftBoots ? 0.12 : 0) + (player.perks.speed || 0) * 0.08
        + gearBonus('spd') / 100 + (ew ? ew.spdPct / 100 : 0) + (player.buffSpeedTimer > 0 ? 0.25 : 0)
        + getMountSpeedBonus(player.activeMount, !!player.mounted);
    }
    function regenRate() {
      return (player.perks.regen || 0) * 0.6 + (player.buffRegenTimer > 0 ? 1.2 : 0);
    }

    // ---------- Level milestone perks (Lv25 / 50 / 75) ----------
    const PERK_CHOICES = [
      { id: 'damage', name: 'Edge',   desc: '+15% damage' },
      { id: 'speed',  name: 'Fleet',  desc: '+8% move speed' },
      { id: 'regen',  name: 'Mend',   desc: '+0.6 HP/s passive regen' }
    ];
    function showNextPerk() {
      if (!pendingPerkMilestones.length || gameMode !== 'playing') return;
      const lv = pendingPerkMilestones[0];
      document.getElementById('perkTitle').textContent = `Level ${lv} Milestone`;
      const list = document.getElementById('perkList');
      list.innerHTML = PERK_CHOICES.map(p => `
        <div class="recipe-row can-craft">
          <div style="display:flex; gap:14px; align-items:center; min-width:0;">
            <span style="font-size:24px;">${p.id === 'damage' ? '⚔' : p.id === 'speed' ? '➤' : '✚'}</span>
            <div>
              <div style="font-size:13px; font-weight:750; color:#f3f1ea;">${p.name}</div>
              <div style="font-size:11.5px; color:#a7b8ad; line-height:1.45; margin-top:2px;">${p.desc}</div>
            </div>
          </div>
          <button class="craft-btn" data-perk="${p.id}">Choose</button>
        </div>`).join('');
      list.querySelectorAll('[data-perk]').forEach(btn => {
        btn.addEventListener('click', () => {
          player.perks[btn.dataset.perk] = (player.perks[btn.dataset.perk] || 0) + 1;
          AudioSys.levelUp();
          pendingPerkMilestones.shift();
          document.getElementById('perkModal').classList.add('hidden');
          addFloatMsg(player.x, 2.8, player.z, 'Perk chosen: ' + btn.dataset.perk.toUpperCase(), '#e3b959');
          updateHUD();
          renderBag();
          if (pendingPerkMilestones.length) showNextPerk();
        });
      });
      document.getElementById('perkModal').classList.remove('hidden');
    }

    // ---------- Campfire cooking (60-second food buffs) ----------
    const COOK_RECIPES = [
      { id: 'fish', name: 'Cooked Fish', desc: '+34 Hunger, +25 HP & Regen buff (1.2 HP/s, 60s)', cost: { food: 1, wood: 2 }, type: 'cookedFish' },
      { id: 'tonic', name: 'Berry Tonic', desc: '+15 Hunger & Speed buff (+25%, 60s)', cost: { food: 1, wood: 1 }, type: 'berryTonic' }
    ];
    function renderCook() {
      const list = document.getElementById('cookList');
      if (!list) return;
      list.innerHTML = COOK_RECIPES.map(r => {
        const costTxt = Object.entries(r.cost).map(([k, v]) => `${v} ${k}`).join(' + ');
        const can = Object.entries(r.cost).every(([k, v]) => player[k] >= v);
        return `<div class="recipe-row${can ? ' can-craft' : ''}">
          <div style="display:flex; gap:14px; align-items:center; min-width:0;">
            <span style="font-size:24px;">${r.id === 'fish' ? '🍲' : '🧪'}</span>
            <div>
              <div style="font-size:13px; font-weight:750; color:#f3f1ea;">${r.name} <span style="color:#93a89c;">× ${player[r.type]}</span></div>
              <div style="font-size:11.5px; color:#a7b8ad; line-height:1.45; margin-top:2px;">${r.desc} • ${costTxt}</div>
            </div>
          </div>
          <button class="craft-btn" data-cook="${r.id}" ${can ? '' : 'disabled'}>Cook</button>
        </div>`;
      }).join('');
      list.querySelectorAll('[data-cook]').forEach(btn => {
        btn.addEventListener('click', () => {
          const r = COOK_RECIPES.find(x => x.id === btn.dataset.cook);
          if (!r || !Object.entries(r.cost).every(([k, v]) => player[k] >= v)) return;
          Object.entries(r.cost).forEach(([k, v]) => { player[k] -= v; });
          player[r.type]++;
          AudioSys.eat();
          addFloatMsg(player.x, 2.2, player.z, `${r.name} cooked — in your Bag`, '#e3b959');
          updateHUD(); renderCook(); renderBag();
        });
      });
    }
    function toggleCook() {
      const m = document.getElementById('cookModal');
      if (m.classList.contains('hidden')) {
        renderCook(); m.classList.remove('hidden'); AudioSys.init(); AudioSys.click();
      } else { m.classList.add('hidden'); AudioSys.click(); }
    }
    function useCooked(type) {
      if (type === 'cookedFish' && player.cookedFish > 0) {
        player.cookedFish--;
        player.hunger = Math.min(100, player.hunger + 34);
        player.hp = Math.min(player.maxHp, player.hp + 25);
        player.buffRegenTimer = 60;
        addFloatMsg(player.x, 2.3, player.z, 'Regen buff 60s (+1.2 HP/s)', '#e3b959');
      } else if (type === 'berryTonic' && player.berryTonic > 0) {
        player.berryTonic--;
        player.hunger = Math.min(100, player.hunger + 15);
        player.buffSpeedTimer = 60;
        addFloatMsg(player.x, 2.3, player.z, 'Speed buff 60s (+25%)', '#e3b959');
      } else return;
      AudioSys.eat();
      updateHUD(); renderBag();
    }

    function gainExp(amt) {
      const mult = player.inCabinBuff ? 2 : 1;
      if (player.level >= LEVEL_CAP) { player.exp = 0; return; }
      player.exp += amt * mult;
      while (player.level < LEVEL_CAP && player.exp >= player.nextExp) {
        player.exp -= player.nextExp;
        const prevLevel = player.level;
        player.level++;
        player.nextExp = xpRequiredForLevel(player.level);
        recomputeMaxHp();
        player.hp = player.maxHp;
        const unlockedSkill = getNewlyUnlockedSkill(prevLevel, player.level);
        if (unlockedSkill) {
          addFloatMsg(player.x, 3.6, player.z, `Skill Unlocked: ${unlockedSkill.name} [${unlockedSkill.key}]`, unlockedSkill.accentHex);
        }
        if (PERK_CHOICES && [25, 50, 75].includes(player.level) && !player.perksClaimed[player.level]) {
          player.perksClaimed[player.level] = true;
          pendingPerkMilestones.push(player.level);
        }
        AudioSys.levelUp();
        spawnBurst(player.x, 1.4, player.z, 0xfde047, 18, 6);
        addFloatMsg(player.x, 2.8, player.z, `LEVEL UP! LV.${player.level}`, '#e3b959');
        if (player.level === 35) addFloatMsg(player.x, 3.4, player.z, 'XP gains are now much slower...', '#e3b959');
        if (player.level === 50) addFloatMsg(player.x, 3.4, player.z, 'EXTREME grind begins: Lv50-100', '#e3b959');
        if (player.level >= LEVEL_CAP) addFloatMsg(player.x, 3.4, player.z, 'LEVEL 100 REACHED — MAX', '#e3b959');
      }
      if (player.level >= LEVEL_CAP) { player.exp = 0; player.nextExp = Infinity; }
      showNextPerk();
      checkChapterProgress();
    }

    function checkChapterProgress() {
      if (player.chapter === 1 && player.knifeTier >= 1) {
        player.chapter = 2; showStory(2);
      } else if (player.chapter === 2 && player.knifeTier >= 2) {
        player.chapter = 3; showStory(3);
      } else if (player.chapter === 3 && player.fishCaught >= 2) {
        player.chapter = 4; showStory(4);
      } else if (player.chapter === 4 && player.hasAxe && player.woodChopped >= 12) {
        player.chapter = 5; showStory(5);
      } else if (player.chapter === 5 && player.cabinStage >= 3) {
        player.chapter = 6;
        if (!boarBoss) {
          boarBoss = createAlphaBoar(network.boss ? network.boss.tier : 0);
          if (network.connected && network.boss) applyNetworkBoss(network.boss);
          const showNow = isNightNow() && boarBoss.alive;
          boarBoss.mesh.visible = showNow;
          document.getElementById('bossBarContainer').classList.toggle('hidden', !showNow);
        }
        showStory(6);
      }
    }

    function getObjectivePos() {
      if (player.chapter === 1 && sharpStoneObj && !sharpStoneObj.collected) return { x: sharpStoneObj.x, z: sharpStoneObj.z };
      if (player.chapter === 2) return null;
      if (player.chapter === 3) {
        const f = fishes.find(fi => fi.alive);
        return f ? { x: f.x, z: f.z } : { x: RIVER_X + 3, z: 0 };
      }
      if (player.chapter === 4) {
        const t = trees.find(tr => tr.alive);
        return t ? { x: t.x, z: t.z } : null;
      }
      if (player.chapter === 5) return { x: CABIN_POS.x, z: CABIN_POS.z };
      if (player.chapter === 6 && boarBoss && boarBoss.alive) return { x: boarBoss.x, z: boarBoss.z };
      return null;
    }

    // ---------- Crafting ----------
    function getRecipes() {
      return [
        {
          id: 'real_knife', icon: '🔪', name: 'Real Knife',
          desc: 'Lv.2 + 2 Stone — Stronger tool & unlocks fishing quest!',
          done: player.knifeTier >= 2,
          can: player.level >= 2 && player.stone >= 2 && player.knifeTier < 2,
          cost: `Lv.2 • 2 🪨`,
          action: () => { player.stone -= 2; player.knifeTier = 2; player.activeTool = 1; gainExp(25); updateHeroToolVisual(); }
        },
        {
          id: 'iron_axe', icon: '🪓', name: 'Iron Axe',
          desc: '3 Stone + 1 Wood — Cuts pine trees quickly!',
          done: player.hasAxe,
          can: player.stone >= 3 && !player.hasAxe,
          cost: `3 🪨`,
          action: () => { player.stone -= 3; player.hasAxe = true; player.activeTool = 2; gainExp(25); updateHeroToolVisual(); }
        },
        {
          id: 'cabin_1', icon: '🪵', name: 'Cabin Stage 1: Foundation',
          desc: '4 Wood — Timber floor east of camp.',
          done: player.cabinStage >= 1,
          can: player.cabinStage === 0 && player.wood >= 4,
          cost: `4 🪵`,
          action: () => { player.wood -= 4; player.cabinStage = 1; updateCabinVisuals(); gainExp(30); addFloatMsg(CABIN_POS.x, 3, CABIN_POS.z, 'Foundation Built!', '#fde047'); }
        },
        {
          id: 'cabin_2', icon: '🧱', name: 'Cabin Stage 2: Log Walls',
          desc: '4 Wood + 2 Stone — Solid timber shelter walls.',
          done: player.cabinStage >= 2,
          can: player.cabinStage === 1 && player.wood >= 4 && player.stone >= 2,
          cost: `4 🪵 • 2 🪨`,
          action: () => { player.wood -= 4; player.stone -= 2; player.cabinStage = 2; updateCabinVisuals(); gainExp(35); addFloatMsg(CABIN_POS.x, 3.5, CABIN_POS.z, 'Walls Complete!', '#fde047'); }
        },
        {
          id: 'cabin_3', icon: '🏡', name: 'Cabin Stage 3: Full Roof',
          desc: '4 Wood + 2 Stone — Unlocks 2x EXP & HP Regen buff!',
          done: player.cabinStage >= 3,
          can: player.cabinStage === 2 && player.wood >= 4 && player.stone >= 2,
          cost: `4 🪵 • 2 🪨`,
          action: () => { player.wood -= 4; player.stone -= 2; player.cabinStage = 3; updateCabinVisuals(); gainExp(55); addFloatMsg(CABIN_POS.x, 4.2, CABIN_POS.z, 'CABIN COMPLETE!', '#6ee7b7'); }
        },
        {
          id: 'cabin_bed', icon: '🛏️', name: 'Cozy Cabin Bed',
          desc: '12 Wood — Rest inside cabin to heal faster, slow hunger & sleep until dawn.',
          done: !!player.hasCabinBed,
          can: player.cabinStage >= 3 && !player.hasCabinBed && player.wood >= 12,
          cost: `12 🪵`,
          action: () => { player.wood -= 12; player.hasCabinBed = true; updateCabinVisuals(); gainExp(45); addFloatMsg(CABIN_POS.x + 1.2, 2.4, CABIN_POS.z - 1.0, 'Cabin Bed crafted!', '#e3b959'); }
        },
        {
          id: 'hunters_blade', icon: '⚔️', name: "Hunter's Blade",
          desc: '4 Wood + 4 Stone — Glowing blade, massive boar damage!',
          done: player.knifeTier >= 3,
          can: player.knifeTier < 3 && player.wood >= 4 && player.stone >= 4,
          cost: `4 🪵 • 4 🪨`,
          action: () => { player.wood -= 4; player.stone -= 4; player.knifeTier = 3; player.activeTool = 1; gainExp(50); updateHeroToolVisual(); }
        }
      ];
    }

    // ---------- Bag (inventory: materials, food, tools) ----------
    let lastBagKey = '';
    function bagKey() {
      return [player.level, player.bossTier || 0, pendingSalvageKey, pendingNewGameConfirm ? 1 : 0, syncState,
        player.wood, player.stone, player.food, player.knifeTier, player.hasAxe, player.activeTool,
        player.cookedFish, player.berryTonic, player.flares, player.embers, player.equippedWeapon || '',
        player.activeMount || '', player.mounted ? 1 : 0, JSON.stringify(player.ownedMounts || []),
        JSON.stringify(player.perks), JSON.stringify(player.mysticGear), JSON.stringify(player.droppedWeapons || [])].join('|');
    }
    function renderBag() {
      const list = document.getElementById('bagList');
      if (!list) return;
      const toolNames = ['Bare Hands', 'Sharp Stone', 'Real Knife', "Hunter's Blade"];
      const toolIcons = ['✊', '🪨', '🔪', '⚔️'];
      const nextMs = getNextMilestone(player.level, player.ownedMounts || [], player.perksClaimed || {}, player.bossTier || 0);
      const msBanner = nextMs
        ? `<div class="recipe-row" style="padding:10px 14px; border-color:rgba(227,185,89,0.22);"><div style="font-size:11px; color:#a7b8ad; font-weight:700; letter-spacing:0.08em; text-transform:uppercase;">Next Milestone</div><div style="font-size:11.5px; color:#e3b959; font-weight:800;">${nextMs.label}${player.level < nextMs.level ? ` · Lv ${nextMs.level}` : ''}</div></div>`
        : '';
      const rows = [
        { icon: '🪵', name: 'Wood', desc: 'Chop pine trees — craft & cabin building', meta: '× <span id="hudWoodCount">' + player.wood + '</span>' },
        { icon: '🪨', name: 'Stone', desc: 'Mine rocks with F — tools & upgrades', meta: '× <span id="hudStoneCount">' + player.stone + '</span>' },
        { icon: '🐟', name: 'Food', desc: 'Fish & berries — press E to eat', meta: '× ' + player.food, btn: player.food > 0 ? 'Eat' : null, act: 'eat' },
        { icon: '✦', name: 'Camp Flare', desc: 'Deploy a 90s refuge that drives night creatures back', meta: `× ${player.flares}`, btn: player.flares > 0 && !(flareField && flareField.timer > 0) ? 'Deploy' : null, act: 'flare' },
        { icon: toolIcons[player.knifeTier], name: toolNames[player.knifeTier], desc: 'Hand weapon — press 1 to equip', meta: player.activeTool === 1 ? 'Equipped' : '', btn: player.activeTool === 1 ? null : 'Equip', act: 'knife' },
        { icon: '🪓', name: 'Iron Axe', desc: player.hasAxe ? 'Chops trees fast — press 2 to equip' : 'Not crafted yet — press U (3 Stone + 1 Wood)', meta: player.activeTool === 2 ? 'Equipped' : '', btn: player.hasAxe && player.activeTool !== 2 ? 'Equip' : null, act: 'axe' },
        { icon: '⚔️', name: player.swordTier >= 3 ? 'Masterwork Sword' : player.swordTier === 2 ? 'Hunter Sword' : player.swordTier === 1 ? 'Iron Sword' : 'No Sword', desc: player.swordTier > 0 ? `Weapon bonus +${player.swordTier * 40}% damage` : 'Buy a sword at the Market (🛒 top-right)', meta: player.swordTier > 0 ? 'Owned' : '' },
        ...(player.gearVitality ? [{ icon: '🧿', name: 'Vitality Charm', desc: '+40 Max HP', meta: 'Owned' }] : []),
        ...(player.swiftBoots ? [{ icon: '🥾', name: 'Swift Boots', desc: '+12% move speed', meta: 'Owned' }] : []),
        ...(player.gearWard ? [{ icon: '🔶', name: 'Warding Charm', desc: '+80 Max HP', meta: 'Owned' }] : []),
        { icon: '🍲', name: 'Cooked Fish', desc: 'Eat for +34 Hunger, +25 HP & 60s Regen', meta: '× ' + player.cookedFish, btn: player.cookedFish > 0 ? 'Eat' : null, act: 'fish' },
        { icon: '🧪', name: 'Berry Tonic', desc: 'Drink for +15 Hunger & 60s Speed (+25%)', meta: '× ' + player.berryTonic, btn: player.berryTonic > 0 ? 'Drink' : null, act: 'tonic' },
        ...(Object.entries(player.perks).some(([, v]) => v > 0) ? [{
          icon: '✦', name: 'Milestone Perks',
          desc: Object.entries(player.perks).filter(([, v]) => v > 0).map(([k, v]) => k + ' ×' + v).join(' · '),
          meta: 'Permanent'
        }] : []),
        ...(player.mysticGear || []).map((g, i) => {
          const sk = 'salvage:' + i;
          const needsConfirm = g.rarity !== 'Common';
          const confirming = needsConfirm && pendingSalvageKey === sk;
          return {
            icon: '◈', name: g.name,
            desc: `${g.rarity} · +${g.hp} HP · +${g.dmg}% dmg · +${g.spd}% speed`,
            meta: RARITY_SALVAGE[g.rarity] + ' Embers',
            btn: confirming ? 'Confirm?' : 'Salvage', act: sk,
            confirming
          };
        }),
        ...(player.ownedMounts || []).map(id => {
          const mt = findMountDef(id);
          if (!mt) return null;
          const isActive = player.activeMount === id;
          const isRiding = isActive && player.mounted;
          return {
            icon: mt.icon,
            name: mt.name,
            desc: `${mt.desc} · Press G to mount/dismount`,
            meta: isRiding ? 'Riding' : isActive ? 'Equipped' : 'Owned',
            btn: isRiding ? 'Dismount' : isActive ? 'Summon' : 'Equip',
            act: isRiding ? 'dismount' : isActive ? 'summonMount' : 'equipMount:' + id,
          };
        }).filter(Boolean),
        ...(player.droppedWeapons || []).map((id, i) => {
          const w = findWeaponDrop(id);
          if (!w) return null;
          const isEq = player.equippedWeapon === id && (player.droppedWeapons || []).indexOf(id) === i;
          const sk = 'salvageWeapon:' + i;
          const needsConfirm = isEq && w.rarity !== 'Special';
          const confirming = needsConfirm && pendingSalvageKey === sk;
          return {
            icon: w.icon,
            name: w.name,
            desc: `${w.rarity} · ${formatWeaponStats(w)}`,
            meta: isEq ? 'Equipped' : `${w.salvageEmbers} E`,
            btn: isEq ? (confirming ? 'Confirm?' : 'Salvage') : 'Equip',
            act: isEq ? sk : 'equipWeapon:' + id,
            confirming
          };
        }).filter(Boolean)
      ];
      const saveFooter = '';
      list.innerHTML = msBanner + rows.map(r => `
        <div class="recipe-row">
          <div style="display:flex; gap:14px; align-items:center; min-width:0;">
            <span style="font-size:26px;">${r.icon}</span>
            <div style="min-width:0;">
              <div style="font-size:13px; font-weight:750; color:#f3f1ea;">${r.name} <span style="color:#93a89c; font-weight:700;">${r.meta}</span></div>
              <div style="font-size:11.5px; color:#a7b8ad; line-height:1.45; margin-top:2px;">${r.desc}</div>
            </div>
          </div>
          ${r.btn ? `<button class="craft-btn${r.confirming ? ' btn-confirm-danger' : ''}" data-bag-act="${r.act}">${r.btn}</button>` : ''}
        </div>`).join('') + saveFooter;
      const impInput = list.querySelector('#bagImportInput');
      if (impInput) {
        impInput.addEventListener('change', (ev) => {
          const file = ev.target && ev.target.files ? ev.target.files[0] : null;
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            const res = parseImportedSaveJson(String(reader.result || ''));
            if (!res.ok) { addFloatMsg(player.x, 2.5, player.z, res.error, '#e0544e'); return; }
            applySaveData(res.data);
            saveGame(true);
            AudioSys.craft();
            addFloatMsg(player.x, 2.6, player.z, `Save imported (${formatSaveSummary(res.data)})`, '#e3b959');
            updateHUD(); renderBag();
          };
          reader.readAsText(file);
        });
      }
      list.querySelectorAll('[data-bag-act]').forEach(btn => {
        btn.addEventListener('click', () => {
          AudioSys.click();
          const act = btn.dataset.bagAct;
          if (act === 'exportSave') {
            const ok = downloadSaveJson(`wildbound-${safeSlotKey(selectedServer, roomCode)}.json`, collectSaveData());
            addFloatMsg(player.x, 2.4, player.z, ok ? 'Save exported (.json)' : 'Export failed', ok ? '#e3b959' : '#e0544e');
            return;
          }
          if (act === 'importSave') {
            if (impInput) impInput.click();
            return;
          }
          if (act === 'newGame') {
            if (!pendingNewGameConfirm) {
              pendingNewGameConfirm = true;
              if (pendingNewGameTimer) clearTimeout(pendingNewGameTimer);
              pendingNewGameTimer = setTimeout(() => { pendingNewGameConfirm = false; if (!isModalHidden('bagModal')) renderBag(); }, 4000);
              renderBag();
              return;
            }
            pendingNewGameConfirm = false;
            if (pendingNewGameTimer) { clearTimeout(pendingNewGameTimer); pendingNewGameTimer = 0; }
            clearSaveGame(currentWorldKey(), true);
            dismissSaveConflict();
            initWorld();
            document.getElementById('bagModal').classList.add('hidden');
            showStory(1);
            startTutorial(false);
            addFloatMsg(player.x, 2.6, player.z, 'New adventure started', '#e3b959');
            return;
          }
          if (act === 'eat') eatFood();
          else if (act === 'flare') deployCampFlare();
          else if (act === 'fish') useCooked('cookedFish');
          else if (act === 'tonic') useCooked('berryTonic');
          else if (act === 'knife') { player.activeTool = 1; updateHeroToolVisual(); }
          else if (act === 'axe') { player.activeTool = 2; updateHeroToolVisual(); }
          else if (act.startsWith('salvage:')) {
            const idx = Number(act.split(':')[1]);
            const g = player.mysticGear && player.mysticGear[idx];
            if (g && g.rarity !== 'Common' && pendingSalvageKey !== act) {
              pendingSalvageKey = act; pendingSalvageTimer = 3.5;
            } else {
              pendingSalvageKey = ''; pendingSalvageTimer = 0;
              salvageGear(idx);
            }
          }
          else if (act.startsWith('equipWeapon:')) {
            player.equippedWeapon = act.slice('equipWeapon:'.length);
            recomputeMaxHp();
            AudioSys.click();
          }
          else if (act === 'dismount') dismountPlayer('Dismounted');
          else if (act === 'summonMount') { if (!player.mounted) toggleMount(); }
          else if (act.startsWith('equipMount:')) {
            const id = act.slice('equipMount:'.length);
            if ((player.ownedMounts || []).includes(id)) {
              player.activeMount = id;
              if (player.mounted) { syncPlayerMountMesh(); recomputeMaxHp(); }
              AudioSys.click();
            }
          }
          else if (act.startsWith('salvageWeapon:')) {
            const idx = Number(act.split(':')[1]);
            const w = findWeaponDrop(player.droppedWeapons && player.droppedWeapons[idx]);
            if (w && w.rarity !== 'Special' && pendingSalvageKey !== act) {
              pendingSalvageKey = act; pendingSalvageTimer = 3.5;
            } else {
              pendingSalvageKey = ''; pendingSalvageTimer = 0;
              salvageDroppedWeapon(idx);
            }
          }
          updateHUD();
          renderBag();
        });
      });
      lastBagKey = bagKey();
    }

    function toggleBag() {
      const m = document.getElementById('bagModal');
      if (m.classList.contains('hidden')) {
        if (!document.getElementById('craftModal').classList.contains('hidden')) return;
        renderBag();
        m.classList.remove('hidden');
        AudioSys.click();
      } else {
        m.classList.add('hidden');
        AudioSys.click();
      }
    }

    // ---------- Mystery Chest rarity rolls + Daily Deals + Ember salvage ----------
    function activeDealFor(itemId) {
      return getActiveDeal(itemId, dayNumber, player.dailyClaimed);
    }
    function marketCostFor(item) {
      return getDiscountedCost(item, dayNumber, player.dailyClaimed);
    }
    function rollMysteryChest(useEmbers) {
      if ((player.mysticGear || []).length >= MYSTIC_GEAR_CAP) return;
      if (useEmbers) { if (player.embers < MYSTERY_CHEST_EMBER_COST) return; player.embers -= MYSTERY_CHEST_EMBER_COST; }
      else {
        if (!canAffordCost(player, MYSTERY_CHEST_MATS)) return;
        Object.entries(MYSTERY_CHEST_MATS).forEach(([k, v]) => { player[k] -= v; });
      }
      const g = rollMysticGear();
      player.mysticGear.push(g);
      recomputeMaxHp();
      AudioSys.craft();
      addFloatMsg(player.x, 2.8, player.z, `${g.rarity} ${g.name}: +${g.hp} HP · +${g.dmg}% dmg · +${g.spd}% speed`, '#e3b959');
      updateHUD(); renderMarket(); renderBag();
    }
    function salvageGear(idx) {
      const g = player.mysticGear && player.mysticGear[idx];
      if (!g) return;
      const gain = getSalvageValue(g.rarity);
      player.mysticGear.splice(idx, 1);
      player.embers += gain;
      recomputeMaxHp();
      AudioSys.pickup();
      addFloatMsg(player.x, 2.4, player.z, `Salvaged ${g.name} → +${gain} Embers`, '#e3b959');
      updateHUD(); renderMarket(); renderBag();
    }

    // ---------- Market (tabbed, sorted, minimalist permanent gear & deals) ----------
    let marketTab = 'deals'; // 'deals' | 'gear' | 'mounts' | 'exchange'
    function renderMarket() {
      const list = document.getElementById('marketList');
      if (!list) return;
      if (player.dailyClaimed.day !== dayNumber) player.dailyClaimed = { day: dayNumber, ids: [] };
      const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
      const deals = getDailyDeals(dayNumber);
      const dealIds = new Set(deals.map(d => d.id));
      const missingText = (costObj, emberNeed = 0) => {
        const miss = [];
        Object.entries(costObj || {}).forEach(([k, v]) => {
          const diff = Number(v) - Number(player[k] || 0);
          if (diff > 0) miss.push(`${diff} ${cap(k)}`);
        });
        const eDiff = Number(emberNeed || 0) - Number(player.embers || 0);
        if (eDiff > 0) miss.push(`${eDiff} Ember`);
        return miss.length ? `Need ${miss.join(', ')}` : 'Ready';
      };
      const formatCost = (costObj, emberNeed = 0) => {
        const parts = Object.entries(costObj || {})
          .filter(([, v]) => Number(v) > 0)
          .map(([k, v]) => `${v} ${cap(k)}`);
        if (emberNeed > 0) parts.push(`${emberNeed} Ember`);
        return parts.join(' · ');
      };
      const resStrip = `<div class="mkt-resources">
        <span class="mkt-res-pill"><b>${player.wood || 0}</b>Wood</span>
        <span class="mkt-res-pill"><b>${player.stone || 0}</b>Stone</span>
        <span class="mkt-res-pill"><b>${player.fangs || 0}</b>Fang</span>
        <span class="mkt-res-pill"><b>${player.silk || 0}</b>Silk</span>
        <span class="mkt-res-pill amber"><b>${player.embers || 0}</b>Ember</span>
      </div>`;
      const tabsHtml = `<div class="mkt-tabs" role="tablist">
        ${[['deals', 'Deals'], ['gear', 'Gear'], ['mounts', 'Mounts'], ['exchange', 'Exchange']].map(([id, label]) =>
          `<button type="button" role="tab" aria-selected="${marketTab === id}" class="mkt-tab${marketTab === id ? ' active' : ''}" data-mkt-tab="${id}">${label}</button>`
        ).join('')}
      </div>`;

      const renderItemRow = (it) => {
        const owned = isMarketItemOwned(player, it.id);
        const lvlOk = player.level >= it.reqLevel;
        const cost = marketCostFor(it);
        const afford = canAffordCost(player, cost);
        const deal = activeDealFor(it.id);
        const canBuy = !owned && lvlOk && afford;
        const costTxt = formatCost(cost);
        const statusTxt = owned ? '' : !lvlOk ? `Lv ${it.reqLevel} required` : !afford ? missingText(cost) : costTxt;
        const statusCls = canBuy ? 'ok' : (!owned ? 'miss' : '');
        const btnLabel = owned ? 'Owned' : (!lvlOk ? `Lv ${it.reqLevel}` : 'Buy');
        return `<div class="mkt-row${canBuy ? ' ready' : ''}${owned ? ' owned' : ''}">
          <div class="mkt-row-left">
            <div class="mkt-icon">${it.icon}</div>
            <div class="mkt-info">
              <div class="mkt-title">${it.name}${deal ? `<span class="deal-tag">−${deal.pct}%</span>` : ''}</div>
              <div class="mkt-meta">${it.desc}</div>
              ${owned ? '' : `<div class="mkt-status ${statusCls}">${statusTxt}${canBuy ? '' : (lvlOk ? ` · ${costTxt}` : '')}</div>`}
            </div>
          </div>
          <button type="button" class="mkt-btn${canBuy ? ' primary' : ''}" data-market-id="${it.id}" ${canBuy ? '' : 'disabled'}>${btnLabel}</button>
        </div>`;
      };

      const sortMarketItems = (items) => [...items].sort((a, b) => {
        const rank = (it) => {
          if (isMarketItemOwned(player, it.id)) return 3;
          const lvlOk = player.level >= it.reqLevel;
          if (lvlOk && canAffordCost(player, marketCostFor(it))) return 0;
          if (lvlOk) return 1;
          return 2;
        };
        const ra = rank(a), rb = rank(b);
        return ra !== rb ? ra - rb : a.reqLevel - b.reqLevel;
      });

      let bodyHtml = '';
      if (marketTab === 'deals') {
        const dealItems = sortMarketItems(MARKET_ITEMS.filter(it => dealIds.has(it.id)));
        bodyHtml = `<div class="mkt-section-label">Day ${dayNumber} Discounts</div>
          <div class="mkt-items">${dealItems.map(renderItemRow).join('')}</div>`;
      } else if (marketTab === 'gear') {
        bodyHtml = `<div class="mkt-items">${sortMarketItems(MARKET_ITEMS).map(renderItemRow).join('')}</div>`;
      } else if (marketTab === 'mounts') {
        bodyHtml = `<div class="mkt-section-label">Press G to mount</div><div class="mkt-items">` +
          MOUNT_DEFS.map(mt => {
            const owned = (player.ownedMounts || []).includes(mt.id);
            const active = player.activeMount === mt.id;
            const lvlOk = player.level >= mt.reqLevel;
            const afford = canAffordMount(player, mt);
            const canBuy = !owned && lvlOk && afford;
            const costTxt = formatCost(mt.cost, mt.emberCost);
            const statusTxt = owned ? (active ? 'Equipped' : 'Ready to equip') : !lvlOk ? `Lv ${mt.reqLevel} required` : !afford ? missingText(mt.cost, mt.emberCost) : costTxt;
            const btnLabel = owned ? (active ? 'Active' : 'Equip') : (!lvlOk ? `Lv ${mt.reqLevel}` : 'Buy');
            const btnCls = canBuy ? ' primary' : (owned && !active ? ' ghost-amber' : '');
            return `<div class="mkt-row${canBuy ? ' ready' : ''}">
              <div class="mkt-row-left">
                <div class="mkt-icon">${mt.icon}</div>
                <div class="mkt-info">
                  <div class="mkt-title">${mt.name}</div>
                  <div class="mkt-meta">${mt.desc}</div>
                  <div class="mkt-status ${canBuy || active ? 'ok' : (!owned ? 'miss' : '')}">${statusTxt}</div>
                </div>
              </div>
              <button type="button" class="mkt-btn${btnCls}" data-mount-id="${mt.id}" ${(owned && active) || (!owned && !canBuy) ? 'disabled' : ''}>${btnLabel}</button>
            </div>`;
          }).join('') + `</div>`;
      } else {
        const chestFull = (player.mysticGear || []).length >= MYSTIC_GEAR_CAP;
        const chestCanMats = !chestFull && canAffordCost(player, MYSTERY_CHEST_MATS);
        const chestCanEmbers = !chestFull && player.embers >= MYSTERY_CHEST_EMBER_COST;
        bodyHtml = `<div class="mkt-section-label">Mystery Chest · ${(player.mysticGear || []).length}/${MYSTIC_GEAR_CAP}</div>
          <div class="mkt-row${chestCanMats || chestCanEmbers ? ' ready' : ''}">
            <div class="mkt-row-left">
              <div class="mkt-icon">🎁</div>
              <div class="mkt-info">
                <div class="mkt-title">Mystery Accessory</div>
                <div class="mkt-meta">Random +HP / +Damage / +Speed</div>
                <div class="mkt-status">6 Wood · 6 Stone · 1 Fang · 1 Silk</div>
              </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:6px;">
              <button type="button" class="mkt-btn${chestCanMats ? ' primary' : ''}" data-chest="mats" ${chestCanMats ? '' : 'disabled'}>Roll</button>
              <button type="button" class="mkt-btn${chestCanEmbers ? ' ghost-amber' : ''}" data-chest="embers" ${chestCanEmbers ? '' : 'disabled'}>${MYSTERY_CHEST_EMBER_COST} Ember</button>
            </div>
          </div>
          <div class="mkt-section-label" style="margin-top:8px;">Convert to Embers</div>
          <div class="mkt-convert-grid">
            ${CONVERT_ROWS.map(c => {
              const can = canAffordCost(player, c.cost);
              return `<button type="button" class="mkt-convert-btn" data-convert="${c.id}" ${can ? '' : 'disabled'}>${c.name}</button>`;
            }).join('')}
          </div>`;
      }

      list.innerHTML = resStrip + tabsHtml + bodyHtml;
      list.querySelectorAll('[data-mkt-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          marketTab = btn.dataset.mktTab || 'deals';
          AudioSys.click();
          renderMarket();
        });
      });
      list.querySelectorAll('[data-mount-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const mt = findMountDef(btn.dataset.mountId);
          if (!mt) return;
          if (!Array.isArray(player.ownedMounts)) player.ownedMounts = [];
          if (player.ownedMounts.includes(mt.id)) {
            player.activeMount = mt.id;
            if (player.mounted) { syncPlayerMountMesh(); recomputeMaxHp(); }
            AudioSys.click();
            addFloatMsg(player.x, 2.4, player.z, `${mt.icon} ${mt.name} equipped (G to ride)`, '#e3b959');
          } else {
            if (player.level < mt.reqLevel || !canAffordMount(player, mt)) return;
            Object.entries(mt.cost).forEach(([k, v]) => { player[k] -= v; });
            player.embers -= mt.emberCost;
            player.ownedMounts.push(mt.id);
            player.activeMount = mt.id;
            AudioSys.levelUp();
            addFloatMsg(player.x, 2.8, player.z, `${mt.icon} ${mt.name} unlocked! Press G to ride`, '#e3b959');
          }
          updateHUD(); renderMarket(); renderBag();
        });
      });
      list.querySelectorAll('[data-market-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const it = MARKET_ITEMS.find(m => m.id === btn.dataset.marketId);
          if (!it) return;
          const cost = marketCostFor(it);
          if (isMarketItemOwned(player, it.id) || player.level < it.reqLevel || !canAffordCost(player, cost)) return;
          Object.entries(cost).forEach(([k, v]) => { player[k] -= v; });
          if (activeDealFor(it.id)) { player.dailyClaimed.ids.push(it.id); }
          applyMarketItemPurchase(player, it.id, recomputeMaxHp);
          AudioSys.craft();
          addFloatMsg(player.x, 2.6, player.z, `${it.name} acquired! ${it.desc}`, '#e3b959');
          updateHUD(); renderMarket(); renderBag();
        });
      });
      list.querySelectorAll('[data-chest]').forEach(btn => {
        btn.addEventListener('click', () => rollMysteryChest(btn.dataset.chest === 'embers'));
      });
      list.querySelectorAll('[data-convert]').forEach(btn => {
        btn.addEventListener('click', () => {
          const c = CONVERT_ROWS.find(x => x.id === btn.dataset.convert);
          if (!c || !canAffordCost(player, c.cost)) return;
          Object.entries(c.cost).forEach(([k, v]) => { player[k] -= v; });
          player.embers += c.gain;
          AudioSys.pickup();
          addFloatMsg(player.x, 2.4, player.z, `+${c.gain} Embers`, '#e3b959');
          updateHUD(); renderMarket(); renderBag();
        });
      });
    }
    function toggleMarket() {
      const m = document.getElementById('marketModal');
      if (m.classList.contains('hidden')) {
        document.getElementById('bagModal').classList.add('hidden');
        renderMarket();
        m.classList.remove('hidden');
        AudioSys.click();
      } else {
        m.classList.add('hidden');
        AudioSys.click();
      }
    }

    function openCraftModal() {
      if (gameMode !== 'playing') return;
      document.getElementById('bagModal').classList.add('hidden');
      document.getElementById('marketModal').classList.add('hidden');
      AudioSys.click();
      const list = document.getElementById('craftList');
      list.innerHTML = '';
      getRecipes().forEach(r => {
        const row = document.createElement('div');
        row.className = 'recipe-row' + (r.can ? ' can-craft' : '');
        row.innerHTML = `
          <div style="display:flex; gap:11px; align-items:center; min-width:0;">
            <span style="font-size:26px;">${r.icon}</span>
            <div style="min-width:0;">
              <div style="font-size:13px; font-weight:750; color:#f3f1ea;">${r.name}</div>
              <div style="font-size:11.5px; color:#a7b8ad; line-height:1.45; margin-top:2px;">${r.desc}</div>
              <div style="font-size:11px; font-weight:700; margin-top:5px; color:${r.done ? '#e3b959' : '#93a89c'};">${r.done ? 'Built' : r.cost}</div>
            </div>
          </div>
          <button class="craft-btn" ${r.can ? '' : 'disabled'}>${r.done ? 'Done' : 'Craft'}</button>
        `;
        const btn = row.querySelector('button');
        if (r.can) {
          btn.addEventListener('click', () => {
            AudioSys.craft();
            r.action();
            checkChapterProgress();
            updateHUD();
            openCraftModal();
          });
        }
        list.appendChild(row);
      });
      document.getElementById('craftModal').classList.remove('hidden');
    }

    function eatFood() {
      if (gameMode !== 'playing' || player.food <= 0) return;
      if (player.hunger >= 100 && player.hp >= player.maxHp) return;
      player.food--;
      player.hunger = Math.min(100, player.hunger + 34);
      player.hp = Math.min(player.maxHp, player.hp + 20);
      AudioSys.eat();
      addFloatMsg(player.x, 2.3, player.z, '+34 Hunger  +20 HP', '#6ee7b7');
      spawnBurst(player.x, 1.3, player.z, 0x34d399, 8, 2.8);
      updateHUD();
    }

    // ---------- Jump, Stances (Sit / Lie / Crawl / Sleep) & Bunny Hop ----------
    const GROUND_GRAVITY = 26;
    const JUMP_VELOCITY = 8.6;
    const HOP_VELOCITY = 9.2;

    function stanceInputAllowed() {
      return gameMode === 'playing'
        && document.getElementById('craftModal').classList.contains('hidden')
        && document.getElementById('endModal').classList.contains('hidden')
        && document.getElementById('mapModal').classList.contains('hidden')
        && document.getElementById('bagModal').classList.contains('hidden')
        && document.getElementById('marketModal').classList.contains('hidden')
        && isModalHidden('cookModal')
        && isModalHidden('perkModal')
        && isModalHidden('settingsModal');
    }

    function standUp(silent) {
      if (player.stance === 'stand') return;
      player.stance = 'stand';
      player.crawling = false;
      player.sleeping = false;
      player.sleepTimer = 0;
      if (!silent) AudioSys.sit();
    }

    function toggleSit() {
      if (!stanceInputAllowed() || !player.grounded) return;
      if (player.mounted) dismountPlayer('', true);
      endBunnyHop();
      if (player.stance === 'sit') {
        standUp(true);
        AudioSys.sit();
        addFloatMsg(player.x, 2.1, player.z, 'Standing up', '#e2e8f0');
      } else {
        player.stance = 'sit';
        player.sleeping = false;
        player.speed = 0;
        AudioSys.sit();
        const msg = player.hp < player.maxHp ? '🧘 Sitting — resting restores HP' : '🧘 Sitting — WASD or L-Ctrl to stand';
        addFloatMsg(player.x, 2.2, player.z, msg, '#a7f3d0');
      }
      updateHUD();
    }

    function toggleLie() {
      if (!stanceInputAllowed() || !player.grounded) return;
      if (player.mounted) dismountPlayer('', true);
      endBunnyHop();
      if (player.stance === 'lie') {
        const wasSleeping = player.sleeping;
        standUp(true);
        addFloatMsg(player.x, 2.1, player.z, wasSleeping ? '🌅 Waking up!' : 'Standing up', '#e2e8f0');
      } else {
        player.stance = 'lie';
        player.crawling = false;
        player.sleepTimer = 0;
        player.sleeping = false;
        player.zzzTimer = 0;
        player.speed = 0;
        AudioSys.lie();
        addFloatMsg(player.x, 1.8, player.z, '🛌 Lying down — WASD to crawl • rest to sleep', '#bae6fd');
      }
      updateHUD();
    }

    function startBunnyHop() {
      pendingSitTimer = 0;
      if (!stanceInputAllowed()) return;
      player.bunnyHop = true;
      if (player.stance !== 'stand') standUp(true);
    }

    function endBunnyHop() {
      player.bunnyHop = false;
      player.bunnyChain = 0;
    }

    // Starts a jump / bunny hop from the ground. Returns true when airborne.
    function tryJump(bunny) {
      pendingSitTimer = 0;
      if (!stanceInputAllowed() || !player.grounded) return false;
      if (player.stance !== 'stand') standUp(true);
      const now = performance.now();
      const hop = bunny || player.bunnyHop;
      player.vy = hop ? HOP_VELOCITY : JUMP_VELOCITY;
      player.grounded = false;
      player.y = 0.01;
      player.crawling = false;
      lastJumpStart = now;
      spawnBurst(player.x, 0.08, player.z, 0xe2e8f0, 5, 1.8);
      if (hop) {
        player.bunnyHop = true;
        AudioSys.hop();
        spawnBurst(player.x, 0.2, player.z, 0xfde047, player.bunnyChain > 0 ? 10 : 6, 2.8);
        if (player.bunnyChain > 0) {
          addFloatMsg(player.x, 2.5, player.z, `🐇 BUNNY HOP x${player.bunnyChain}!`, '#fde047');
        } else {
          addFloatMsg(player.x, 2.5, player.z, '🐇 BUNNY HOP! Hold Space • release Ctrl to steer', '#fde047');
        }
      } else {
        AudioSys.jump();
      }
      return true;
    }

    // Space pressed (keyboard hold or touch): jump, or bunny hop if Ctrl is with it.
    function pressJump() {
      if (!stanceInputAllowed()) return;
      AudioSys.init();
      const t = performance.now();
      lastSpaceDown = t;
      const ctrlRecent = !!keys['control'] || (t - lastCtrlDown <= CTRL_JUMP_WINDOW_MS);
      if (player.grounded) {
        tryJump(player.bunnyHop || ctrlRecent);
      } else if (ctrlRecent) {
        // Pressed together mid-air: arm the bunny hop for the landing
        startBunnyHop();
      }
    }

    // Left Ctrl pressed (keyboard or touch). A lone Ctrl tap toggles sitting after a
    // short delay; if Space is (or was just) pressed too, it becomes a Bunny Hop.
    function pressCtrl() {
      if (!stanceInputAllowed()) return;
      const t = performance.now();
      lastCtrlDown = t;
      const spaceRecent = !!keys[' '] || (t - lastSpaceDown <= CTRL_JUMP_WINDOW_MS);
      if (spaceRecent) {
        startBunnyHop();
        if (player.grounded) tryJump(true);
        pendingSitTimer = 0;
      } else {
        pendingSitTimer = SIT_TAP_DELAY; // decide in a moment (Space may still join in)
      }
    }

    // ---------- Modular Sandbox Build Mode ----------
    function renderBuildPalette() {
      const el = document.getElementById('buildPalette');
      if (!el || !player) return;
      el.innerHTML = BUILDABLES.map(def => {
        const afford = canAffordBuildable(player, def);
        const lvlOk = player.level >= def.reqLevel;
        const active = selectedBuildId === def.id && !buildRemoveMode;
        const cls = `build-chip${active ? ' active' : ''}${(!afford || !lvlOk) ? ' locked' : ''}`;
        const costTxt = !lvlOk ? `Lv ${def.reqLevel}` : formatBuildableCost(def);
        return `<button type="button" class="${cls}" data-build-id="${def.id}" title="${def.name} (${costTxt})">
          <span class="build-chip-name">${def.shortName}</span>
          <span class="build-chip-cost">${costTxt}</span>
        </button>`;
      }).join('');
      el.querySelectorAll('[data-build-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          AudioSys.click();
          selectedBuildId = btn.dataset.buildId;
          buildRemoveMode = false;
          const rmBtn = document.getElementById('buildRemoveBtn');
          if (rmBtn) rmBtn.classList.remove('active');
          renderBuildPalette();
        });
      });
    }

    function setBuildMode(_next) {
      buildMode = false;
      buildRemoveMode = false;
      if (buildRenderer) buildRenderer.clearGhost();
    }

    function getBuildTargetCell() {
      const tx = player.x + Math.sin(player.rotY) * 2.8;
      const tz = player.z + Math.cos(player.rotY) * 2.8;
      return snapToBuildGrid(tx, tz);
    }

    function canPlaceBuildAt(gx, gz, def) {
      if (!player || !def) return false;
      if (player.level < def.reqLevel) return false;
      if (!canAffordBuildable(player, def)) return false;
      const w = gridToWorld(gx, gz);
      if (isRiver(w.x, w.z)) return false;
      if (Math.hypot(w.x - CAMPFIRE_POS.x, w.z - CAMPFIRE_POS.z) < 2.1) return false;
      if (buildRenderer && buildRenderer.getPieceAt(gx, gz, 0)) return false;
      return true;
    }

    function performBuildAction() {
      if (!buildMode || !buildRenderer || !player) return;
      const cell = getBuildTargetCell();
      if (buildRemoveMode) {
        const removed = buildRenderer.removePiece(buildDeltas, cell.gx, cell.gz, 0);
        if (!removed) {
          addFloatMsg(cell.wx, 1.4, cell.wz, 'Nothing to remove here', '#a7b8ad');
          return;
        }
        const def = findBuildable(removed.id);
        if (def && def.refundOnRemove) {
          Object.entries(def.refundOnRemove).forEach(([k, v]) => { player[k] = (player[k] || 0) + Number(v || 0); });
        }
        AudioSys.chop();
        spawnBurst(cell.wx, 0.9, cell.wz, 0xe3b959, 8, 3.2);
        addFloatMsg(cell.wx, 1.6, cell.wz, `Removed ${def ? def.name : 'piece'}`, '#a7b8ad');
        sendNetwork('build_remove', { gx: cell.gx, gz: cell.gz, layer: 0 });
        saveGame(false);
        updateHUD();
        renderBuildPalette();
        return;
      }
      const def = findBuildable(selectedBuildId);
      if (!def) return;
      if (player.level < def.reqLevel) {
        addFloatMsg(cell.wx, 1.6, cell.wz, `Requires Lv ${def.reqLevel}`, '#e0544e');
        return;
      }
      if (!canAffordBuildable(player, def)) {
        addFloatMsg(cell.wx, 1.6, cell.wz, `Need ${formatBuildableCost(def)}`, '#e0544e');
        return;
      }
      if (!canPlaceBuildAt(cell.gx, cell.gz, def)) {
        addFloatMsg(cell.wx, 1.6, cell.wz, 'Blocked here', '#e0544e');
        return;
      }
      Object.entries(def.cost).forEach(([k, v]) => { player[k] -= Number(v || 0); });
      const piece = { id: def.id, gx: cell.gx, gz: cell.gz, rot: buildRot };
      buildRenderer.addPiece(buildDeltas, piece);
      AudioSys.craft();
      spawnBurst(cell.wx, 0.8, cell.wz, 0xe3b959, 10, 3.5);
      addFloatMsg(cell.wx, 1.8, cell.wz, `Built ${def.name}`, '#e3b959');
      sendNetwork('build_place', { id: piece.id, gx: piece.gx, gz: piece.gz, rot: piece.rot, layer: 0 });
      saveGame(false);
      updateHUD();
      renderBuildPalette();
    }

    // ---------- Action (F / Click) ----------
    function performAction() {
      if (gameMode !== 'playing' || player.swingCooldown > 0) return;
      if (buildMode) { performBuildAction(); return; }
      if (!document.getElementById('storyModal').classList.contains('hidden')) { hideStory(); return; }
      if (!document.getElementById('craftModal').classList.contains('hidden')) return;
      if (!document.getElementById('mapModal').classList.contains('hidden')) return;
      if (!document.getElementById('bagModal').classList.contains('hidden')) return;
      if (!document.getElementById('marketModal').classList.contains('hidden')) return;
      if (!document.getElementById('cookModal').classList.contains('hidden')) return;
      if (!document.getElementById('perkModal').classList.contains('hidden')) return;
      if (!isModalHidden('settingsModal')) return;
      if (!isModalHidden('adminModal')) return;
      // Interact with player-built doors & worktables before combat/gathering
      if (buildRenderer) {
        const nearDoor = buildRenderer.findNearestPiece(player.x, player.z, 2.7, 'door');
        if (nearDoor) {
          const isOpen = buildRenderer.toggleDoor(buildDeltas, nearDoor.gx, nearDoor.gz, nearDoor.layer || 0);
          const w = gridToWorld(nearDoor.gx, nearDoor.gz);
          AudioSys.click();
          addFloatMsg(w.x, 1.8, w.z, isOpen ? 'Door opened' : 'Door closed', '#e3b959');
          sendNetwork('build_toggle', { gx: nearDoor.gx, gz: nearDoor.gz, layer: nearDoor.layer || 0, open: !!isOpen });
          saveGame(false);
          return;
        }
        const nearTable = buildRenderer.findNearestPiece(player.x, player.z, 2.6, 'worktable');
        if (nearTable) {
          openCraftModal();
          return;
        }
      }
      if (Math.hypot(player.x - CAMPFIRE_POS.x, player.z - CAMPFIRE_POS.z) < 3.5 && isSafeZone(player.x, player.z)) {
        toggleCook(); return;
      }
      if (player.cabinStage >= 3 && player.hasCabinBed && Math.hypot(player.x - (CABIN_POS.x + 1.35), player.z - (CABIN_POS.z - 1.05)) < 2.6) {
        if (isNightNow()) {
          timeOfDay = 0.05;
          dayNumber++;
          player.hp = Math.min(player.maxHp, player.hp + 40);
          player.hunger = Math.max(0, player.hunger - 8);
          AudioSys.levelUp();
          addFloatMsg(player.x, 2.6, player.z, 'Slept until dawn! +40 HP', '#e3b959');
        } else if ((player.bedCooldown || 0) <= 0) {
          player.bedCooldown = 12;
          player.hp = Math.min(player.maxHp, player.hp + 20);
          AudioSys.click();
          addFloatMsg(player.x, 2.6, player.z, 'Rested in bed! +20 HP', '#e3b959');
        } else {
          addFloatMsg(player.x, 2.6, player.z, 'Feeling rested already', '#a7b8ad');
        }
        updateHUD();
        return;
      }
      if (player.cabinStage >= 3 && Math.hypot(player.x - CABIN_POS.x, player.z - (CABIN_POS.z + 2.08)) < 2.9) {
        cabinDoorOpen = !cabinDoorOpen;
        AudioSys.click();
        addFloatMsg(CABIN_POS.x, 2.5, CABIN_POS.z + 2.08, cabinDoorOpen ? 'Door opened — walk inside!' : 'Door closed', '#e3b959');
        return;
      }
      if (player.mounted) dismountPlayer('', true);
      if (player.stance !== 'stand') standUp(true); // auto-stand up to act

      player.swingTimer = 0.28;
      player.swingCooldown = 0.34;
      AudioSys.swing();

      // 1. Starter Sharp Stone pickup
      if (sharpStoneObj && !sharpStoneObj.collected && Math.hypot(player.x - sharpStoneObj.x, player.z - sharpStoneObj.z) < 3.1) {
        sharpStoneObj.collected = true;
        worldGroup.remove(sharpStoneObj.mesh);
        player.knifeTier = Math.max(player.knifeTier, 1);
        player.stone += 2;
        AudioSys.pickup();
        spawnBurst(sharpStoneObj.x, 0.7, sharpStoneObj.z, 0xfbbf24, 14, 4.5);
        addFloatMsg(sharpStoneObj.x, 1.8, sharpStoneObj.z, '+ Sharp Stone! (+2 Stone)', '#fde047');
        updateHeroToolVisual();
        gainExp(22);
        updateHUD();
        return;
      }

      // 2. Attack Alpha Boar
      if (boarBoss && boarBoss.alive && Math.hypot(player.x - boarBoss.x, player.z - boarBoss.z) < 4.0) {
        const dmg = weaponDamage();
        boarBoss.flash = 0.16;
        screenShake = Math.max(screenShake, 0.24);
        hitStopTimer = 0.032;
        AudioSys.hurt();
        spawnBurst(boarBoss.x, 1.2, boarBoss.z, 0xfb7185, 12, 5.2);
        addFloatMsg(boarBoss.x, 2.5, boarBoss.z, `-${dmg}`, '#fda4af');
        if (network.connected) {
          sendNetwork('boss_damage', { dmg });
        } else {
          boarBoss.hp = Math.max(0, boarBoss.hp - dmg);
          if (boarBoss.hp <= 0) {
            boarBoss.alive = false;
            boarBoss.respawnTimer = 25; // endless: it always comes back stronger
            worldGroup.remove(boarBoss.mesh);
            disposeObject3D(boarBoss.mesh);
            screenShake = Math.max(screenShake, 0.36);
            document.getElementById('bossBarContainer').classList.add('hidden');
            AudioSys.levelUp();
            spawnBurst(boarBoss.x, 1.2, boarBoss.z, 0xfbbf24, 28, 7.5);
            const bossXp = Math.round(150 * Math.pow(1.35, player.bossTier || 0));
            player.fangs += 3; player.silk += 1;
            gainExp(bossXp);
            addFloatMsg(boarBoss.x, 3.4, boarBoss.z, `Alpha Boar defeated! +${bossXp} XP · +3 Fangs +1 Silk`, '#e3b959');
            player.bossTier = (player.bossTier || 0) + 1;
          }
        }
        updateHUD();
        return;
      }

      // 2b. Attack night monsters (spiders / wild boars roaming the danger zone)
      {
        let bestM = null, bestD = 2.8;
        for (const m of monsters) {
          const d = Math.hypot(player.x - m.x, player.z - m.z);
          if (d < bestD) { bestD = d; bestM = m; }
        }
        if (bestM) {
          if (bestM.isPack && bestM.packId) alertPack(bestM.packId);
          const mdmg = weaponDamage();
          bestM.hp -= mdmg;
          screenShake = Math.max(screenShake, 0.12);
          hitStopTimer = 0.026;
          spawnBurst(bestM.x, 0.6, bestM.z, 0xe0544e, 10, 3.5);
          addFloatMsg(bestM.x, 1.6, bestM.z, `-${mdmg}`, '#f3f1ea');
          AudioSys.hurt();
          if (bestM.hp <= 0) {
            const xpMult = bestM.biomeXpMult || 1;
            const mxp = Math.round((bestM.type === 'spider' ? 18 + player.level : 40 + player.level * 2) * xpMult);
            const mname = bestM.type === 'spider' ? 'Giant Spider' : 'Wild Boar';
            spawnBurst(bestM.x, 0.6, bestM.z, bestM.type === 'spider' ? 0x8b7bb8 : 0xfbbf24, 16, 4.5);
            worldGroup.remove(bestM.mesh);
            disposeObject3D(bestM.mesh);
            monsters.splice(monsters.indexOf(bestM), 1);
            if (bestM.isPack && bestM.packId && !monsters.some(m => m.isPack && m.packId === bestM.packId)) {
              spawnedPackChunks.delete(bestM.packId);
              packCooldowns.set(bestM.packId, elapsedTime + PACK_RESPAWN_SECS);
              addFloatMsg(bestM.x, 3.0, bestM.z, 'Pack cleared!', '#e3b959');
            }
            recordDailyGoal('kills');
            if (Math.random() < (bestM.biomeDropChance || 0.7)) {
              if (bestM.type === 'spider') { player.silk++; addFloatMsg(bestM.x, 2.8, bestM.z, '+1 Spider Silk', '#e3b959'); }
              else { player.fangs++; addFloatMsg(bestM.x, 2.8, bestM.z, '+1 Boar Fang', '#e3b959'); }
            }
            gainExp(mxp);
            addFloatMsg(bestM.x, 2.2, bestM.z, `${mname} down! +${mxp} XP`, '#e3b959');
            if (bestM.type === 'boar' && Math.random() < 0.6) {
              player.food++;
              addFloatMsg(player.x, 2.0, player.z, '+1 Boar Meat', '#f3f1ea');
            }
            updateHUD();
          }
          return;
        }
      }

      // 3. Catch Fish near river
      for (const f of fishes) {
        if (f.alive && Math.hypot(player.x - f.x, player.z - f.z) < 4.8) {
          f.alive = false;
          f.respawnTimer = 14;
          f.mesh.visible = false;
          player.food++;
          player.fishCaught++;
          recordDailyGoal('fish');
          AudioSys.splash();
          spawnBurst(f.x, 0.4, f.z, 0x38bdf8, 14, 4);
          addFloatMsg(f.x, 1.6, f.z, '+1 Fresh Fish', '#7dd3fc');
          gainExp(18);
          triggerFarmDrop('fish', f.x, f.z);
          updateHUD();
          return;
        }
      }

      // 4. Harvest Berry Bush
      for (const b of bushes) {
        if (b.hasBerries && Math.hypot(player.x - b.x, player.z - b.z) < 2.8) {
          b.hasBerries = false;
          b.respawnTimer = 22;
          if (b.chunkKey !== null && b.localId >= 0) setDeltaEntry(worldDeltas, b.chunkKey, 'b', b.localId, b.respawnTimer);
          b.berries.forEach(bm => bm.visible = false);
          player.food++;
          AudioSys.pickup();
          spawnBurst(b.x, 0.8, b.z, 0xf43f5e, 10, 3.5);
          addFloatMsg(b.x, 1.8, b.z, '+1 Wild Berries', '#fda4af');
          gainExp(12);
          triggerFarmDrop('bush', b.x, b.z);
          updateHUD();
          return;
        }
      }

      // 5. Mine Rock
      for (const r of rocks) {
        if (r.alive && Math.hypot(player.x - r.x, player.z - r.z) < 3.1) {
          r.hp -= player.knifeTier >= 2 ? 2 : 1;
          r.shake = 0.2;
          AudioSys.chop();
          spawnBurst(r.x, 0.8, r.z, 0x94a3b8, 9, 4);
          if (r.hp <= 0) {
            r.alive = false; r.respawnTimer = 28; r.mesh.visible = false;
            hitStopTimer = 0.025;
            screenShake = Math.max(screenShake, 0.14);
            if (r.chunkKey !== null && r.localId >= 0) setDeltaEntry(worldDeltas, r.chunkKey, 'r', r.localId, r.respawnTimer);
            const rBiome = getBiomeForCoords(r.x, r.z);
            const ewRock = equippedWeaponDef();
            const gained = 2 + rBiome.stoneBonus + (ewRock && ewRock.stoneBonus ? ewRock.stoneBonus : 0);
            player.stone += gained;
            addFloatMsg(r.x, 1.7, r.z, `+${gained} Stone`, '#e2e8f0');
            gainExp(Math.round(18 * rBiome.xpMult));
            triggerFarmDrop('rock', r.x, r.z);
          } else {
            addFloatMsg(r.x, 1.5, r.z, 'Clink!', '#cbd5e1');
          }
          updateHUD();
          return;
        }
      }

      // 6. Chop Pine Tree
      for (const t of trees) {
        if (t.alive && Math.hypot(player.x - t.x, player.z - t.z) < 3.2) {
          const dmg = (player.activeTool === 2 && player.hasAxe) ? 2 : 1;
          t.hp -= dmg;
          t.shake = 0.24;
          AudioSys.chop();
          spawnBurst(t.x, 1.6, t.z, 0xb45309, 10, 4.2);
          if (t.hp <= 0) {
            t.alive = false; t.respawnTimer = 30; t.mesh.visible = false;
            hitStopTimer = 0.028;
            screenShake = Math.max(screenShake, 0.15);
            if (t.chunkKey !== null && t.localId >= 0) setDeltaEntry(worldDeltas, t.chunkKey, 't', t.localId, t.respawnTimer);
            const tBiome = getBiomeForCoords(t.x, t.z);
            const ewTree = equippedWeaponDef();
            const gained = (player.hasAxe ? 4 : 2) + tBiome.woodBonus + (t.elder ? 2 : 0) + (ewTree && ewTree.woodBonus ? ewTree.woodBonus : 0);
            player.wood += gained;
            player.woodChopped += gained;
            recordDailyGoal('wood', gained);
            addFloatMsg(t.x, 2.2, t.z, `+${gained} Wood`, '#fde047');
            gainExp(Math.round(22 * tBiome.xpMult));
            triggerFarmDrop('tree', t.x, t.z);
          } else {
            addFloatMsg(t.x, 2.0, t.z, 'Chop!', '#fcd34d');
          }
          updateHUD();
          return;
        }
      }
    }

    let respawnInterval = null;
    let isRespawning = false;

    function clearRespawnTimer() {
      if (respawnInterval !== null) {
        clearInterval(respawnInterval);
        respawnInterval = null;
      }
      isRespawning = false;
    }

    function respawnPlayer() {
      clearRespawnTimer();
      // Respawn at Cabin Bed if unlocked, otherwise Campfire safe zone
      const atBed = player.cabinStage >= 3 && !!player.hasCabinBed;
      player.x = atBed ? CABIN_POS.x + 1.0 : 0;
      player.z = atBed ? CABIN_POS.z + 0.5 : 3.4;
      player.y = 0; player.vy = 0; player.grounded = true;
      player.stance = 'stand'; player.crawling = false; player.sleeping = false; player.swimming = false;
      player.hp = player.maxHp;
      player.hunger = Math.max(player.hunger || 0, 45);
      // Clear active aggro on nearby pack monsters so you aren't spawn-camped
      for (const m of monsters) { if (m.isPack) m.aggro = false; }
      document.getElementById('endModal').classList.add('hidden');
      gameMode = 'playing';
      AudioSys.click();
      saveGame(true);
      addFloatMsg(player.x, 2.6, player.z, atBed ? 'Respawned at Cabin Bed' : 'Respawned at Camp — progress kept!', '#e3b959');
      updateHUD();
    }

    function showEndModal(victory) {
      endBunnyHop();
      pendingSitTimer = 0;
      pendingSalvageKey = ''; pendingSalvageTimer = 0;
      if (player.mounted) dismountPlayer('', true);
      player.y = 0; player.vy = 0; player.grounded = true;
      player.stance = 'stand'; player.crawling = false; player.sleeping = false; player.swimming = false;
      clearRespawnTimer();
      // Never wipe the player's save on defeat — respawn cleanly in 5s keeping ALL progress!
      saveGame(true);
      if (!victory) {
        gameMode = 'ended';
        isRespawning = true;
        let secs = 5;
        const iconEl = document.getElementById('endIcon');
        const titleEl = document.getElementById('endTitle');
        const descEl = document.getElementById('endDesc');
        const contBtn = document.getElementById('endContinueBtn');
        const restartBtn = document.getElementById('endRestartBtn');
        if (iconEl) iconEl.textContent = '💀';
        if (titleEl) titleEl.textContent = 'DEFEATED';
        if (descEl) descEl.textContent = `Respawning safely in ${secs}s… All progress is kept!`;
        if (contBtn) contBtn.style.display = 'none';
        if (restartBtn) restartBtn.textContent = 'RESPAWN NOW';
        document.getElementById('endModal').classList.remove('hidden');
        respawnInterval = setInterval(() => {
          secs--;
          if (secs <= 0) {
            respawnPlayer();
            return;
          }
          if (descEl) descEl.textContent = `Respawning safely in ${secs}s… All progress is kept!`;
        }, 1000);
        return;
      }
      gameMode = endlessMode ? 'playing' : 'ended';
      document.getElementById('endIcon').textContent = '🏆';
      document.getElementById('endTitle').textContent = 'VICTORY!';
      document.getElementById('endDesc').textContent = 'You conquered the Alpha Forest Boar and claimed the Whispering Woods as your home!';
      document.getElementById('endContinueBtn').style.display = 'inline-block';
      document.getElementById('endRestartBtn').textContent = 'PLAY AGAIN';
      document.getElementById('endModal').classList.remove('hidden');
    }

    // ---------- HUD Updates ----------
    function updateHUD() {
      document.getElementById('hudLevelBadge').textContent = player.level;
      document.getElementById('hudPlayerName').textContent = player.name;
      const pDef = findPersonalityDef(player.personality);
      document.getElementById('hudClassLabel').textContent = (selectedHero === 'scout' ? 'Forest Witch' : 'Wild Ranger') + ' · ' + pDef.label + ' · Lvl ' + player.level;
      const portraitEl = document.getElementById('hudPortrait');
      const portraitEmoji = selectedHero === 'scout' ? '🧣' : '🤠';
      if (portraitEl && portraitEl.textContent !== portraitEmoji) portraitEl.textContent = portraitEmoji;

      const SVG_HOTBAR = {
        fist: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12V7a2 2 0 0 1 4 0v4M10 11V6a2 2 0 0 1 4 0v5M14 11V7a2 2 0 0 1 4 0v6c0 4.4-2.6 8-6.5 8H10a4 4 0 0 1-4-4v-5z"/><path d="M6 13h6a2 2 0 0 1 0 4H9"/></svg>',
        stone: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 3 19 9 16 20 8 20 5 9 12 3"/><path d="M12 3l-1 10 8-4M11 13L5 9"/></svg>',
        knife: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 4c-3 0-7 2.5-10 6.5l3.5 3.5C17.5 11 20 7 20 4z"/><path d="M10 10.5l-5.5 5.5a2 2 0 0 0 2.8 2.8L13 13.5"/></svg>',
        blade: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>',
        dual: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4"/><path d="M9.5 17.5L21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4"/></svg>',
        axe: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 5l5 5c-2.5 2-5.5 2.5-8 1l-3-3c1.5-2.5 3.5-4.5 6-3z"/><path d="M11 11L4 18"/><path d="M14.5 8.5L16.5 6.5"/></svg>',
      };
      const knifeKey = ['fist', 'stone', 'knife', 'blade'][player.knifeTier] || 'fist';
      const knifeIconEl = document.getElementById('slotKnifeIcon');
      if (knifeIconEl && knifeIconEl.dataset.svgKey !== knifeKey) {
        knifeIconEl.dataset.svgKey = knifeKey;
        knifeIconEl.innerHTML = SVG_HOTBAR[knifeKey];
      }
      document.getElementById('slotKnifeLabel').textContent = ['Fist', 'Stone', 'Knife', 'Blade'][player.knifeTier];

      const knifeSlot = document.getElementById('slotKnife');
      const axeSlot = document.getElementById('slotAxe');
      const axeIconEl = document.getElementById('slotAxeIcon');
      const axeLabelEl = document.getElementById('slotAxeLabel');
      const eqWeapon = equippedWeaponDef();
      const hasSword = !!eqWeapon || (player.swordTier || 0) > 0;
      const showSword = hasSword && !(player.activeTool === 2 && player.hasAxe);
      // Hide redundant Knife slot once player owns/equips a sword
      if (knifeSlot) {
        knifeSlot.classList.toggle('hidden', hasSword);
        knifeSlot.classList.toggle('active', !hasSword && player.activeTool === 1);
      }
      if (axeIconEl && axeLabelEl) {
        if (showSword) {
          const isDual = eqWeapon && eqWeapon.name.toLowerCase().includes('dual');
          const isAxeW = eqWeapon && eqWeapon.name.toLowerCase().includes('axe');
          const wKey = isDual ? 'dual' : isAxeW ? 'axe' : 'blade';
          if (axeIconEl.dataset.svgKey !== wKey) { axeIconEl.dataset.svgKey = wKey; axeIconEl.innerHTML = SVG_HOTBAR[wKey]; }
          const shortName = eqWeapon
            ? (isDual ? 'Dual' : eqWeapon.name.toLowerCase().includes('katana') ? 'Katana' : isAxeW ? 'Axe' : 'Sword')
            : 'Sword';
          axeLabelEl.textContent = shortName;
        } else {
          if (axeIconEl.dataset.svgKey !== 'axe') { axeIconEl.dataset.svgKey = 'axe'; axeIconEl.innerHTML = SVG_HOTBAR.axe; }
          axeLabelEl.textContent = 'Axe';
        }
      }
      axeSlot.classList.toggle('locked', !player.hasAxe && !hasSword);
      axeSlot.classList.toggle('active', (player.activeTool === 2 && player.hasAxe) || showSword);
      const axeKeyEl = axeSlot.querySelector('.sk');
      if (axeKeyEl) axeKeyEl.textContent = hasSword ? '1' : '2';

      // Safe-zone indicator: inside the line is safe; outside at night is danger
      const zoneEl = document.getElementById('hudZoneLabel');
      const campSafe = isSafeZone(player.x, player.z);
      const flareSafe = isInFlareField(player.x, player.z);
      const safeNow = campSafe || flareSafe;
      const nightNow = isNightNow();
      const campDist = Math.round(Math.hypot(player.x, player.z));
      if (campSafe) { zoneEl.textContent = 'SAFE ZONE'; zoneEl.style.color = '#e3b959'; }
      else if (flareSafe) { zoneEl.textContent = `FLARE SAFE · ${Math.ceil(flareField.timer)}s`; zoneEl.style.color = '#e3b959'; }
      else if (nightNow) { zoneEl.textContent = campDist > 22 ? `DANGER · CAMP ${campDist}m` : 'DANGER — RETURN TO CAMP'; zoneEl.style.color = '#e0544e'; }
      else { zoneEl.textContent = campDist > 22 ? `Wilderness · Camp ${campDist}m` : 'Wilderness'; zoneEl.style.color = '#93a89c'; }
      document.getElementById('dangerVignette').style.opacity = (!safeNow && nightNow) ? (0.6 + Math.sin(elapsedTime * 4) * 0.25).toFixed(2) : 0;

      document.getElementById('hudCabinBuff').classList.toggle('hidden', !player.inCabinBuff);
      document.getElementById('hudHpText').textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;
      document.getElementById('hudHpArc').style.strokeDasharray = `${(76.4 * Math.max(0, Math.min(1, player.hp / player.maxHp))).toFixed(1)} 100`;
      document.getElementById('hudHpBar').style.width = `${(player.hp / player.maxHp) * 100}%`;
      document.getElementById('hudHungerText').textContent = `${Math.ceil(player.hunger)} / ${player.maxHunger}`;
      document.getElementById('hudExpText').textContent = player.level >= LEVEL_CAP ? 'MAX' : `${Math.floor(player.exp)} / ${player.nextExp}`;
      document.getElementById('hudExpArc').style.strokeDasharray = `${(52.8 * (player.level >= LEVEL_CAP ? 1 : Math.max(0, Math.min(1, player.exp / player.nextExp)))).toFixed(1)} 100`;

      document.getElementById('hudFoodCount').textContent = player.food;
      document.getElementById('hudWoodCount').textContent = player.wood;
      document.getElementById('hudStoneCount').textContent = player.stone;
      const strip = document.getElementById('buffStrip');
      if (strip) {
        const pills = [];
        if (player.buffRegenTimer > 0) pills.push(`<span class="buff-pill">Regen ${Math.ceil(player.buffRegenTimer)}s</span>`);
        if (player.buffSpeedTimer > 0) pills.push(`<span class="buff-pill">Speed ${Math.ceil(player.buffSpeedTimer)}s</span>`);
        strip.innerHTML = pills.join('');
      }
      if (!document.getElementById('bagModal').classList.contains('hidden') && bagKey() !== lastBagKey) renderBag();
      // Update compact unlockable Skill Bar (hidden at Lv 1-3, shows only unlocked skills!)
      const skillBar = document.getElementById('skillBar');
      if (skillBar) {
        const unlocked = getUnlockedSkills(player.level);
        const showSkills = unlocked.length > 0 && gameMode === 'playing';
        skillBar.classList.toggle('hidden', !showSkills);
        document.body.classList.toggle('has-skills', showSkills);
        for (const def of SKILL_DEFS) {
          const btn = document.getElementById(`skillBtn_${def.id}`);
          if (!btn) continue;
          const isOpen = player.level >= def.reqLevel;
          btn.classList.toggle('hidden', !isOpen);
          if (!isOpen) continue;
          const cd = skillCooldowns[def.id] || 0;
          btn.classList.toggle('on-cd', cd > 0);
          const fill = btn.querySelector('.skill-cd-fill');
          const txt = btn.querySelector('.skill-cd-txt');
          if (fill) fill.style.height = cd > 0 ? `${Math.min(100, (cd / def.cooldownSec) * 100).toFixed(1)}%` : '0%';
          if (txt) txt.textContent = cd > 0 ? String(Math.ceil(cd)) : '';
        }
      }
      if (!document.getElementById('marketModal').classList.contains('hidden') && player.dailyClaimed.day !== dayNumber) renderMarket();
      renderDailyGoals();

      const canCraftAny = getRecipes().some(r => r.can);
      document.getElementById('openCraftBtn').classList.toggle('upgrade-glow', canCraftAny);

      // Quest tracker
      let qTitle = '', qDesc = '', cur = 0, max = 1;
      if (player.chapter === 1) { qTitle = 'Find the Sharp Stone'; qDesc = 'Follow the golden beam & press F.'; cur = player.knifeTier >= 1 ? 1 : 0; max = 1; }
      else if (player.chapter === 2) { qTitle = 'Craft the Real Knife'; qDesc = 'Reach Lv.2 + 2 Stone, press U to craft.'; cur = player.knifeTier >= 2 ? 1 : 0; max = 1; }
      else if (player.chapter === 3) { qTitle = 'Catch River Fish'; qDesc = 'Walk west to the river & press F.'; cur = Math.min(2, player.fishCaught); max = 2; }
      else if (player.chapter === 4) { qTitle = 'Chop Wood for Shelter'; qDesc = 'Craft Iron Axe (U) & chop trees.'; cur = Math.min(12, player.woodChopped); max = 12; }
      else if (player.chapter === 5) { qTitle = 'Build Your 3D Cabin'; qDesc = 'Open Craft (U) — build all 3 stages.'; cur = player.cabinStage; max = 3; }
      else if (player.chapter === 6) {
        qTitle = 'Slay the Alpha Boar'; qDesc = 'Defeat the beast northeast of camp!';
        cur = boarBoss ? Math.max(0, boarBoss.maxHp - boarBoss.hp) : 280; max = 280;
      }
      document.getElementById('questChapterBadge').textContent = `Chapter ${player.chapter}`;
      document.getElementById('questTitle').textContent = qTitle;
      document.getElementById('questDesc').textContent = qDesc;
      document.getElementById('questProgressText').textContent = `${Math.floor(cur)}/${max}`;
      document.getElementById('questProgressBar').style.width = `${Math.min(100, (cur / max) * 100)}%`;

      if (boarBoss && boarBoss.alive) {
        document.getElementById('bossHpText').textContent = `${Math.ceil(boarBoss.hp)} / ${boarBoss.maxHp}`;
        document.getElementById('bossHpBar').style.width = `${(boarBoss.hp / boarBoss.maxHp) * 100}%`;
      }
    }

    // ---------- Realistic Elemental / Combat Skill Casting ----------
    function spawnShockRing(x, z, colorHex, maxRadius, duration = 0.55, y = 0.08) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(_skillRingGeo, mat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(0.4);
      scene.add(mesh);
      skillVfx.push({ obj: mesh, life: duration, maxLife: duration, kind: 'ring', expandTo: maxRadius, disposeMat: true });
    }

    function addBoltSegment(group, a, b, scaleMult = 1) {
      _boltDir.subVectors(b, a);
      const len = _boltDir.length();
      if (len < 0.05) return;
      _boltMid.addVectors(a, b).multiplyScalar(0.5);
      _boltDir.normalize();
      const core = new THREE.Mesh(_boltSegGeo, _boltCoreMat);
      core.position.copy(_boltMid);
      core.scale.set(scaleMult, len, scaleMult);
      core.quaternion.setFromUnitVectors(_boltUp, _boltDir);
      const halo = new THREE.Mesh(_boltHaloGeo, _boltGlowMat);
      halo.position.copy(_boltMid);
      halo.scale.set(scaleMult, len, scaleMult);
      halo.quaternion.copy(core.quaternion);
      group.add(halo, core);
    }

    function spawnLightningBolt(x, z, height = 24) {
      const group = new THREE.Group();
      const segs = 8;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const jitter = i === 0 || i === segs ? 0 : (1 - Math.abs(t - 0.5) * 1.3) * 1.45;
        pts.push(new THREE.Vector3(
          x + (Math.random() - 0.5) * jitter * 2,
          height * (1 - t),
          z + (Math.random() - 0.5) * jitter * 2,
        ));
      }
      for (let i = 0; i < segs; i++) addBoltSegment(group, pts[i], pts[i + 1], 1);
      // Branching forks for authentic thunderbolt silhouette
      const forks = 2;
      for (let f = 0; f < forks; f++) {
        const startIdx = 1 + Math.floor(Math.random() * 4);
        let prev = pts[startIdx].clone();
        const dx = (Math.random() - 0.5) * 3.2;
        const dz = (Math.random() - 0.5) * 3.2;
        for (let k = 1; k <= 3; k++) {
          const next = new THREE.Vector3(
            prev.x + dx * 0.45 + (Math.random() - 0.5) * 0.65,
            Math.max(0.2, prev.y - height * 0.11),
            prev.z + dz * 0.45 + (Math.random() - 0.5) * 0.65,
          );
          addBoltSegment(group, prev, next, 0.52);
          prev = next;
        }
      }
      scene.add(group);
      skillVfx.push({ obj: group, life: 0.36, maxLife: 0.36, kind: 'bolt' });
      spawnShockRing(x, z, 0x93c5fd, 3.6, 0.44, 0.09);
      spawnBurst(x, 0.6, z, 0xbfdbfe, 12, 6.0);
    }

    function applySkillHitToMonster(m, dmg, knockback = 0, freezeSec = 0, colorHex = '#93c5fd') {
      if (m.isPack && m.packId) alertPack(m.packId);
      m.hp -= dmg;
      if (freezeSec > 0) m.freezeTimer = Math.max(m.freezeTimer || 0, freezeSec);
      if (knockback > 0) {
        const dx = m.x - player.x, dz = m.z - player.z;
        const d = Math.hypot(dx, dz) || 1;
        const pushed = resolveWorldCollision(m.x + (dx / d) * knockback, m.z + (dz / d) * knockback, m.type === 'spider' ? 0.55 : 0.8, false);
        if (!isSafeZone(pushed.x, pushed.z) && !isInFlareField(pushed.x, pushed.z)) {
          m.x = pushed.x; m.z = pushed.z;
        }
      }
      addFloatMsg(m.x, 1.8, m.z, `-${dmg}`, colorHex);
      if (m.hp <= 0) {
        const xpMult = m.biomeXpMult || 1;
        const mxp = Math.round((m.type === 'spider' ? 18 + player.level : 40 + player.level * 2) * xpMult);
        spawnBurst(m.x, 0.6, m.z, m.type === 'spider' ? 0x8b7bb8 : 0xfbbf24, 14, 4.5);
        worldGroup.remove(m.mesh);
        disposeObject3D(m.mesh);
        const idx = monsters.indexOf(m);
        if (idx >= 0) monsters.splice(idx, 1);
        recordDailyGoal('kills');
        if (Math.random() < (m.biomeDropChance || 0.7)) {
          if (m.type === 'spider') player.silk++;
          else player.fangs++;
        }
        gainExp(mxp);
        if (m.isPack && m.packId && !monsters.some(o => o.isPack && o.packId === m.packId)) {
          spawnedPackChunks.delete(m.packId);
          packCooldowns.set(m.packId, elapsedTime + PACK_RESPAWN_SECS);
          addFloatMsg(m.x, 3.0, m.z, 'Pack cleared!', '#e3b959');
        }
      }
    }

    function applySkillHitToBoss(dmg, colorHex = '#93c5fd') {
      if (!boarBoss || !boarBoss.alive) return;
      const clamped = Math.min(350, dmg);
      if (network.connected) {
        sendNetwork('boss_damage', { dmg: clamped });
        addFloatMsg(boarBoss.x, 2.8, boarBoss.z, `-${clamped}`, colorHex);
        return;
      }
      boarBoss.hp = Math.max(0, boarBoss.hp - dmg);
      addFloatMsg(boarBoss.x, 2.8, boarBoss.z, `-${dmg}`, colorHex);
      if (boarBoss.hp <= 0) {
        boarBoss.alive = false;
        boarBoss.respawnTimer = 25;
        screenShake = Math.max(screenShake, 0.36);
        document.getElementById('bossBarContainer').classList.add('hidden');
        AudioSys.levelUp();
        spawnBurst(boarBoss.x, 1.2, boarBoss.z, 0xfbbf24, 28, 7.5);
        const bossXp = Math.round(150 * Math.pow(1.35, player.bossTier || 0));
        player.fangs += 3; player.silk += 1;
        gainExp(bossXp);
        addFloatMsg(boarBoss.x, 3.4, boarBoss.z, `Alpha Boar defeated! +${bossXp} XP`, '#e3b959');
        player.bossTier = (player.bossTier || 0) + 1;
      }
    }

    function castSkill(skillId) {
      if (gameMode !== 'playing' || isGamePaused()) return;
      const def = findSkillDef(skillId);
      if (!def) return;
      if (player.level < def.reqLevel) {
        addFloatMsg(player.x, 2.4, player.z, `${def.name} unlocks at Lv ${def.reqLevel}`, '#a7b8ad');
        return;
      }
      if ((skillCooldowns[def.id] || 0) > 0) return;

      AudioSys.init();
      skillCooldowns[def.id] = def.cooldownSec;
      const dmg = computeSkillDamage(def, weaponDamage());

      if (def.id === 'thunder') {
        AudioSys.thunder();
        screenShake = Math.max(screenShake, 0.32);
        hitStopTimer = 0.03;
        skillFlashLight.color.setHex(0xbfdbfe);
        skillFlashLight.position.set(player.x, 14, player.z);
        skillFlashTimer = 0.55;
        spawnShockRing(player.x, player.z, 0x93c5fd, def.radius, 0.6, 0.1);
        const targets = monsters.filter(m => Math.hypot(m.x - player.x, m.z - player.z) <= def.radius);
        const bossInRange = boarBoss && boarBoss.alive && Math.hypot(boarBoss.x - player.x, boarBoss.z - player.z) <= def.radius;
        let bolts = 0;
        for (const m of [...targets]) {
          if (bolts < 6) { spawnLightningBolt(m.x, m.z); bolts++; }
          applySkillHitToMonster(m, dmg, 0.6, 0, '#93c5fd');
        }
        if (bossInRange) {
          spawnLightningBolt(boarBoss.x, boarBoss.z, 28); bolts++;
          applySkillHitToBoss(dmg, '#93c5fd');
        }
        while (bolts < 4) {
          const ang = (bolts / 4) * Math.PI * 2 + Math.random() * 0.8;
          const dist = 3.2 + Math.random() * 5.2;
          spawnLightningBolt(player.x + Math.cos(ang) * dist, player.z + Math.sin(ang) * dist);
          bolts++;
        }
        addFloatMsg(player.x, 2.8, player.z, 'THUNDER STORM!', '#93c5fd');
      } else if (def.id === 'frost') {
        AudioSys.frost();
        screenShake = Math.max(screenShake, 0.18);
        skillFlashLight.color.setHex(0x67e8f9);
        skillFlashLight.position.set(player.x, 5, player.z);
        skillFlashTimer = 0.35;
        spawnShockRing(player.x, player.z, 0x67e8f9, def.radius, 0.65, 0.12);
        const spikes = 10;
        for (let i = 0; i < spikes; i++) {
          const a = (i / spikes) * Math.PI * 2;
          const r = 3.4 + (i % 2) * 2.2;
          const spike = new THREE.Mesh(_skillSpikeGeo, _frostSpikeMat);
          spike.position.set(player.x + Math.cos(a) * r, 0.72, player.z + Math.sin(a) * r);
          spike.rotation.z = (Math.random() - 0.5) * 0.25;
          spike.rotation.x = (Math.random() - 0.5) * 0.25;
          scene.add(spike);
          skillVfx.push({ obj: spike, life: 1.15, maxLife: 1.15, kind: 'spike', baseY: 0.72 });
        }
        spawnBurst(player.x, 0.8, player.z, 0xbaf2ff, 18, 5.5);
        for (const m of [...monsters]) {
          if (Math.hypot(m.x - player.x, m.z - player.z) <= def.radius) {
            applySkillHitToMonster(m, dmg, 0.4, 4.0, '#67e8f9');
          }
        }
        if (boarBoss && boarBoss.alive && Math.hypot(boarBoss.x - player.x, boarBoss.z - player.z) <= def.radius) {
          applySkillHitToBoss(dmg, '#67e8f9');
        }
        addFloatMsg(player.x, 2.7, player.z, 'FROST NOVA!', '#67e8f9');
      } else if (def.id === 'ember') {
        AudioSys.emberWave();
        screenShake = Math.max(screenShake, 0.28);
        skillFlashLight.color.setHex(0xfb923c);
        skillFlashLight.position.set(player.x, 4, player.z);
        skillFlashTimer = 0.42;
        spawnShockRing(player.x, player.z, 0xfb923c, def.radius, 0.55, 0.14);
        spawnShockRing(player.x, player.z, 0xfde047, def.radius * 0.72, 0.45, 0.22);
        spawnBurst(player.x, 0.7, player.z, 0xfb923c, 24, 7.5);
        for (const m of [...monsters]) {
          if (Math.hypot(m.x - player.x, m.z - player.z) <= def.radius) {
            applySkillHitToMonster(m, dmg, 4.5, 0, '#fb923c');
          }
        }
        if (boarBoss && boarBoss.alive && Math.hypot(boarBoss.x - player.x, boarBoss.z - player.z) <= def.radius) {
          applySkillHitToBoss(dmg, '#fb923c');
        }
        addFloatMsg(player.x, 2.8, player.z, 'EMBER WAVE!', '#fb923c');
      } else if (def.id === 'dash') {
        AudioSys.windDash();
        const dirX = Math.sin(player.rotY);
        const dirZ = Math.cos(player.rotY);
        spawnShockRing(player.x, player.z, 0xe3b959, 2.8, 0.35, 0.12);
        for (let step = 1; step <= 8; step++) {
          const nextPos = resolveWorldCollision(player.x + dirX * 1.0, player.z + dirZ * 1.0, 0.45, true, true);
          player.x = nextPos.x;
          player.z = nextPos.z;
          if (step % 2 === 0) spawnBurst(player.x, 0.4, player.z, 0xf3f1ea, 4, 2.8);
        }
        spawnShockRing(player.x, player.z, 0xf3f1ea, 2.4, 0.3, 0.1);
        addFloatMsg(player.x, 2.4, player.z, 'WIND DASH!', '#e3b959');
      }
      updateHUD();
    }

    function updateSkills(dt) {
      for (const def of SKILL_DEFS) {
        if (skillCooldowns[def.id] > 0) skillCooldowns[def.id] = Math.max(0, skillCooldowns[def.id] - dt);
      }
      if (skillFlashTimer > 0) {
        skillFlashTimer = Math.max(0, skillFlashTimer - dt);
        const flicker = Math.sin(skillFlashTimer * 48) > -0.2 ? 1 : 0.35;
        skillFlashLight.intensity = (skillFlashTimer / 0.55) * 9.5 * flicker;
      } else if (skillFlashLight.intensity > 0) {
        skillFlashLight.intensity = 0;
      }
      for (let i = skillVfx.length - 1; i >= 0; i--) {
        const fx = skillVfx[i];
        fx.life -= dt;
        const t = Math.max(0, Math.min(1, 1 - fx.life / fx.maxLife));
        if (fx.kind === 'ring') {
          fx.obj.scale.setScalar(0.5 + fx.expandTo * t);
          if (fx.obj.material) fx.obj.material.opacity = (1 - t) * 0.85;
        } else if (fx.kind === 'spike') {
          const drop = fx.life < 0.25 ? (fx.life / 0.25) : 1;
          fx.obj.position.y = fx.baseY * drop;
          fx.obj.scale.y = Math.max(0.05, t < 0.12 ? t / 0.12 : drop);
        } else if (fx.kind === 'bolt') {
          fx.obj.visible = fx.life > 0.18 || Math.floor(fx.life * 60) % 2 === 0;
        }
        if (fx.life <= 0) {
          scene.remove(fx.obj);
          if (fx.disposeMat && fx.obj.material) fx.obj.material.dispose();
          if (fx.disposeGeo) {
            fx.obj.traverse(ch => { if (ch.geometry) ch.geometry.dispose(); });
          }
          skillVfx.splice(i, 1);
        }
      }
    }

    function updateContextPrompt() {
      const el = document.getElementById('actionPrompt');
      if (gameMode !== 'playing') { el.classList.add('hidden'); return; }
      let txt = '';
      if (sharpStoneObj && !sharpStoneObj.collected && Math.hypot(player.x - sharpStoneObj.x, player.z - sharpStoneObj.z) < 3.1) txt = 'Press F — Pick Up Sharp Stone';
      else if (boarBoss && boarBoss.alive && Math.hypot(player.x - boarBoss.x, player.z - boarBoss.z) < 4.2) txt = 'Press F — Attack Alpha Boar';
      else if (monsters.some(m => Math.hypot(player.x - m.x, player.z - m.z) < 4.2)) txt = 'Press F — Attack ' + (monsters.find(m => Math.hypot(player.x - m.x, player.z - m.z) < 4.2).type === 'spider' ? 'Spider' : 'Wild Boar');
      else if (fishes.some(f => f.alive && Math.hypot(player.x - f.x, player.z - f.z) < 4.8)) txt = 'Press F — Catch Fish';
      else if (player.swimming) txt = 'Swimming — press F near a fish to catch it';
      else if (Math.hypot(player.x - CAMPFIRE_POS.x, player.z - CAMPFIRE_POS.z) < 3.5 && isSafeZone(player.x, player.z)) txt = 'Press F — Cook at Campfire';
      else if (player.cabinStage >= 3 && player.hasCabinBed && Math.hypot(player.x - (CABIN_POS.x + 1.35), player.z - (CABIN_POS.z - 1.05)) < 2.6) txt = isNightNow() ? 'Press F — Sleep Until Dawn (+40 HP)' : 'Press F — Rest in Bed (+20 HP)';
      else if (player.cabinStage >= 3 && Math.hypot(player.x - CABIN_POS.x, player.z - (CABIN_POS.z + 2.08)) < 2.9) txt = cabinDoorOpen ? 'Press F — Close Cabin Door' : 'Press F — Open Cabin Door';
      else if (bushes.some(b => b.hasBerries && Math.hypot(player.x - b.x, player.z - b.z) < 2.8)) txt = 'Press F — Harvest Berries';
      else if (rocks.some(r => r.alive && Math.hypot(player.x - r.x, player.z - r.z) < 3.1)) txt = 'Press F — Mine Stone';
      else if (trees.some(t => t.alive && Math.hypot(player.x - t.x, player.z - t.z) < 3.2)) txt = 'Press F — Chop Pine Tree';

      if (txt) { el.textContent = txt; el.classList.remove('hidden'); }
      else el.classList.add('hidden');
    }

    // ---------- Animate Human Rig (walk, sit, crawl, lie/sleep, jump & bunny hop) ----------
    function animateHeroRig(dt) {
      if (!heroRig) return;
      const R = heroRig;
      const k = 1 - Math.exp(-12 * dt);

      // Tick tool swing timer
      let swingT = -1;
      if (player.swingTimer > 0) {
        player.swingTimer -= dt;
        swingT = 1 - Math.max(0, player.swingTimer / 0.28);
      }

      const lying = player.stance === 'lie';
      const sitting = player.stance === 'sit';
      const swimming = !!player.swimming;
      const airborne = !player.grounded;
      const crawling = lying && player.crawling;
      const sleeping = lying && player.sleeping;
      const moveFactor = Math.min(1, player.speed / 6.0);
      const isSprint = player.speed > 7.5;
      const hopping = airborne && player.bunnyHop;

      if (moveFactor > 0.05) {
        player.walkCycle += dt * (crawling ? 6.5 : swimming ? 7.5 : airborne ? (hopping ? 15 : 6) : isSprint ? 13.5 : 8.5);
      } else {
        player.walkCycle += dt * (sleeping ? 1.05 : 1.9);
      }

      const w = player.walkCycle;
      const stride = Math.sin(w);
      const bounce = Math.abs(Math.sin(w));
      const br = Math.sin(w);

      // Default target = alive, natural breathing idle subtly shaped by personality trait
      const pTrait = findPersonalityDef(player.personality);
      const idleBreath = Math.sin(elapsedTime * pTrait.breathSpeed);
      const idleShift = Math.sin(elapsedTime * (0.62 + pTrait.headLookSpeed * 0.14));
      const isIdle = moveFactor <= 0.06 && !sitting && !lying && !swimming && !airborne;
      // Grounded hips: keep idle feet firmly planted on y = 0; breathing lifts torso only
      const T = {
        hipsY: 0.945, hipsRotX: 0, hipsRotZ: isIdle ? idleShift * pTrait.shiftAmp : 0,
        torsoX: br * 0.022, torsoY: isIdle ? Math.sin(elapsedTime * 0.55) * 0.055 : 0, torsoZ: isIdle ? -idleShift * (pTrait.shiftAmp * 0.85) : 0,
        headX: isIdle ? idleBreath * 0.032 - 0.02 : 0,
        headY: isIdle ? Math.sin(elapsedTime * pTrait.headLookSpeed) * (gameMode === 'login' ? pTrait.headLookAmp * 1.25 : pTrait.headLookAmp) : 0,
        headZ: isIdle ? Math.sin(elapsedTime * (pTrait.headLookSpeed * 0.72)) * (gameMode === 'login' ? pTrait.tiltAmp * 1.35 : pTrait.tiltAmp) : 0,
        lLegX: 0, rLegX: 0, lLegZ: 0, rLegZ: 0, lShinX: 0, rShinX: 0,
        lArmX: 0.04 + (isIdle ? idleBreath * 0.025 : 0), rArmX: -0.10 - (isIdle ? idleBreath * 0.025 : 0),
        lArmZ: -0.07 - (isIdle ? Math.max(0, idleBreath) * 0.02 : 0), rArmZ: 0.07 + (isIdle ? Math.max(0, idleBreath) * 0.02 : 0),
        lForeX: -0.16, rForeX: -0.30
      };

      if (swimming) {
        // Buoyant upright swim: head & shoulders above the surface,
        // alternating paddle strokes in front, flutter kicks under the water
        const paddle = 0.4 + 0.6 * moveFactor; // gentle treading when idle, stronger strokes when moving
        T.hipsY = 0.92 + Math.sin(w * 2) * 0.015;
        T.hipsRotX = 0.16;
        T.torsoX = 0.24 + Math.sin(w * 2) * 0.03 * paddle;
        T.torsoY = stride * 0.1 * paddle;
        T.headX = -0.3;
        T.headY = stride * 0.06 * paddle;
        T.lLegX = 0.05 + stride * 0.22;
        T.rLegX = 0.05 - stride * 0.22;
        T.lLegZ = -0.06; T.rLegZ = 0.06;
        T.lShinX = 0.18 + Math.max(0, -stride) * 0.38;
        T.rShinX = 0.18 + Math.max(0, stride) * 0.38;
        T.lArmX = -0.85 + stride * 0.8 * paddle;
        T.rArmX = -0.85 - stride * 0.8 * paddle;
        T.lArmZ = -0.38; T.rArmZ = 0.38;
        T.lForeX = -0.55 - Math.max(0, -stride) * 0.5 * paddle;
        T.rForeX = -0.55 - Math.max(0, stride) * 0.5 * paddle;
      } else if (airborne) {
        // Jump / bunny-hop tuck pose
        T.hipsY = 1.02;
        T.torsoX = hopping ? 0.3 : 0.14;
        T.torsoY = hopping ? stride * 0.12 : 0;
        T.headX = hopping ? -0.16 : -0.05;
        T.lLegX = hopping ? -0.9 + stride * 0.3 : -0.5;
        T.rLegX = hopping ? -0.55 - stride * 0.3 : -0.22;
        T.lShinX = hopping ? 1.3 : 0.85;
        T.rShinX = hopping ? 1.05 : 0.7;
        T.lArmX = hopping ? -0.75 - stride * 0.25 : -0.8 + stride * 0.2;
        T.rArmX = hopping ? -0.35 + stride * 0.25 : -0.45 - stride * 0.2;
        T.lArmZ = hopping ? -0.72 : -0.55;
        T.rArmZ = hopping ? 0.62 : 0.45;
        T.lForeX = -0.55;
        T.rForeX = -0.45;
      } else if (lying) {
        if (crawling) {
          // Face-down crawl pose
          T.hipsY = 0.24 + bounce * 0.02;
          T.hipsRotX = 1.48;
          T.torsoX = -0.24 + Math.sin(w * 2) * 0.04;
          T.torsoY = stride * 0.16;
          T.headX = -0.8;
          T.headY = stride * 0.12;
          T.lLegX = 0.05 + stride * 0.28;
          T.rLegX = 0.05 - stride * 0.28;
          T.lLegZ = -0.13; T.rLegZ = 0.13;
          T.lShinX = 0.3 + Math.max(0, stride) * 0.45;
          T.rShinX = 0.3 + Math.max(0, -stride) * 0.45;
          T.lArmX = 2.5 + stride * 0.38;
          T.rArmX = 2.5 - stride * 0.38;
          T.lArmZ = -0.14; T.rArmZ = 0.14;
          T.lForeX = 1.7;
          T.rForeX = 1.7;
        } else {
          // Lying on back, resting or sleeping
          const sle = Math.sin(w * (sleeping ? 1.0 : 1.25));
          T.hipsY = 0.2 + sle * 0.008;
          T.hipsRotX = -1.5;
          T.torsoX = -0.06 + sle * (sleeping ? 0.05 : 0.03);
          T.headX = -0.1;
          T.headY = sleeping ? 0.55 : 0.4;
          T.headZ = sleeping ? 0.16 : 0.05;
          T.lLegX = 0.05; T.rLegX = 0.05;
          T.lLegZ = -0.13; T.rLegZ = 0.13;
          T.lShinX = 0.08; T.rShinX = 0.14;
          T.lArmX = 0.05; T.rArmX = 0.05;
          T.lArmZ = sleeping ? -0.3 : -0.22;
          T.rArmZ = sleeping ? 0.3 : 0.22;
          T.lForeX = -0.16; T.rForeX = -0.24;
        }
      } else if (sitting) {
        // Sitting on the ground, knees bent out in front
        T.hipsY = 0.34 + br * 0.006;
        T.hipsRotX = -0.06;
        T.torsoX = 0.1 + br * 0.02;
        T.torsoY = Math.sin(w * 0.5) * 0.04;
        T.headX = 0.04 + br * 0.02;
        T.headY = Math.sin(w * 0.5) * 0.1;
        T.lLegX = -1.35; T.rLegX = -1.35;
        T.lLegZ = -0.5; T.rLegZ = 0.5;
        T.lShinX = 0.5; T.rShinX = 0.5;
        T.lArmX = -0.72 + br * 0.02; T.rArmX = -0.72 + br * 0.02;
        T.lArmZ = -0.1; T.rArmZ = 0.1;
        T.lForeX = -0.62; T.rForeX = -0.62;
      } else if (moveFactor > 0.06) {
        // Walk / sprint
        T.hipsY = 0.96 + bounce * 0.075 * moveFactor;
        T.torsoX = 0.08 * moveFactor + (isSprint ? 0.14 : 0);
        T.torsoY = stride * 0.08 * moveFactor;
        T.lLegX = stride * 0.65 * moveFactor;
        T.rLegX = -stride * 0.65 * moveFactor;
        T.lShinX = Math.max(0, -stride * 0.55) * moveFactor;
        T.rShinX = Math.max(0, stride * 0.55) * moveFactor;
        T.lArmX = -stride * 0.55 * moveFactor;
        T.lForeX = -0.25 * moveFactor;
        T.rArmX = stride * 0.45 * moveFactor;
        T.rForeX = -0.35 * moveFactor;
      }

      const activeDef = (player.mounted && player.activeMount) ? findMountDef(player.activeMount) : null;
      if (activeDef && !activeMountObj) syncPlayerMountMesh();
      const mountHover = activeDef && activeDef.hoverY > 0 ? activeDef.hoverY + Math.sin(elapsedTime * 3.1) * 0.14 : 0;
      const riderY = activeDef ? activeDef.seatY + mountHover : 0;

      if (activeDef) {
        // Straddled riding pose (fits cleanly atop bike, horse, dire dog, and dragon)
        T.hipsY = 0.96 + (moveFactor > 0.05 && !activeDef.hoverY ? bounce * 0.03 : 0);
        T.torsoX = 0.14 + (isSprint ? 0.14 : 0);
        T.torsoY = 0;
        T.headX = -0.1;
        T.lLegX = -1.05; T.rLegX = -1.05;
        T.lLegZ = -0.28; T.rLegZ = 0.28;
        T.lShinX = 1.15; T.rShinX = 1.15;
        T.lArmX = -0.68; T.rArmX = -0.68;
        T.lArmZ = -0.16; T.rArmZ = 0.16;
        T.lForeX = -0.45; T.rForeX = -0.45;
      }

      // Smoothly blend every joint toward the target pose
      R.hips.position.y += (T.hipsY - R.hips.position.y) * k;
      R.torso.position.y = 0.08 + (isIdle ? br * 0.008 : 0);
      R.hips.rotation.x += (T.hipsRotX - R.hips.rotation.x) * k;
      R.hips.rotation.z += (T.hipsRotZ - R.hips.rotation.z) * k;
      R.torso.rotation.x += (T.torsoX - R.torso.rotation.x) * k;
      R.torso.rotation.y += (T.torsoY - R.torso.rotation.y) * k;
      R.torso.rotation.z += (T.torsoZ - R.torso.rotation.z) * k;
      R.head.rotation.x += (T.headX - R.head.rotation.x) * k;
      R.head.rotation.y += (T.headY - R.head.rotation.y) * k;
      R.head.rotation.z += (T.headZ - R.head.rotation.z) * k;

      R.leftLeg.legPivot.rotation.x += (T.lLegX - R.leftLeg.legPivot.rotation.x) * k;
      R.rightLeg.legPivot.rotation.x += (T.rLegX - R.rightLeg.legPivot.rotation.x) * k;
      R.leftLeg.legPivot.rotation.z += (T.lLegZ - R.leftLeg.legPivot.rotation.z) * k;
      R.rightLeg.legPivot.rotation.z += (T.rLegZ - R.rightLeg.legPivot.rotation.z) * k;
      R.leftLeg.shinPivot.rotation.x += (T.lShinX - R.leftLeg.shinPivot.rotation.x) * k;
      R.rightLeg.shinPivot.rotation.x += (T.rShinX - R.rightLeg.shinPivot.rotation.x) * k;

      R.leftArm.armPivot.rotation.x += (T.lArmX - R.leftArm.armPivot.rotation.x) * k;
      R.leftArm.armPivot.rotation.z += (T.lArmZ - R.leftArm.armPivot.rotation.z) * k;
      R.rightArm.armPivot.rotation.x += (T.rArmX - R.rightArm.armPivot.rotation.x) * k;
      R.rightArm.armPivot.rotation.z += (T.rArmZ - R.rightArm.armPivot.rotation.z) * k;
      R.leftArm.forearmPivot.rotation.x += (T.lForeX - R.leftArm.forearmPivot.rotation.x) * k;
      R.rightArm.forearmPivot.rotation.x += (T.rForeX - R.rightArm.forearmPivot.rotation.x) * k;

      // Tool swing override (right arm)
      if (swingT >= 0) {
        const swing = swingT < 0.35 ? -1.9 * (swingT / 0.35) : -1.9 + 2.85 * ((swingT - 0.35) / 0.65);
        R.rightArm.armPivot.rotation.x = swing;
        R.rightArm.forearmPivot.rotation.x = -0.35;
        R.torso.rotation.y = Math.sin(swingT * Math.PI) * 0.35;
      }

      // Expressive periodic eye blinking (natural Pixar life on login & gameplay!)
      if (R.eyeGroups && R.eyeGroups.length) {
        if (sleeping) {
          R.eyeGroups.forEach(eg => { eg.scale.y = 0.08; });
        } else {
          R.blinkTimer -= dt;
          if (R.blinkTimer <= 0 && R.blinkPhase <= 0) {
            R.blinkPhase = 0.16;
            R.blinkTimer = 2.6 + Math.random() * 2.6;
          }
          let eyeOpen = 1;
          if (R.blinkPhase > 0) {
            R.blinkPhase = Math.max(0, R.blinkPhase - dt);
            const p = R.blinkPhase / 0.16;
            eyeOpen = Math.max(0.08, Math.abs(p * 2 - 1));
          }
          R.eyeGroups.forEach(eg => { eg.scale.y = eyeOpen; });
        }
      }

      // Secondary physics motion: scarf tail flutter, hair bob sway, cloak billow
      const wind = Math.sin(elapsedTime * 2.6) * 0.06 + Math.sin(elapsedTime * 4.3) * 0.025;
      const moveDrag = moveFactor * 0.42 + (isSprint ? 0.28 : 0) + (activeDef ? 0.35 : 0);
      if (R.scarfTailPivot) {
        // Negative X rotation lifts the front-hanging scarf slightly forward/outward so it never clips his jacket
        const targetSx = -0.02 - Math.abs(wind) * 0.45 - moveDrag * 0.22;
        const targetSz = Math.sin(elapsedTime * 3.1) * (0.04 + moveFactor * 0.11) + stride * 0.06 * moveFactor;
        R.scarfTailPivot.rotation.x += (targetSx - R.scarfTailPivot.rotation.x) * Math.min(1, dt * 8);
        R.scarfTailPivot.rotation.z += (targetSz - R.scarfTailPivot.rotation.z) * Math.min(1, dt * 8);
      }
      if (R.hairPivot) {
        // Subtle living hair sway/bounce — gentle amplitude so bangs stay seated above brows
        const hairBounce = moveFactor * 0.032 * bounce + wind * 0.22 + (airborne ? Math.max(-0.08, -player.vy * 0.015) : 0);
        const hairSway = Math.sin(elapsedTime * 2.2) * 0.016 - stride * 0.022 * moveFactor;
        R.hairPivot.rotation.x += (hairBounce - R.hairPivot.rotation.x) * Math.min(1, dt * 9);
        R.hairPivot.rotation.z += (hairSway - R.hairPivot.rotation.z) * Math.min(1, dt * 9);
      }
      if (R.cloakPivot) {
        const cloakLift = moveDrag * 0.85 + Math.abs(wind) * 1.1 + (airborne ? 0.35 : 0);
        R.cloakPivot.rotation.x += (cloakLift - R.cloakPivot.rotation.x) * Math.min(1, dt * 7);
        R.cloakPivot.rotation.z += (stride * 0.05 * moveFactor + wind * 0.35 - R.cloakPivot.rotation.z) * Math.min(1, dt * 7);
      }

      // Direction ring on the ground toward objective (stays on ground while jumping/mounted)
      const obj = getObjectivePos();
      R.dirRing.visible = gameMode === 'playing' && !!obj;
      R.dirRing.position.y = 0.06 - (player.y + riderY);
      if (obj) {
        const ang = Math.atan2(obj.x - player.x, obj.z - player.z);
        R.dirRing.rotation.y = ang - R.root.rotation.y;
      }

      if (R.contactShadow) {
        R.contactShadow.visible = !activeDef && !swimming;
        R.contactShadow.position.y = 0.025 - player.y;
      }

      R.root.position.set(player.x, player.y + riderY, player.z);
      R.root.rotation.y = player.rotY;
      if (activeMountObj) {
        activeMountObj.group.position.set(player.x, player.y + mountHover, player.z);
        activeMountObj.group.rotation.y = player.rotY;
        activeMountObj.animate(dt, elapsedTime, moveFactor > 0.05, player.speed);
      }
    }

    // ---------- Main Update Loop ----------
    let lastTime = performance.now();
    const SVG_TIME = {
      sunrise: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 10V4"/><path d="M8.5 7L12 3.5 15.5 7"/><path d="M2 18h20"/><path d="M5 21h14"/></svg>',
      sun: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
      sunset: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 3v6"/><path d="M8.5 6.5L12 10l3.5-3.5"/><path d="M2 18h20"/><path d="M5 21h14"/></svg>',
      moon: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
    };

    function update(dt) {
      elapsedTime += dt;
      if (player.swingCooldown > 0) player.swingCooldown -= dt;
      if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 1.4);

      // Lone Left Ctrl tap → sit toggle (cancelled if Space joins in for a bunny hop)
      if (pendingSitTimer > 0) {
        pendingSitTimer -= dt;
        if (pendingSitTimer <= 0) {
          pendingSitTimer = 0;
          AudioSys.init();
          toggleSit();
        }
      }

      // In-game tutorial step progress
      updateTutorial();

      // Autosave every 10s + refresh minimap / full map while open
      saveTimer += dt;
      if (saveTimer >= 10) { saveTimer = 0; saveGame(); }
      if (gameMode === 'playing') {
        minimapTimer += dt;
        if (minimapTimer >= 0.12) { minimapTimer = 0; drawWorldMap(document.getElementById('minimap'), 296, false); }
        if (!document.getElementById('mapModal').classList.contains('hidden')) {
          mapTimer += dt;
          if (mapTimer >= 0.1) { mapTimer = 0; drawWorldMap(document.getElementById('mapCanvas'), 1040, true); }
        }
      }

      // Flicker campfire
      const flicker = Math.sin(elapsedTime * 13) * 0.25 + Math.cos(elapsedTime * 21) * 0.15;
      campfireLight.intensity = 2.6 + flicker * 0.8;
      fireFlames.forEach((fm, i) => {
        fm.scale.y = 0.82 + Math.sin(elapsedTime * (10 + i * 2) + i) * 0.28;
        fm.rotation.y = elapsedTime * (i % 2 ? 1.8 : -1.5);
      });

      // Smoothly swing cabin door & hide roof while standing inside the cabin
      if (cabinDoorPivot) {
        const targetDoorRot = cabinDoorOpen ? -1.65 : 0;
        cabinDoorPivot.rotation.y += (targetDoorRot - cabinDoorPivot.rotation.y) * Math.min(1, dt * 10);
      }
      if (cabinRoofGroup && player && player.cabinStage >= 3) {
        const insideCabin = Math.abs(player.x - CABIN_POS.x) < 2.35 && Math.abs(player.z - CABIN_POS.z) < 2.05;
        cabinRoofGroup.visible = !insideCabin;
      }

      // Stream chunks around the player as they explore endlessly
      if (player) updateChunkStreaming(false);

      // Update player-built torch flicker & ghost preview when Build Mode is active
      if (buildRenderer && player) {
        buildRenderer.updateTorches(elapsedTime, player.x, player.z);
        if (buildMode && gameMode === 'playing') {
          const cell = getBuildTargetCell();
          const def = findBuildable(selectedBuildId);
          const valid = buildRemoveMode ? !!buildRenderer.getPieceAt(cell.gx, cell.gz, 0) : canPlaceBuildAt(cell.gx, cell.gz, def);
          buildRenderer.updateGhost(true, selectedBuildId, cell.gx, cell.gz, buildRot, valid, buildRemoveMode);
        } else {
          buildRenderer.clearGhost();
        }
      }

      // Ambient fireflies stay anchored in world space; wrap seamlessly when far outside view
      const ffHalf = 28;
      const ffSpan = ffHalf * 2;
      fireflies.forEach(ff => {
        const d = ff.userData;
        if (player) {
          while (d.baseX - player.x > ffHalf) d.baseX -= ffSpan;
          while (d.baseX - player.x < -ffHalf) d.baseX += ffSpan;
          while (d.baseZ - player.z > ffHalf) d.baseZ -= ffSpan;
          while (d.baseZ - player.z < -ffHalf) d.baseZ += ffSpan;
        }
        ff.position.x = d.baseX + Math.sin(elapsedTime * 0.7 + d.phase) * 1.6;
        ff.position.y = d.baseY + Math.sin(elapsedTime * 1.4 + d.phase) * 0.45;
        ff.position.z = d.baseZ + Math.cos(elapsedTime * 0.65 + d.phase) * 1.6;
      });

      // Gentle tree sway & hit shake (+ delta cleanup on respawn)
      trees.forEach(t => {
        if (!t.alive) {
          t.respawnTimer -= dt;
          if (t.respawnTimer <= 0) {
            t.alive = true; t.hp = t.maxHp; t.mesh.visible = true;
            if (t.chunkKey !== null && t.localId >= 0) setDeltaEntry(worldDeltas, t.chunkKey, 't', t.localId, 0);
          }
        } else {
          t.shake = Math.max(0, t.shake - dt);
          t.mesh.rotation.z = Math.sin(elapsedTime * 1.1 + t.x * 0.3) * 0.02 + Math.sin(t.shake * 42) * t.shake * 0.32;
        }
      });
      rocks.forEach(r => {
        if (!r.alive) {
          r.respawnTimer -= dt;
          if (r.respawnTimer <= 0) {
            r.alive = true; r.hp = r.maxHp; r.mesh.visible = true;
            if (r.chunkKey !== null && r.localId >= 0) setDeltaEntry(worldDeltas, r.chunkKey, 'r', r.localId, 0);
          }
        } else if (r.shake > 0) {
          r.shake = Math.max(0, r.shake - dt);
          r.mesh.position.x = r.x + Math.sin(r.shake * 55) * 0.08;
        }
      });
      bushes.forEach(b => {
        if (!b.hasBerries) {
          b.respawnTimer -= dt;
          if (b.respawnTimer <= 0) {
            b.hasBerries = true; b.berries.forEach(bm => bm.visible = true);
            if (b.chunkKey !== null && b.localId >= 0) setDeltaEntry(worldDeltas, b.chunkKey, 'b', b.localId, 0);
          }
        }
      });

      // Animate river fish along the meandering river centerline
      fishes.forEach(f => {
        if (!f.alive) {
          f.respawnTimer -= dt;
          if (f.respawnTimer <= 0) { f.alive = true; f.mesh.visible = true; }
          return;
        }
        f.z += f.dir * f.speed * dt;
        if (f.z > f.maxZ) f.dir = -1;
        if (f.z < f.minZ) f.dir = 1;
        f.x = riverCenterX(f.z) + Math.sin(elapsedTime * 1.6 + f.phase) * 0.65;
        const arc = Math.sin(elapsedTime * 2.1 + f.phase);
        f.mesh.position.set(f.x, 0.08 + Math.max(0, arc) * 0.24, f.z);
        f.mesh.rotation.y = (f.dir > 0 ? 0 : Math.PI) + Math.sin(elapsedTime * 6.5 + f.phase) * 0.08;
        f.mesh.rotation.x = arc > 0 ? -Math.cos(elapsedTime * 2.1 + f.phase) * 0.22 : 0;
        if (f.tailPivot) {
          f.tailPivot.rotation.y = Math.sin(elapsedTime * 9.5 + f.phase) * 0.36;
        }
      });

      // Water shimmer (shared across all streamed river chunks)
      if (sharedWaterMat) {
        sharedWaterMat.emissive.setHex(0x063547);
        sharedWaterMat.emissiveIntensity = 0.25 + Math.sin(elapsedTime * 1.8) * 0.06;
      }

      // Starter stone float
      if (sharpStoneObj && !sharpStoneObj.collected) {
        sharpStoneObj.mesh.position.y = 0.5 + Math.sin(elapsedTime * 3.1) * 0.12;
        sharpStoneObj.mesh.rotation.y += dt * 1.4;
      }

      // Objective beacon
      const obj = getObjectivePos();
      beaconGroup.visible = gameMode === 'playing' && !!obj;
      if (obj) {
        beaconGroup.position.set(obj.x, 0, obj.z);
        beaconGroup.rotation.y += dt * 0.9;
      }

      // Day/Night cycle
      const portraitRotateBlocked = !!(window.matchMedia && window.matchMedia('(pointer: coarse) and (orientation: portrait)').matches);
      const anyModalOpen = !document.getElementById('craftModal').classList.contains('hidden') || !document.getElementById('mapModal').classList.contains('hidden') || !document.getElementById('bagModal').classList.contains('hidden') || !document.getElementById('marketModal').classList.contains('hidden') || !document.getElementById('cookModal').classList.contains('hidden') || !document.getElementById('perkModal').classList.contains('hidden') || !isModalHidden('settingsModal') || !isModalHidden('adminModal');
      const paused = gameMode !== 'playing' || anyModalOpen || portraitRotateBlocked;
      if ((anyModalOpen || portraitRotateBlocked) && joyPointerId !== null) resetJoystick();
      if (!paused) {
        // Long, peaceful Morning & Day; brisk Dusk & fast Night (~25.5 min full cycle)
        let todRate;
        if (timeOfDay < 0.25) todRate = 0.25 / 720;       // Morning ~12 min
        else if (timeOfDay < 0.55) todRate = 0.30 / 600;  // Day ~10 min
        else if (timeOfDay < 0.78) todRate = 0.23 / 120;  // Dusk ~2 min
        else todRate = 0.22 / 90;                         // Night ~1.5 min
        timeOfDay += dt * todRate;
        if (timeOfDay >= 1) { timeOfDay -= 1; dayNumber++; resetDailyGoalsIfNeeded(); renderDailyGoals(); }
      }
      // Daylight curve synced with the clock label: bright Morning & full bright Day, warm Dusk, readable Night
      let dayFactor;
      if (timeOfDay < 0.25) dayFactor = 0.65 + (timeOfDay / 0.25) * 0.35;          // Morning: bright sunrise -> full sun
      else if (timeOfDay < 0.55) dayFactor = 1.0;                                   // Day: full crisp daylight throughout
      else if (timeOfDay < 0.78) dayFactor = Math.max(0, 1 - (timeOfDay - 0.55) / 0.23); // Dusk: warm sunset fade
      else dayFactor = 0;                                                           // Night: moonlit dark
      sunLight.intensity = 0.35 + dayFactor * 2.15;
      hemiLight.intensity = 0.45 + dayFactor * 0.95;
      playerLantern.intensity = dayFactor < 0.3 ? (0.3 - dayFactor) * 9.0 : 0;

      const targetSky = timeOfDay < 0.25 ? _morningCol : _dayCol;
      _skyCol.copy(_nightCol).lerp(targetSky, dayFactor);
      if (bloodMoonActive(dayNumber, timeOfDay) || (forcedBloodMoonDay === dayNumber && isNightNow())) _skyCol.lerp(_bloodCol, 0.62);
      scene.background = _skyCol;
      scene.fog.color.copy(_skyCol);

      const timeEl = document.getElementById('timeText');
      const iconEl = document.getElementById('timeIcon');
      const iconName = timeOfDay < 0.25 ? 'sunrise' : timeOfDay < 0.55 ? 'sun' : timeOfDay < 0.78 ? 'sunset' : 'moon';
      const bloodMoon = bloodMoonActive(dayNumber, timeOfDay) || (forcedBloodMoonDay === dayNumber && isNightNow());
      if (pendingSalvageTimer > 0) {
        pendingSalvageTimer -= dt;
        if (pendingSalvageTimer <= 0) {
          pendingSalvageTimer = 0;
          pendingSalvageKey = '';
          if (!isModalHidden('bagModal')) renderBag();
        }
      }
      if (bloodMoon && bloodMoonAnnouncedDay !== dayNumber && gameMode === 'playing') {
        bloodMoonAnnouncedDay = dayNumber;
        screenShake = Math.max(screenShake, 0.28);
        AudioSys.bloodMoon();
        addFloatMsg(player.x, 2.8, player.z, 'BLOOD MOON · creatures grow fiercer tonight', '#e0544e');
      }
      timeEl.textContent = bloodMoon ? 'Blood Moon' : timeOfDay < 0.25 ? 'Morning' : timeOfDay < 0.55 ? 'Day' : timeOfDay < 0.78 ? 'Dusk' : 'Night';
      timeEl.style.color = bloodMoon ? '#e0544e' : '#f3f1ea';
      if (iconEl.dataset.icon !== iconName) { iconEl.dataset.icon = iconName; iconEl.innerHTML = SVG_TIME[iconName]; }

      // Login showcase camera
      if (gameMode === 'login') {
        isFirstPerson = false;
        document.body.classList.remove('fp-mode');
        if (document.pointerLockElement === renderer.domElement) {
          try { document.exitPointerLock(); } catch {}
        }
        fpHandGroup.visible = false;
        if (heroRig && heroRig.root) heroRig.root.visible = true;
        player.speed = 0;
        player.x = 0; player.z = 3.2;
        player.rotY = Math.sin(elapsedTime * 0.55) * 0.25 + 0.28;
        animateHeroRig(dt);
        // Frame hero cleanly on the LEFT half so login card fits right
        const camX = 1.35 + Math.sin(elapsedTime * 0.3) * 0.2;
        camera.position.set(camX, 1.88, 6.25);
        camera.lookAt(0.85, 1.25, 3.0);
        faceFill.intensity = 1.25;
      } else {
        faceFill.intensity = 0;
        // Playing: camera orbit keys
        if (keys['q']) camTargetYaw += dt * 1.9;
        if (keys['r']) camTargetYaw -= dt * 1.9;
        // Roblox-style continuous camera zoom shortcuts (I = zoom in, O = zoom out)
        if (keys['i']) camDist = Math.max(CAM_MIN_DIST, camDist - dt * (camDist < 3 ? 5 : 14));
        if (keys['o']) camDist = Math.min(CAM_MAX_DIST, camDist + dt * (camDist < 3 ? 5 : 14));
        camYaw += (camTargetYaw - camYaw) * Math.min(1, dt * 10);

        if (!paused) {
          if (hitStopTimer > 0) {
            hitStopTimer = Math.max(0, hitStopTimer - dt);
          } else {
            let ix = 0, iz = 0;
          if (keys['w'] || keys['arrowup']) iz -= 1;
          if (keys['s'] || keys['arrowdown']) iz += 1;
          if (keys['a'] || keys['arrowleft']) ix -= 1;
          if (keys['d'] || keys['arrowright']) ix += 1;
          const usingJoy = joyMag > JOY_DEADZONE;
          if (usingJoy) { ix += joyX; iz += joyZ; }

          const moveLen = Math.hypot(ix, iz);
          player.crawling = false;
          if (moveLen > 0) {
            ix /= moveLen; iz /= moveLen;

            // Moving while seated stands you up; moving while lying down makes you crawl
            if (player.stance === 'sit' && player.grounded) {
              standUp(true);
            } else if (player.stance === 'lie') {
              player.crawling = true;
              player.sleepTimer = 0;
              if (player.sleeping) {
                player.sleeping = false;
                addFloatMsg(player.x, 1.4, player.z, 'Woke up — crawling…', '#bae6fd');
              }
            }

            // Rotate movement vector by camera yaw
            const sinY = Math.sin(camYaw), cosY = Math.cos(camYaw);
            const wx = ix * cosY + iz * sinY;
            const wz = -ix * sinY + iz * cosY;

            let spd;
            if (player.stance === 'lie') {
              spd = 2.3; // crawling is slow
            } else {
              const joySprint = usingJoy && joyMag >= JOY_SPRINT_THRESHOLD;
              const sprint = !!keys['shift'] || joySprint;
              const analogScale = usingJoy && !keys['shift'] && !joySprint
                ? Math.min(1, (joyMag - JOY_DEADZONE) / Math.max(0.01, JOY_SPRINT_THRESHOLD - JOY_DEADZONE)) * 0.65 + 0.35
                : 1;
              spd = (sprint ? 9.2 : 6.0) * analogScale;
              spd *= moveSpeedMult();
              if (player.bunnyHop && player.stance === 'stand') {
                spd *= 1 + Math.min(player.bunnyChain, 8) * 0.08; // up to +64% at x8 chain
              }
            }
            if (isRiver(player.x, player.z)) spd = Math.max(1.2, spd * 0.55); // paddling is 55% of land speed (moveSpeedMult already applied)
            player.speed = spd;

            let nx = player.x + wx * spd * dt;
            let nz = player.z + wz * spd * dt;

            // Solid sliding collision against world bounds, river, campfire, trees, rocks, bushes, house & boar
            const resolved = resolveWorldCollision(nx, nz, 0.42, true, true);
            player.x = resolved.x;
            player.z = resolved.z;
            const targetRot = Math.atan2(wx, wz);
            let diff = targetRot - player.rotY;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            player.rotY += diff * Math.min(1, dt * 14);
          } else {
            player.speed = 0;
          }

          // Vertical physics: mounted dragon glides over rivers; ground mounts auto-dismount in water
          const wasSwimming = player.swimming;
          const mountedDef = (player.mounted && player.activeMount) ? findMountDef(player.activeMount) : null;
          if (mountedDef && mountedDef.canFlyOverWater) {
            player.swimming = false;
            player.vy = 0;
            player.grounded = true;
            player.y = 0;
          } else {
            if (mountedDef && Math.abs(player.x - riverCenterX(player.z)) < RIVER_HALF_W * 0.62) {
              dismountPlayer(`Dismounted ${mountedDef.name} — water is too deep`);
            }
            player.swimming = isRiver(player.x, player.z) && player.y < 0.45;
          }
          if (player.swimming) {
            // Buoyancy: float at the surface with a gentle bob instead of falling
            player.vy = 0;
            player.grounded = false;
            if (player.bunnyHop) endBunnyHop();
            if (player.stance !== 'stand') standUp(true);
            // Depth gradient across the river: wading shallows at the banks,
            // deep channel in the middle where the water sits above your shoulders
            const depthT = Math.max(0, 1 - Math.abs(player.x - riverCenterX(player.z)) / RIVER_HALF_W);
            const deepY = -0.55 - depthT * depthT * 0.85;
            const targetY = deepY + Math.sin(elapsedTime * 2.3) * 0.035;
            player.y += (targetY - player.y) * Math.min(1, dt * 5);
            if (!wasSwimming) {
              spawnBurst(player.x, 0.15, player.z, 0x38bdf8, 12, 3);
              AudioSys.splash();
              addFloatMsg(player.x, 1.6, player.z, '🏊 Swimming! Press F near a fish to catch it', '#7dd3fc');
            }
            player.splashTimer -= dt;
            if (player.speed > 0.2 && player.splashTimer <= 0) {
              player.splashTimer = 0.22;
              spawnBurst(player.x, 0.12, player.z, 0x7dd3fc, 5, 1.6);
            }
          } else if (!player.grounded) {
            player.vy -= GROUND_GRAVITY * dt;
            player.y += player.vy * dt;
            if (player.y <= 0) {
              player.y = 0;
              player.vy = 0;
              player.grounded = true;
              screenShake = Math.max(screenShake, 0.1);
              spawnBurst(player.x, 0.08, player.z, 0xcbd5e1, 6, 2.2);
              const keepHopping = player.bunnyHop && !!keys[' '] && stanceInputAllowed();
              if (keepHopping) {
                // Landed while holding Space → instantly bounce into the next hop!
                player.bunnyChain = Math.min(12, player.bunnyChain + 1);
                tryJump(true);
              } else {
                if (player.bunnyHop && player.bunnyChain > 0) {
                  addFloatMsg(player.x, 2.2, player.z, `Bunny hop chain ended: x${player.bunnyChain}`, '#e2e8f0');
                }
                endBunnyHop();
                AudioSys.land();
              }
            }
          }

          // Stance timers: sitting & sleeping restore HP; lying idle long enough → sleep
          if (player.stance === 'stand') {
            player.sleepTimer = 0;
            player.sleeping = false;
          } else if (player.stance === 'sit') {
            player.sleeping = false;
            if (player.hp < player.maxHp) player.hp = Math.min(player.maxHp, player.hp + dt * 1.4);
          } else if (player.stance === 'lie') {
            if (!player.crawling) {
              player.sleepTimer += dt;
              if (!player.sleeping && player.sleepTimer >= 1.4) {
                player.sleeping = true;
                player.zzzTimer = 0;
                AudioSys.sleep();
                addFloatMsg(player.x, 1.5, player.z, '😴 Fell asleep — resting (+HP)', '#93c5fd');
              }
            }
            if (player.sleeping) {
              if (player.hp < player.maxHp) player.hp = Math.min(player.maxHp, player.hp + dt * 3.2);
              player.zzzTimer -= dt;
              if (player.zzzTimer <= 0) {
                player.zzzTimer = 1.2;
                addFloatMsg(player.x + (Math.random() - 0.5) * 0.7, 1.15, player.z - 0.25, 'Zzz…', '#bfdbfe');
              }
            }
          }

          // Cooking buffs + passive perk regen
          if (player.buffRegenTimer > 0) player.buffRegenTimer = Math.max(0, player.buffRegenTimer - dt);
          if (player.buffSpeedTimer > 0) player.buffSpeedTimer = Math.max(0, player.buffSpeedTimer - dt);
          const rr = regenRate();
          if (rr > 0 && player.hp < player.maxHp) player.hp = Math.min(player.maxHp, player.hp + rr * dt);

          player.bedCooldown = Math.max(0, (player.bedCooldown || 0) - dt);
          const nearBed = !!(player.hasCabinBed && player.cabinStage >= 3 && Math.hypot(player.x - (CABIN_POS.x + 1.35), player.z - (CABIN_POS.z - 1.05)) < 2.8);
          // Survival hunger drain (gentle) — HP never drops passively at night or from hunger hitting 0.
          // HP only drops from visible monster & boss hits.
          const restDrain = nearBed ? 0.01 : (player.stance === 'stand' ? 0.045 : (player.sleeping ? 0.012 : 0.025));
          player.hunger = Math.max(0, player.hunger - dt * restDrain);

          // Danger zone: past the line at night, monsters roam — HP only drops when they hit you
          const safeZoneNow = isSafeZone(player.x, player.z);
          const nightDanger = !safeZoneNow && isNightNow();
          if (player._wasSafeZone === true && nightDanger) {
            addFloatMsg(player.x, 2.6, player.z, 'DANGER ZONE — get back to the fire!', '#e0544e');
          } else if (player._wasSafeZone === false && safeZoneNow) {
            addFloatMsg(player.x, 2.6, player.z, 'Safe zone — you made it back', '#e3b959');
          }
          player._wasSafeZone = safeZoneNow;
          player.inCabinBuff = player.cabinStage >= 3 && Math.hypot(player.x - CABIN_POS.x, player.z - CABIN_POS.z) < 7.5;
          if (player.inCabinBuff && player.hunger > 0 && player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + dt * (nearBed ? 4.5 : 2.5));
          }
          if (player.hunger <= 0 && !player._warnedStarving) {
            player._warnedStarving = true;
            addFloatMsg(player.x, 2.6, player.z, 'Hungry — eat food (E) to restore regen', '#dd8a3e');
          } else if (player.hunger > 0 && player._warnedStarving) {
            player._warnedStarving = false;
          }

          // Alpha Boar respawn (endless loop: every defeat returns it stronger, night-only)
          if (!network.connected && boarBoss && !boarBoss.alive && boarBoss.respawnTimer > 0) {
            boarBoss.respawnTimer -= dt;
            if (boarBoss.respawnTimer <= 0) {
              boarBoss = createAlphaBoar(player.bossTier || 0);
              const showNow = isNightNow();
              boarBoss.mesh.visible = showNow;
              document.getElementById('bossBarContainer').classList.toggle('hidden', !showNow);
              if (showNow) {
                addFloatMsg(boarBoss.x, 3.2, boarBoss.z, `The Alpha Boar returns! Tier ${(player.bossTier || 0) + 1}`, '#e0544e');
                AudioSys.hurt();
              }
            }
          }

          // Alpha Boar AI (night-only, respects safe-zone capsule & camp flares)
          if (boarBoss && boarBoss.alive) {
            const nightActive = isNightNow();
            boarBoss.mesh.visible = nightActive;
            const bossBar = document.getElementById('bossBarContainer');
            if (bossBar) bossBar.classList.toggle('hidden', !nightActive);
            if (!nightActive) {
              // Retreat out of sight during the day
              boarBoss.x = 24; boarBoss.z = -18;
              boarBoss.mesh.position.set(boarBoss.x, 0, boarBoss.z);
            } else {
              const dx = player.x - boarBoss.x;
              const dz = player.z - boarBoss.z;
              const dist = Math.hypot(dx, dz);
              const playerSafeNow = isSafeZone(player.x, player.z) || isInFlareField(player.x, player.z);
              boarBoss.attackCooldown = Math.max(0, boarBoss.attackCooldown - dt);
              if (!playerSafeNow && dist < 18 && dist > 2.2) {
                const spd = dist < 9 ? 5.2 : 2.9;
                let bx = boarBoss.x + (dx / dist) * spd * dt;
                let bz = boarBoss.z + (dz / dist) * spd * dt;
                const bRes = resolveWorldCollision(bx, bz, 0.95, false);
                bx = bRes.x; bz = bRes.z;
                // Safe zone & flare rings block the Alpha Boar too
                if ((isSafeZone(bx, bz) || isInFlareField(bx, bz)) && !(isSafeZone(boarBoss.x, boarBoss.z) || isInFlareField(boarBoss.x, boarBoss.z))) {
                  if (!isSafeZone(bx, boarBoss.z) && !isInFlareField(bx, boarBoss.z)) bz = boarBoss.z;
                  else if (!isSafeZone(boarBoss.x, bz) && !isInFlareField(boarBoss.x, bz)) bx = boarBoss.x;
                  else { bx = boarBoss.x; bz = boarBoss.z; }
                }
                boarBoss.x = bx;
                boarBoss.z = bz;
                boarBoss.rotY = Math.atan2(dx, dz);
                boarBoss.legs.forEach((leg, i) => {
                  leg.rotation.x = Math.sin(elapsedTime * 11 + (i % 2) * Math.PI) * 0.55;
                });
              }
              if (!playerSafeNow && dist <= 2.4 && boarBoss.attackCooldown <= 0 && !boarBoss.telegraphing) {
                boarBoss.telegraphing = true;
                boarBoss.telegraphTimer = 0.48;
                AudioSys.telegraph();
              }
              if (boarBoss.telegraphing) {
                boarBoss.telegraphTimer = Math.max(0, boarBoss.telegraphTimer - dt);
                if (playerSafeNow || dist > 3.4) {
                  boarBoss.telegraphing = false;
                  boarBoss.telegraphTimer = 0;
                } else if (boarBoss.telegraphTimer <= 0) {
                  boarBoss.telegraphing = false;
                  boarBoss.attackCooldown = 1.45;
                  const boarDmg = 14 + (boarBoss.tier || 0) * 2;
                  player.hp = Math.max(0, player.hp - boarDmg);
                  screenShake = 0.28;
                  AudioSys.hurt();
                  addFloatMsg(player.x, 2.3, player.z, `-${boarDmg} HP`, '#fda4af');
                  if (player.stance !== 'stand') {
                    standUp(true);
                    addFloatMsg(player.x, 2.9, player.z, 'Ambush! Woke up!', '#fda4af');
                  }
                  if (player.hp <= 0) showEndModal(false);
                }
              }
              const bTele = boarBoss.telegraphing ? Math.sin((1 - boarBoss.telegraphTimer / 0.48) * Math.PI) : 0;
              boarBoss.mesh.position.set(boarBoss.x, bTele * 0.16, boarBoss.z);
              boarBoss.mesh.rotation.y = boarBoss.rotY;
              boarBoss.mesh.rotation.x = -bTele * 0.22;
            }
          }

          updateMonsters(dt);
          updateCompanions(dt);
          if (flareField) {
            flareField.timer -= dt;
            if (flareField.timer <= 0) {
              const x = flareField.x, z = flareField.z;
              clearFlareField();
              addFloatMsg(x, 1.9, z, 'Camp flare faded', '#a7b8ad');
              renderBag();
            } else {
              const ring = flareField.mesh.children[0];
              ring.material.opacity = 0.62 + Math.sin(elapsedTime * 4) * 0.12;
            }
          }

          // Subtle biome transition toast + chime (outside starting safe zone)
          if (!safeZoneNow) {
            const curB = getBiomeForCoords(player.x, player.z);
            if (_lastBiomeId && _lastBiomeId !== curB.id) {
              AudioSys.biome();
              addFloatMsg(player.x, 2.5, player.z, curB.label, '#e3b959');
            }
            _lastBiomeId = curB.id;
          } else {
            _lastBiomeId = '';
          }

          // Subtle procedural forest ambience (breeze, day birds, night crickets, campfire crackle)
          AudioSys.updateAmbience(dt, {
            playing: !paused,
            nightFactor: 1 - dayFactor,
            campProximity: Math.max(0, 1 - Math.hypot(player.x - CAMPFIRE_POS.x, player.z - CAMPFIRE_POS.z) / 14),
            swimming: !!player.swimming,
          });

          // Subtle sprint dust / dragon wing-wind particles (uses shared _burstGeo pool)
          dustTimer -= dt;
          if (dustTimer <= 0 && !player.swimming && player.speed > 7.2) {
            const isDragon = mountedDef && mountedDef.id === 'dragon';
            dustTimer = isDragon ? 0.26 : (mountedDef ? 0.16 : 0.22);
            if (isDragon) {
              spawnBurst(player.x, 0.22, player.z, 0xfbbf24, 2, 2.4);
            } else if (player.grounded) {
              spawnBurst(player.x - Math.sin(player.rotY) * 0.45, 0.1, player.z - Math.cos(player.rotY) * 0.45, 0xd6d3c4, 2, 1.8);
            }
          }
          } // end hitStopTimer block
        }

        if (network.connected) {
          network.sendTimer -= dt;
          if (network.sendTimer <= 0) {
            network.sendTimer = 0.1;
            sendNetwork('state', { x: player.x, z: player.z, rotY: player.rotY, level: player.level, stance: player.stance, mount: (player.mounted && player.activeMount) ? player.activeMount : '' });
          }
        } else if (network.retryTimer > 0) {
          network.retryTimer -= dt;
          if (network.retryTimer <= 0) connectNetwork();
        }

        animateHeroRig(dt);
        playerLantern.position.set(player.x, 2.2, player.z);

        // Roblox-style seamless POV camera (Third-Person <-> Over-the-Shoulder <-> First-Person)
        const _activeMount = (player.mounted && player.activeMount) ? findMountDef(player.activeMount) : null;
        const _wantFirstPerson = camDist < CAM_FIRST_PERSON_THRESHOLD;
        const _distBonus = _wantFirstPerson
          ? 0
          : (_activeMount ? (_activeMount.canFlyOverWater ? 4.0 : 2.2) : (player.speed > 7.5 ? 1.2 : 0));
        const _targetDist = _wantFirstPerson ? 0 : (camDist + _distBonus);
        camCurrentDist += (_targetDist - camCurrentDist) * Math.min(1, dt * 7.5);
        const pointerLockedNow = document.pointerLockElement === renderer.domElement;
        isFirstPerson = camCurrentDist < CAM_FIRST_PERSON_THRESHOLD;
        document.body.classList.toggle('fp-mode', (isFirstPerson || pointerLockedNow) && gameMode === 'playing' && !paused);
        if (pointerLockedNow && (paused || gameMode !== 'playing')) {
          try { document.exitPointerLock(); } catch {}
        }
        if (heroRig && heroRig.root) heroRig.root.visible = !isFirstPerson;
        fpHandGroup.visible = isFirstPerson;
        if (pointerLockedNow && !isFirstPerson && gameMode === 'playing' && !paused) {
          player.rotY = camYaw + Math.PI;
        }
        if (isFirstPerson) {
          const moveBob = Math.min(1, player.speed / 6.5);
          const bobX = Math.sin(elapsedTime * 7.5) * 0.012 * moveBob + Math.sin(elapsedTime * 1.9) * 0.004;
          const bobY = Math.abs(Math.cos(elapsedTime * 7.5)) * 0.016 * moveBob + Math.sin(elapsedTime * 2.1) * 0.004;
          const sw = player.swingTimer > 0 ? Math.sin((player.swingTimer / 0.28) * Math.PI) : 0;
          // Rotate purely around the shoulder pivot so the arm stays firmly attached off-screen
          fpHandPivot.position.set(bobX, bobY, 0);
          fpHandPivot.rotation.set(-sw * 0.42, sw * 0.28, sw * 0.16);
        }

        const shakeX = (Math.random() - 0.5) * screenShake;
        const shakeY = (Math.random() - 0.5) * screenShake;

        const baseEyeY = player.stance === 'lie'
          ? 0.55
          : (player.stance === 'sit' ? 1.05 : (player.swimming ? 1.38 : 1.56));
        const mountLiftY = _activeMount ? (_activeMount.seatY + 0.96 + (_activeMount.hoverY || 0) * 0.5) : 0;
        const eyeY = baseEyeY + player.y + mountLiftY;

        if (isFirstPerson) {
          // True First-Person eye camera looking straight along (camYaw, camPitch)
          const fpPitch = Math.max(-0.85, Math.min(1.05, camPitch));
          camPitch = fpPitch;
          // Face camera yaw so clicking / F always hits what you're looking at
          player.rotY = camYaw + Math.PI;
          const fx = -Math.sin(camYaw) * Math.cos(fpPitch);
          const fy = -Math.sin(fpPitch);
          const fz = -Math.cos(camYaw) * Math.cos(fpPitch);
          _camTargetVec.set(player.x + shakeX, eyeY + shakeY, player.z);
          camera.position.lerp(_camTargetVec, Math.min(1, dt * 18));
          _lookTargetVec.set(camera.position.x + fx * 12, camera.position.y + fy * 12, camera.position.z + fz * 12);
          camera.lookAt(_lookTargetVec);
        } else {
          // Over-the-Shoulder / Third-Person orbit camera with subtle shoulder offset & ground clearance
          const tpPitch = Math.max(0.04, Math.min(1.18, camPitch));
          camPitch = tpPitch;
          const shoulderMix = camCurrentDist < 6.5 ? Math.max(0, Math.min(1, (6.5 - camCurrentDist) / 2.5)) : 0;
          const rightOffset = 0.78 * shoulderMix;
          const rightX = Math.cos(camYaw) * rightOffset;
          const rightZ = -Math.sin(camYaw) * rightOffset;
          const cx = player.x + rightX + Math.sin(camYaw) * Math.cos(tpPitch) * camCurrentDist + shakeX;
          const cz = player.z + rightZ + Math.cos(camYaw) * Math.cos(tpPitch) * camCurrentDist;
          const rawCy = Math.sin(tpPitch) * camCurrentDist + (camCurrentDist < 6 ? eyeY : 1.4) + shakeY;
          const groundFloor = getGroundY(cx, cz) + 0.35;
          const cy = Math.max(groundFloor, rawCy);
          _camTargetVec.set(cx, cy, cz);
          camera.position.lerp(_camTargetVec, Math.min(1, dt * 9));
          const lookY = camCurrentDist < 6 ? eyeY - 0.1 : (1.35 + player.y * 0.55);
          _lookTargetVec.set(player.x + rightX * 0.85, lookY, player.z + rightZ * 0.85);
          camera.lookAt(_lookTargetVec);
        }

        updateContextPrompt();
        updateHUD();
      }

      // Particles update
      updateSkills(dt);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.vy -= 11 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(Math.max(0.01, p.life * 1.4));
        if (p.life <= 0) { scene.remove(p.mesh); particles.splice(i, 1); }
      }

      // Project floating messages from 3D world to screen
      const chatStacks = new Map();
      floatingMsgs.forEach(fm => {
        if (!fm.chatKey) return;
        if (!chatStacks.has(fm.chatKey)) chatStacks.set(fm.chatKey, []);
        chatStacks.get(fm.chatKey).push(fm);
      });
      chatStacks.forEach(stack => {
        stack.sort((a, b) => a.chatOrder - b.chatOrder);
        let stackOffset = 0;
        for (let i = stack.length - 1; i >= 0; i--) {
          stack[i].stackOffset = stackOffset;
          if (i > 0) {
            stackOffset += (stack[i].el.offsetHeight + stack[i - 1].el.offsetHeight) / 2 + 8;
          }
        }
      });
      for (let i = floatingMsgs.length - 1; i >= 0; i--) {
        const fm = floatingMsgs[i];
        fm.life -= dt;
        fm.y += dt * fm.riseSpeed;
        _projVec.set(fm.x, fm.y, fm.z).project(camera);
        fm.el.style.left = `${(_projVec.x * 0.5 + 0.5) * window.innerWidth}px`;
        fm.el.style.top = `${(-_projVec.y * 0.5 + 0.5) * window.innerHeight - fm.stackOffset}px`;
        fm.el.style.opacity = Math.max(0, Math.min(1, fm.life * 1.4));
        if (fm.life <= 0) { fm.el.remove(); floatingMsgs.splice(i, 1); }
      }
    }

    function loop(now) {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      update(dt);
      renderer.render(scene, camera);
      requestAnimationFrame(loop);
    }

    // ---------- Events ----------
    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (e.target.tagName === 'INPUT') {
        if (k === 'enter') document.getElementById('startGameBtn').click();
        return;
      }

      // Space = Jump (hold Space with Left Ctrl = Bunny Hop)
      if (e.code === 'Space' || k === ' ') {
        e.preventDefault();
        keys[' '] = true;
        if (!e.repeat) pressJump();
        return;
      }

      keys[k] = true;

      // Left Ctrl = Sit (short delay lets Space join in for a Bunny Hop)
      if (k === 'control') {
        if (!e.repeat) { AudioSys.init(); pressCtrl(); }
        return;
      }

      // Ctrl + another key is a keyboard shortcut, not a sit tap
      if (keys['control'] && pendingSitTimer > 0) pendingSitTimer = 0;

      if (k === 'f') { e.preventDefault(); AudioSys.init(); performAction(); }
      if (k === 'e') eatFood();
      if (k === 'v' && !e.repeat) { AudioSys.init(); toggleLie(); }
      if (k === 'm' && !e.repeat && gameMode === 'playing') toggleMap();
      if (k === 'p' && !e.repeat && gameMode === 'playing') togglePointerLock();
      if (k === 'l' && !e.repeat && gameMode === 'playing') toggleCameraViewPreset();
      if (k === 'b' && !e.repeat && gameMode === 'playing') toggleBag();
      if (k === 'k' && !e.repeat && gameMode === 'playing') toggleMarket();
      // Build Mode disabled cleanly per user preference
      if (k === 'r' && !e.repeat && buildMode) { AudioSys.click(); buildRot = (buildRot + 1) % 4; }
      if (k === 'x' && !e.repeat && buildMode) {
        AudioSys.click();
        buildRemoveMode = !buildRemoveMode;
        const rmBtn = document.getElementById('buildRemoveBtn');
        if (rmBtn) rmBtn.classList.toggle('active', buildRemoveMode);
        renderBuildPalette();
      }
      if (k === 'g' && !e.repeat && gameMode === 'playing') { AudioSys.init(); toggleMount(); }
      if (k === 'u' && !e.repeat && gameMode === 'playing') {
        const cm = document.getElementById('craftModal');
        if (cm.classList.contains('hidden')) openCraftModal();
        else cm.classList.add('hidden');
      }
      if (k === '1') {
        const hasSwordNow = !!equippedWeaponDef() || (player.swordTier || 0) > 0;
        player.activeTool = hasSwordNow ? 2 : 1;
        updateHeroToolVisual();
        updateHUD();
      }
      if (k === '2' && player.hasAxe) { player.activeTool = 2; updateHeroToolVisual(); updateHUD(); }
      if (k === '3' && !e.repeat && gameMode === 'playing') castSkill('thunder');
      if (k === '4' && !e.repeat && gameMode === 'playing') castSkill('frost');
      if (k === '5' && !e.repeat && gameMode === 'playing') castSkill('ember');
      if (k === '6' && !e.repeat && gameMode === 'playing') castSkill('dash');
      if (k === 'escape') { if (buildMode) setBuildMode(false); document.getElementById('craftModal').classList.add('hidden'); document.getElementById('mapModal').classList.add('hidden'); document.getElementById('bagModal').classList.add('hidden'); document.getElementById('marketModal').classList.add('hidden'); window.dispatchEvent(new CustomEvent(SETTINGS_CLOSE_EVENT)); }
    });
    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      keys[k] = false;
      if (e.code === 'Space' || k === ' ') keys[' '] = false;
    });
    window.addEventListener('blur', () => {
      for (const k in keys) keys[k] = false;
      pendingSitTimer = 0;
      cancelOrbitDrag();
      if (document.pointerLockElement === renderer.domElement) {
        try { document.exitPointerLock(); } catch {}
      }
    });

    renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
    // Strictly hold-only orbit: camera ONLY rotates while a mouse button is physically held down.
    let camDragButton = -1;
    let camDragMoved = false;
    let camDragStartX = 0;
    let camDragStartY = 0;
    let fpLastX = null;
    let fpLastY = null;
    function cancelOrbitDrag() {
      isOrbitDragging = false;
      camDragButton = -1;
      camDragMoved = false;
      fpLastX = null;
      fpLastY = null;
      if (renderer && renderer.domElement) renderer.domElement.style.cursor = '';
    }
    function isGamePaused() {
      const portraitRotateBlocked = !!(window.matchMedia && window.matchMedia('(pointer: coarse) and (orientation: portrait)').matches);
      const anyModalOpen = !isModalHidden('craftModal') || !isModalHidden('mapModal') || !isModalHidden('bagModal') || !isModalHidden('marketModal') || !isModalHidden('cookModal') || !isModalHidden('perkModal') || !isModalHidden('settingsModal') || !isModalHidden('adminModal');
      return gameMode !== 'playing' || anyModalOpen || portraitRotateBlocked;
    }

    renderer.domElement.addEventListener('mousedown', e => {
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault(); // prevents double-click selection / stuck drag
      const isPaused = isGamePaused();
      // Valorant-style mouse look: in First-Person POV, lock cursor on click; clicks attack immediately
      if (isFirstPerson && gameMode === 'playing' && !isPaused) {
        if (document.pointerLockElement !== renderer.domElement) {
          safeRequestPointerLock();
        }
        if (e.button === 0) { AudioSys.init(); performAction(); }
        return;
      }
      if (isPaused) return;
      isOrbitDragging = true;
      camDragButton = e.button;
      camDragMoved = false;
      camDragStartX = lastMouseX = e.clientX;
      camDragStartY = lastMouseY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
    });
    window.addEventListener('mousemove', e => {
      const isPaused = isGamePaused();
      // Valorant-style free mouse-look (pointer lock works in both Third-Person & First-Person!)
      if (gameMode === 'playing' && !isPaused) {
        if (document.pointerLockElement === renderer.domElement) {
          camTargetYaw -= (e.movementX || 0) * 0.0024 * cameraSensitivity;
          const minPitch = isFirstPerson ? -0.85 : 0.04;
          const maxPitch = isFirstPerson ? 1.05 : 1.18;
          camPitch = Math.max(minPitch, Math.min(maxPitch, camPitch + (e.movementY || 0) * 0.0022 * cameraSensitivity));
          tutorialDragged = true;
          return;
        }
        if (isFirstPerson && !isCoarsePointer()) {
          if (e.target === renderer.domElement) {
            if (fpLastX !== null && fpLastY !== null) {
              const dx = Math.max(-120, Math.min(120, e.clientX - fpLastX));
              const dy = Math.max(-120, Math.min(120, e.clientY - fpLastY));
              camTargetYaw -= dx * 0.005 * cameraSensitivity;
              camPitch = Math.max(-0.85, Math.min(1.05, camPitch + dy * 0.004 * cameraSensitivity));
              if (Math.abs(dx) + Math.abs(dy) > 2) tutorialDragged = true;
            }
            fpLastX = e.clientX;
            fpLastY = e.clientY;
            return;
          }
          fpLastX = null;
          fpLastY = null;
          return;
        }
      }
      fpLastX = null;
      fpLastY = null;
      if (!isOrbitDragging) return;
      // Fail-safe: if no mouse button is physically held down, stop orbiting immediately
      if ((e.buttons & 3) === 0) {
        cancelOrbitDrag();
        return;
      }
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (Math.hypot(e.clientX - camDragStartX, e.clientY - camDragStartY) > 6) {
        camDragMoved = true;
        tutorialDragged = true;
      }
      if (camDragMoved) {
        camTargetYaw -= dx * 0.0065 * cameraSensitivity;
        const minPitch = camDist < CAM_FIRST_PERSON_THRESHOLD ? -0.85 : 0.04;
        const maxPitch = camDist < CAM_FIRST_PERSON_THRESHOLD ? 1.05 : 1.18;
        camPitch = Math.max(minPitch, Math.min(maxPitch, camPitch + dy * 0.004 * cameraSensitivity));
      }
    });
    window.addEventListener('mouseup', e => {
      if (!isOrbitDragging) return;
      const wasClick = !camDragMoved && e.button === camDragButton;
      const btn = camDragButton;
      cancelOrbitDrag();
      if (wasClick && btn === 0 && gameMode === 'playing') { AudioSys.init(); performAction(); }
    });
    document.addEventListener('mouseleave', cancelOrbitDrag);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelOrbitDrag(); });
    const isCoarsePointer = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    function safeRequestPointerLock() {
      if (isCoarsePointer() || !renderer || !renderer.domElement) return;
      try {
        const res = renderer.domElement.requestPointerLock?.();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {}
    }
    function togglePointerLock() {
      if (isCoarsePointer() || isGamePaused()) return;
      if (document.pointerLockElement === renderer.domElement) {
        try { document.exitPointerLock(); } catch {}
        addFloatMsg(player.x, 2.5, player.z, 'Mouse-Look Off', '#a7b8ad');
      } else {
        // Jump into over-the-shoulder if currently zoomed way out
        if (camDist > 7.5 && !isFirstPerson) { camDist = 4.5; camPitch = 0.24; }
        safeRequestPointerLock();
        addFloatMsg(player.x, 2.5, player.z, 'Mouse-Look On (Esc to exit)', '#e3b959');
      }
    }
    function toggleCameraViewPreset() {
      const nextView = camDist < CAM_FIRST_PERSON_THRESHOLD ? 'third' : 'first';
      const next = saveSettings({ ...gameSettings, cameraView: nextView });
      applyGameSettings(next);
      window.dispatchEvent(new CustomEvent(SETTINGS_SYNC_EVENT, { detail: next }));
      AudioSys.click();
      if (player) addFloatMsg(player.x, 2.5, player.z, nextView === 'first' ? 'First-Person POV' : 'Third-Person POV', '#e3b959');
    }
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== renderer.domElement) {
        fpLastX = null; fpLastY = null;
      }
    });
    document.addEventListener('pointerlockerror', () => {
      fpLastX = null; fpLastY = null;
    });
    function cycleCameraPOV() {
      camPresetIdx = (camPresetIdx + 1) % CAM_PRESETS.length;
      const preset = CAM_PRESETS[camPresetIdx];
      camDist = preset.dist;
      camPitch = preset.pitch;
      const nextView = preset.dist < CAM_FIRST_PERSON_THRESHOLD ? 'first' : 'third';
      if (gameSettings.cameraView !== nextView) {
        gameSettings = saveSettings({ ...gameSettings, cameraView: nextView });
        window.dispatchEvent(new CustomEvent(SETTINGS_SYNC_EVENT, { detail: gameSettings }));
      }
      AudioSys.click();
      if (player) addFloatMsg(player.x, 2.5, player.z, preset.name, '#e3b959');
    }

    renderer.domElement.addEventListener('wheel', e => {
      // Smooth Roblox-like zoom: precise near first-person, fast further out
      const step = camDist <= 2.5 ? Math.sign(e.deltaY) * 0.55 : e.deltaY * 0.014 * Math.max(0.6, camDist / 10);
      camDist = Math.max(CAM_MIN_DIST, Math.min(CAM_MAX_DIST, camDist + step));
      // Snap cleanly to 0 when scrolled tightly inward so hero vanishes neatly
      if (camDist < 0.7 && e.deltaY < 0) camDist = 0;
    }, { passive: true });

    // Virtual analog joystick (multi-touch safe via pointer events + setPointerCapture)
    const joyEl = document.getElementById('touchJoystick');
    const joyKnob = document.getElementById('touchJoyKnob');
    function resetJoystick() {
      joyPointerId = null;
      joyX = 0; joyZ = 0; joyMag = 0;
      if (joyKnob) joyKnob.style.transform = 'translate3d(0, 0, 0)';
      if (joyEl) { joyEl.classList.remove('joy-active', 'joy-sprint'); }
    }
    if (joyEl && joyKnob) {
      const updateJoyFromEvent = e => {
        const rect = joyEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const maxR = Math.max(24, rect.width * 0.36);
        let dx = e.clientX - cx;
        let dy = e.clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
        joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
        const norm = Math.min(1, dist / maxR);
        joyMag = norm;
        if (norm > JOY_DEADZONE) {
          joyX = dx / maxR;
          joyZ = dy / maxR;
        } else {
          joyX = 0; joyZ = 0;
        }
        joyEl.classList.toggle('joy-sprint', norm >= JOY_SPRINT_THRESHOLD);
      };
      joyEl.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        if (joyPointerId !== null) return;
        AudioSys.init();
        joyPointerId = e.pointerId;
        joyEl.classList.add('joy-active');
        try { joyEl.setPointerCapture(e.pointerId); } catch {}
        updateJoyFromEvent(e);
      });
      joyEl.addEventListener('pointermove', e => {
        if (e.pointerId !== joyPointerId) return;
        e.preventDefault();
        updateJoyFromEvent(e);
      });
      const endJoy = e => {
        if (e.pointerId !== joyPointerId) return;
        try { if (joyEl.hasPointerCapture(e.pointerId)) joyEl.releasePointerCapture(e.pointerId); } catch {}
        resetJoystick();
      };
      joyEl.addEventListener('pointerup', endJoy);
      joyEl.addEventListener('pointercancel', endJoy);
      joyEl.addEventListener('lostpointercapture', resetJoystick);
    }
    window.addEventListener('blur', resetJoystick);
    document.addEventListener('visibilitychange', () => { if (document.hidden) resetJoystick(); });

    // Multi-touch right-thumb camera orbit + 2-finger pinch-to-zoom (Roblox-style)
    const activeCanvasTouches = new Map();
    let touchOrbitId = null;
    let touchOrbitX = 0;
    let touchOrbitY = 0;
    let pinchLastDist = 0;
    renderer.domElement.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      activeCanvasTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeCanvasTouches.size === 2) {
        const pts = [...activeCanvasTouches.values()];
        pinchLastDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        touchOrbitId = null;
      } else if (touchOrbitId === null) {
        touchOrbitId = e.pointerId;
        touchOrbitX = e.clientX; touchOrbitY = e.clientY;
      }
    });
    renderer.domElement.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch' || !activeCanvasTouches.has(e.pointerId)) return;
      activeCanvasTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeCanvasTouches.size === 2) {
        const pts = [...activeCanvasTouches.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinchLastDist > 0) {
          const delta = pinchLastDist - dist;
          camDist = Math.max(CAM_MIN_DIST, Math.min(CAM_MAX_DIST, camDist + delta * 0.045));
        }
        pinchLastDist = dist;
        return;
      }
      if (e.pointerId !== touchOrbitId) return;
      const dx = e.clientX - touchOrbitX;
      const dy = e.clientY - touchOrbitY;
      touchOrbitX = e.clientX; touchOrbitY = e.clientY;
      camTargetYaw -= dx * 0.007 * cameraSensitivity;
      const minPitch = camDist < CAM_FIRST_PERSON_THRESHOLD ? -0.85 : 0.04;
      const maxPitch = camDist < CAM_FIRST_PERSON_THRESHOLD ? 1.05 : 1.18;
      camPitch = Math.max(minPitch, Math.min(maxPitch, camPitch + dy * 0.0045 * cameraSensitivity));
      tutorialDragged = true;
    });
    const endTouchOrbit = e => {
      activeCanvasTouches.delete(e.pointerId);
      if (activeCanvasTouches.size < 2) pinchLastDist = 0;
      if (e.pointerId === touchOrbitId) touchOrbitId = null;
    };
    renderer.domElement.addEventListener('pointerup', endTouchOrbit);
    renderer.domElement.addEventListener('pointercancel', endTouchOrbit);

    document.getElementById('touchActionBtn').addEventListener('click', () => { AudioSys.init(); performAction(); });
    const touchMountBtn = document.getElementById('touchMountBtn');
    if (touchMountBtn) {
      touchMountBtn.addEventListener('click', () => { AudioSys.init(); toggleMount(); });
    }

    // Touch: Jump (hold to keep bunny hopping), Sit (with Jump held = bunny hop), Lie
    const touchJumpBtn = document.getElementById('touchJumpBtn');
    if (touchJumpBtn) {
      const jumpOn = e => { e.preventDefault(); keys[' '] = true; pressJump(); };
      const jumpOff = e => { e.preventDefault(); keys[' '] = false; };
      touchJumpBtn.addEventListener('touchstart', jumpOn, { passive: false });
      touchJumpBtn.addEventListener('touchend', jumpOff, { passive: false });
      touchJumpBtn.addEventListener('touchcancel', jumpOff, { passive: false });
      touchJumpBtn.addEventListener('mousedown', jumpOn);
      touchJumpBtn.addEventListener('mouseup', jumpOff);
      touchJumpBtn.addEventListener('mouseleave', jumpOff);
    }
    const touchSitBtn = document.getElementById('touchSitBtn');
    if (touchSitBtn) {
      touchSitBtn.addEventListener('click', () => {
        AudioSys.init();
        if (keys[' ']) { lastCtrlDown = performance.now(); startBunnyHop(); if (player.grounded) tryJump(true); }
        else toggleSit();
      });
    }
    const touchLieBtn = document.getElementById('touchLieBtn');
    if (touchLieBtn) {
      touchLieBtn.addEventListener('click', () => { AudioSys.init(); toggleLie(); });
    }

    // Hero selection cards on login
    const heroInfo = {
      ranger: { name: 'Ranger', desc: 'Sunglasses, Blue Fleece Jacket & Gray Trousers' },
      scout: { name: 'Scout', desc: 'Swept Hair, Knit Scarf & Olive Jacket' }
    };
    function applyHeroCardUI() {
      document.querySelectorAll('.hero-card').forEach(c => {
        c.classList.toggle('active', c.dataset.hero === selectedHero);
      });
      document.getElementById('previewHeroName').textContent = heroInfo[selectedHero].name;
      document.getElementById('previewHeroDesc').textContent = heroInfo[selectedHero].desc;
    }
    document.querySelectorAll('.hero-card').forEach(card => {
      card.addEventListener('click', () => {
        if (!card.dataset.hero) return;
        AudioSys.init(); AudioSys.click();
        selectedHero = card.dataset.hero;
        safeSetItem('wildbound_hero', selectedHero);
        applyHeroCardUI();
        setHeroModel(selectedHero);
        refreshSaveInfo();
      });
    });

    // Load saved player name (input removed from login card; profile edits handle naming)
    const savedName = safeGetItem('wildbound_name');
    const savedNameEl = document.getElementById('playerNameInput');
    if (savedName && savedNameEl) savedNameEl.value = savedName;

    document.getElementById('startGameBtn').addEventListener('click', () => {
      if (startingAdventure) return;
      if (!signedInAccount()) {
        AudioSys.init();
        const msg = document.getElementById('accountMsg');
        if (msg) msg.textContent = 'Sign in or create an account first — it only takes a second.';
        const nameInputEl = document.getElementById('accountNameInput');
        if (nameInputEl) nameInputEl.focus();
        return;
      }
      startingAdventure = true;
      AudioSys.init(); AudioSys.click();
      const nameInputEl = document.getElementById('playerNameInput');
      const val = (nameInputEl && nameInputEl.value ? nameInputEl.value.trim() : '') || signedInAccount() || '';
      if (val) safeSetItem('wildbound_name', val);
      document.getElementById('loginScreen').style.opacity = '0';
      document.getElementById('loginHeroTag').style.display = 'none';
      setTimeout(() => {
        startingAdventure = false;
        document.getElementById('loginScreen').classList.add('hidden');
        document.getElementById('gameHUD').classList.remove('hidden');
        initWorld();
        const existingLocal = loadSaveRaw(currentWorldKey());
        const slot = safeSlotKey(selectedServer, roomCode);
        const readyCloud = (cloudSaveLoaded && cloudSaveLoadedSlot === slot) ? cloudSaveCache : null;
        let restored = false;
        if (readyCloud || existingLocal) {
          const res = resolveSaveSource(existingLocal, readyCloud, cloudSaveUpdatedMs);
          if (res.kind === 'cloud') {
            restored = applySaveData(res.data);
            safeWriteJson(saveKeyFor(currentWorldKey()), res.data);
            setSyncState('saved');
          } else if (res.kind === 'local') {
            restored = applySaveData(res.data);
          } else if (res.kind === 'conflict') {
            restored = applySaveData(res.preferred === 'cloud' ? res.cloud : res.local);
            showSaveConflictBar(res.cloud, res.local, res.preferred);
          }
        }
        gameMode = 'playing';
        document.getElementById('chatDock').classList.remove('hidden');
        pendingStartCloudLoad = !readyCloud && !!getSessionToken();
        connectNetwork(true);
        drawWorldMap(document.getElementById('minimap'), 296, false);
        if (restored) {
          if (!pendingStartCloudLoad) saveGame(true);
          addFloatMsg(player.x, 2.6, player.z, 'Welcome back, ' + player.name + '!', '#e3b959');
        }
        showStory(1);
        startTutorial(false);
      }, 360);
    });

    document.getElementById('storyContinueBtn').addEventListener('click', hideStory);
    document.getElementById('storySkipBtn').addEventListener('click', hideStory);
    document.getElementById('openCraftBtn').addEventListener('click', openCraftModal);
    document.getElementById('closeCraftBtn').addEventListener('click', () => {
      AudioSys.click();
      document.getElementById('craftModal').classList.add('hidden');
    });
    document.getElementById('slotKnife').addEventListener('click', () => { player.activeTool = 1; updateHeroToolVisual(); updateHUD(); });
    document.getElementById('slotAxe').addEventListener('click', () => {
      if (player.hasAxe || equippedWeaponDef() || (player.swordTier || 0) > 0) {
        player.activeTool = 2;
        updateHeroToolVisual();
        updateHUD();
      }
    });
    document.getElementById('slotFood').addEventListener('click', eatFood);
    document.getElementById('bagBtn').addEventListener('click', () => { AudioSys.click(); toggleBag(); });
    document.querySelectorAll('[data-skill]').forEach(btn => {
      btn.addEventListener('click', () => castSkill(btn.dataset.skill));
    });
    const buildModeBtn = document.getElementById('buildModeBtn');
    if (buildModeBtn) buildModeBtn.addEventListener('click', () => { AudioSys.click(); setBuildMode(!buildMode); });
    const buildRotateBtn = document.getElementById('buildRotateBtn');
    if (buildRotateBtn) buildRotateBtn.addEventListener('click', () => { AudioSys.click(); buildRot = (buildRot + 1) % 4; });
    const buildRemoveBtn = document.getElementById('buildRemoveBtn');
    if (buildRemoveBtn) buildRemoveBtn.addEventListener('click', () => {
      AudioSys.click();
      buildRemoveMode = !buildRemoveMode;
      buildRemoveBtn.classList.toggle('active', buildRemoveMode);
      renderBuildPalette();
    });
    document.getElementById('closeBagBtn').addEventListener('click', () => { AudioSys.click(); document.getElementById('bagModal').classList.add('hidden'); });
    document.getElementById('bagModal').addEventListener('click', e => { if (e.target.id === 'bagModal') document.getElementById('bagModal').classList.add('hidden'); });
    document.getElementById('muteBtn').addEventListener('click', () => {
      const next = saveSettings({ ...gameSettings, muted: !AudioSys.muted });
      applyGameSettings(next);
      window.dispatchEvent(new CustomEvent(SETTINGS_SYNC_EVENT, { detail: next }));
    });
    const adminHudBtn = document.getElementById('adminHudBtn');
    if (adminHudBtn) {
      adminHudBtn.addEventListener('click', () => {
        AudioSys.click();
        window.dispatchEvent(new CustomEvent('wildbound:admin-open'));
      });
    }
    window.addEventListener('wildbound:role-changed', (e: any) => {
      const role = e && e.detail ? e.detail.role : 'player';
      const btn = document.getElementById('adminHudBtn');
      if (btn) btn.classList.toggle('hidden', role !== 'admin' && role !== 'mod');
    });
    const openProfileEditor = () => {
      AudioSys.click();
      ['craftModal', 'mapModal', 'bagModal', 'marketModal', 'cookModal'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
      });
      const currentProf = normalizeProfile({
        name: player ? player.name : safeGetItem('wildbound_name') || '',
        hero: selectedHero,
        personality: player ? player.personality : 'brave',
        bio: player ? player.bio : '',
      }, selectedHero);
      window.dispatchEvent(new CustomEvent(PROFILE_OPEN_EVENT, { detail: currentProf }));
    };
    const hudProfileCard = document.getElementById('hudProfileCard');
    if (hudProfileCard) {
      hudProfileCard.addEventListener('click', openProfileEditor);
      hudProfileCard.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProfileEditor(); }
      });
    }
    const loginEditProfileBtn = document.getElementById('loginEditProfileBtn');
    if (loginEditProfileBtn) loginEditProfileBtn.addEventListener('click', openProfileEditor);
    window.addEventListener(PROFILE_UPDATED_EVENT, (e: any) => {
      const next = normalizeProfile(e && e.detail ? e.detail : null, selectedHero);
      if (player) {
        player.name = next.name;
        player.personality = next.personality;
        player.bio = next.bio;
      }
      selectedHero = next.hero;
      safeSetItem('wildbound_name', next.name);
      safeSetItem('wildbound_hero', selectedHero);
      safeWriteJson('wildbound_profile', next);
      const nameInputEl = document.getElementById('playerNameInput');
      if (nameInputEl) nameInputEl.value = next.name;
      setHeroModel(selectedHero);
      applyHeroCardUI();
      updateHUD();
      if (gameMode === 'playing') {
        saveGame(true);
        sendNetwork('profile_update', { name: next.name, hero: selectedHero });
        addFloatMsg(player.x, 2.5, player.z, `Profile updated · ${next.name} (${findPersonalityDef(next.personality).label})`, '#e3b959');
      }
    });
    const settingsBtn = document.getElementById('settingsBtn');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => {
        AudioSys.click();
        ['craftModal', 'mapModal', 'bagModal', 'marketModal', 'cookModal'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.classList.add('hidden');
        });
        window.dispatchEvent(new CustomEvent(PROFILE_SYNC_EVENT, {
          detail: normalizeProfile({
            name: player ? player.name : safeGetItem('wildbound_name') || '',
            hero: selectedHero,
            personality: player ? player.personality : 'brave',
            bio: player ? player.bio : '',
          }, selectedHero),
        }));
        window.dispatchEvent(new CustomEvent(SETTINGS_OPEN_EVENT));
      });
    }
    document.getElementById('logoutBtn').addEventListener('click', () => {
      AudioSys.click();
      saveGame(true); // never lose progress on logout
      const tok = getSessionToken();
      if (tok) sendWsRaw('auth_logout', { sessionToken: tok });
      setTimeout(() => {
        closeNetwork();
        AudioSys.clearTimers();
        safeRemoveItem('wildbound_session');
        safeRemoveItem(RBAC_SESSION_KEY);
        location.reload();
      }, 120);
    });
    document.getElementById('camResetBtn').addEventListener('click', () => {
      if (gameMode === 'playing') cycleCameraPOV();
      else { camTargetYaw = 0; camPitch = 0.52; camDist = 11.5; AudioSys.click(); }
    });
    document.getElementById('endContinueBtn').addEventListener('click', () => { AudioSys.click(); endlessMode = true; document.getElementById('endModal').classList.add('hidden'); gameMode = 'playing'; });
    document.getElementById('endRestartBtn').addEventListener('click', () => {
      if (isRespawning) { respawnPlayer(); return; }
      AudioSys.click();
      initWorld();
      gameMode = 'playing';
      showStory(1);
      startTutorial(false);
    });
    document.getElementById('tutorialSkipBtn').addEventListener('mousedown', () => { AudioSys.click(); finishTutorial(false); });
    document.getElementById('tutorialSkipBtn').addEventListener('click', () => { AudioSys.click(); finishTutorial(false); });

    // Map open/close
    document.getElementById('mapBtn').addEventListener('click', () => { AudioSys.click(); toggleMap(); });
    document.getElementById('closeMapBtn').addEventListener('click', () => { AudioSys.click(); document.getElementById('mapModal').classList.add('hidden'); });
    document.getElementById('minimap').addEventListener('click', () => { if (document.getElementById('mapModal').classList.contains('hidden')) toggleMap(); });
    document.getElementById('mapModal').addEventListener('click', e => { if (e.target.id === 'mapModal') document.getElementById('mapModal').classList.add('hidden'); });

    // Account + server UI on the login card
    const playerNameInputEl = document.getElementById('playerNameInput');
    if (playerNameInputEl) playerNameInputEl.addEventListener('input', () => refreshSaveInfo());
    document.getElementById('accModeSignIn').addEventListener('click', () => { accountMode = 'signin'; refreshAccountUI(); });
    document.getElementById('accModeCreate').addEventListener('click', () => { accountMode = 'create'; refreshAccountUI(); });
    document.getElementById('accountActionBtn').addEventListener('click', submitAccount);
    const togglePassBtn = document.getElementById('togglePassBtn');
    if (togglePassBtn) {
      togglePassBtn.addEventListener('click', () => {
        const input = document.getElementById('accountPassInput');
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        togglePassBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        togglePassBtn.setAttribute('title', show ? 'Hide password' : 'Show password');
        const eyeShow = document.getElementById('iconEyeShow');
        const eyeHide = document.getElementById('iconEyeHide');
        if (eyeShow) eyeShow.classList.toggle('hidden', show);
        if (eyeHide) eyeHide.classList.toggle('hidden', !show);
      });
    }
    const forgotPassBtn = document.getElementById('forgotPassBtn');
    if (forgotPassBtn) {
      forgotPassBtn.addEventListener('click', () => {
        accountMode = accountMode === 'reset' ? 'signin' : 'reset';
        const msg = document.getElementById('accountMsg');
        if (msg) msg.textContent = accountMode === 'reset' ? 'Enter your username and a new password to reset this local account.' : '';
        refreshAccountUI();
      });
    }
    document.getElementById('accountPassInput').addEventListener('keydown', e => { if (e.key === 'Enter') submitAccount(); });
    document.getElementById('accountNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') submitAccount(); });
    document.getElementById('signOutBtn').addEventListener('click', () => {
      const tok = getSessionToken();
      if (tok) sendWsRaw('auth_logout', { sessionToken: tok });
      safeRemoveItem('wildbound_session');
      safeRemoveItem(RBAC_SESSION_KEY);
      network.sessionAuthed = false;
      cloudSaveCache = null;
      cloudSaveLoaded = false;
      cloudSaveLoadedSlot = '';
      setSyncState('local');
      window.dispatchEvent(new CustomEvent('wildbound:role-changed', { detail: { username: '', role: 'player' } }));
      AudioSys.click();
      refreshAccountUI();
    });
    document.querySelectorAll('[data-server]').forEach(btn => {
      btn.addEventListener('click', () => {
        AudioSys.init(); AudioSys.click();
        selectedServer = btn.dataset.server;
        safeSetItem('wildbound_server', selectedServer);
        refreshAccountUI();
      });
    });
    document.getElementById('roomCodeInput').addEventListener('input', e => {
      roomCode = e.target.value.toLowerCase().trim().replace(/\s+/g, '-');
      safeSetItem('wildbound_room', roomCode);
      updateStartButton();
    });
    document.getElementById('chatInput').addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); submitChat(); }
    });
    document.getElementById('chatInput').addEventListener('mousedown', e => e.stopPropagation());
    document.getElementById('dailyGoalsToggle').addEventListener('click', () => {
      const list = document.getElementById('dailyGoalsList');
      list.classList.toggle('hidden');
      if (!list.classList.contains('hidden')) renderDailyGoals();
    });
    const questCardEl = document.getElementById('questCard');
    const questCollapseBtn = document.getElementById('questCollapseBtn');
    const applyQuestCollapsed = (collapsed) => {
      if (questCardEl) questCardEl.classList.toggle('collapsed', !!collapsed);
      if (questCollapseBtn) {
        questCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
        questCollapseBtn.title = collapsed ? 'Expand quest tracker' : 'Minimize quest tracker';
      }
    };
    applyQuestCollapsed(safeGetItem('wildbound_quest_collapsed') === '1');
    if (questCollapseBtn) {
      questCollapseBtn.addEventListener('click', () => {
        const next = !(questCardEl && questCardEl.classList.contains('collapsed'));
        applyQuestCollapsed(next);
        safeSetItem('wildbound_quest_collapsed', next ? '1' : '0');
        AudioSys.click();
      });
    }
    document.getElementById('marketBtn').addEventListener('click', () => { AudioSys.click(); toggleMarket(); });
    document.getElementById('closeCookBtn').addEventListener('click', () => { AudioSys.click(); document.getElementById('cookModal').classList.add('hidden'); });
    document.getElementById('cookModal').addEventListener('click', e => { if (e.target.id === 'cookModal') document.getElementById('cookModal').classList.add('hidden'); });
    document.getElementById('closeMarketBtn').addEventListener('click', () => { AudioSys.click(); document.getElementById('marketModal').classList.add('hidden'); });
    document.getElementById('marketModal').addEventListener('click', e => { if (e.target.id === 'marketModal') document.getElementById('marketModal').classList.add('hidden'); });

    // Save when leaving / hiding the tab; reconnect WS gently when returning
    window.addEventListener('beforeunload', () => { saveGame(); closeNetwork(); AudioSys.clearTimers(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveGame();
      else if (gameMode === 'playing' && !network.connected && !network.intentionalClose) connectNetwork();
    });

    refreshSaveInfo();
    renderBag();
    renderMarket();
    renderCook();

    // Boot
    buildStaticEnvironment();
    initWorld();
    applyHeroCardUI();
    requestAnimationFrame(loop);
  
