import * as THREE from 'three';
import { parseMaze } from './maze.js';
import { Player } from './player.js';
import { buildWorld, loadModel } from './world.js';
import { createAudio } from './audio.js';
import { createAdmin, createShared } from './admin.js';
import { createMusic } from './music.js';
import { createIntro } from './intro.js';
import { createMapPeek, drawMap, musicIntensity } from './abilities.js';
import { createLantern, readSkins } from './skins.js';
import { createMenu } from './menu.js';
import { createSettings, SETTING_RANGES } from './settings.js';
import { createProgress } from './progress.js';
import { createPost, detectGraphics, GRAPHICS, GRAPHICS_LEVELS } from './post.js';

const TEXT_DEFAULTS = {
  controls: 'W A S D to move, mouse to look\nShift to sprint, M for the map\nEsc to pause',
  howToPlay: 'How to play',
  howToPlayText: 'Move: W A S D or arrow keys\nLook: mouse (arrow keys also turn)\nSprint: hold Shift while the stamina bar lasts\nMap: M or Tab shows the maze for a few seconds\nPause: Esc or P\n\nPick up keys to open doors of the same colour\nMonsters only notice you when you move\nHide in bushes to shake them off\nReach the guide light before the time runs out\nYou can see over low walls, and so can the monsters',
  play: 'Play',
  settings: 'Settings',
  back: 'Back',
  paused: 'Paused',
  resume: 'Resume',
  restart: 'Restart level',
  quit: 'Quit to menu',
  win: 'You found the exit!',
  lose: 'Time is up',
  timeTaken: 'Time: {time} s',
  playAgain: 'Play again',
  fov: 'Field of view',
  mouseSensitivity: 'Mouse sensitivity',
  resetSettings: 'Reset to defaults',
  chooseLevel: 'Choose a level',
  locked: 'Locked',
  bestTime: 'Best: {time} s',
  nextLevel: 'Next level',
  allDone: 'You escaped every maze!',
  loading: 'Loading...',
  loadError: 'Could not load the level',
  needKey: 'You need the {key} key',
  gotKey: '{key} key picked up',
  lives: 'Lives: {lives}',
  hidden: 'Hidden',
  unseen: 'Unseen',
  spotted: 'Spotted!',
  caught: 'Caught!',
  lostLife: 'Ouch! {lives} lives left',
  stamina: 'Stamina',
  staminaEmpty: 'Out of breath',
  mapReady: 'Map ready (M)',
  mapWait: 'Map {time} s',
  mapOpen: 'Map open',
  mapLabel: 'Map of the maze',
  hurry: 'Hurry!',
  skins: 'Skins',
  selected: 'Selected',
  musicVolume: 'Music volume',
  soundVolume: 'Sound effects volume',
  chooseTheme: 'Choose a theme',
  admin: 'Admin',
  graphics: 'Graphics',
  graphicsLow: 'Low',
  graphicsMedium: 'Medium',
  graphicsHigh: 'High',
};
const FLASH_TIME = 0.5;
const TICK = 0.05;

// Sections a level may override; each is merged one level deep over the top-level section.
const LEVEL_SECTIONS = ['size', 'look', 'walls', 'rules', 'models', 'sounds', 'keys', 'monsters', 'hides', 'abilities', 'music', 'pedestal', 'decor'];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// A theme lays its own choices over each level: first for all levels, then for that one level.
const levelConfig = (config, level, theme = {}) => {
  const merged = { ...config };
  const layers = [level, theme, theme.levels?.[level.id] ?? {}];
  for (const name of LEVEL_SECTIONS) merged[name] = Object.assign({}, config[name], ...layers.map((layer) => layer[name]));
  merged.rules.movingWalls = Object.assign({}, config.rules?.movingWalls, ...layers.map((layer) => layer.rules?.movingWalls));
  for (const name of ['mapPeek', 'sprint']) merged.abilities[name] = Object.assign({}, config.abilities?.[name], ...layers.map((layer) => layer.abilities?.[name]));
  return merged;
};

// Old games only set sounds.music; it becomes the calm layer when no music section names any file.
const musicFiles = (cfg) => {
  const files = { calm: cfg.music.calm, tense: cfg.music.tense, danger: cfg.music.danger };
  if (!files.calm && !files.tense && !files.danger) files.calm = cfg.sounds.music;
  return files;
};

const hud = document.getElementById('hud');
const hudStatus = document.getElementById('hud-status');
const timer = document.getElementById('timer');
const timerValue = document.getElementById('timer-value');
const timerWord = document.getElementById('timer-word');
const urgentFx = document.getElementById('urgent-fx');
const hudKeys = document.getElementById('hud-keys');
const hudDanger = document.getElementById('hud-danger');
const hudHearts = document.getElementById('hud-hearts');
const hudLives = document.getElementById('hud-lives-text');
const hudStealth = document.getElementById('hud-stealth');
const vignette = document.getElementById('vignette');
const hideTint = document.getElementById('hide-tint');
const flash = document.getElementById('flash');
const hint = document.getElementById('hint');
const hudStamina = document.getElementById('hud-stamina');
const hudStaminaLabel = document.getElementById('hud-stamina-label');
const hudStaminaFill = document.getElementById('hud-stamina-fill');
const hudMap = document.getElementById('hud-map');
const mapCanvas = document.getElementById('map');
const HINT_TIME = 2;
const overlay = document.getElementById('overlay');
const menu = createMenu(overlay);
const clock = (seconds) => (seconds >= 60
  ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
  : seconds.toFixed(1));

async function start() {
  const gameName = new URLSearchParams(location.search).get('game') || 'default';
  const gameUrl = `./games/${gameName}/`;
  const config = await (await fetch(gameUrl + 'game.json')).json();
  document.title = config.title;
  const hasLevelList = Array.isArray(config.levels) && config.levels.length > 0;
  const levels = (hasLevelList ? config.levels : [{ id: 'main', name: config.title, maze: config.maze }])
    .map((level, i) => ({ ...level, id: String(level.id ?? i + 1), name: level.name ?? String(level.id ?? i + 1) }));
  const themes = (Array.isArray(config.themes) && config.themes.length ? config.themes : [{ id: 'classic', name: 'Classic' }])
    .map((theme, i) => ({ ...theme, id: String(theme.id ?? i + 1), name: theme.name ?? String(theme.id ?? i + 1) }));
  const shared = createShared(gameName);
  await shared.load();

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(SETTING_RANGES.fov.fallback, 1, 0.1, 500);
  const lantern = createLantern();
  // The camera joins the scene so the lantern's light, attached to it, lights the walls.
  camera.add(...lantern.lights);
  scene.add(camera);
  renderer.autoClear = false;
  const post = createPost(renderer, scene, camera);
  let graphics = GRAPHICS.medium;
  let graphicsLevel = -1;
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    post.setSize();
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    lantern.resize(camera.aspect);
  };
  addEventListener('resize', resize);
  resize();

  const player = new Player(camera, config.player);
  const sounds = createAudio();
  let music = null;
  let musicKey = null;
  let mapPeek = createMapPeek();
  const skins = readSkins(config);
  let skin = skins[0];
  const text = { ...TEXT_DEFAULTS, ...config.text };
  const fillTime = (template, seconds) => template.replace('{time}', seconds.toFixed(1));
  const progress = createProgress(gameName, levels.length);
  let world = null;
  let current = -1;
  let builtAs = null;
  let rules = {};
  let tickHeard = Infinity;
  const canvas = renderer.domElement;
  // Low, Medium or High: pixel ratio, post effects, shadows, mist and counts change at once.
  const applyGraphics = (level) => {
    const next = GRAPHICS[GRAPHICS_LEVELS[level]] ?? GRAPHICS.medium;
    const shadowsChanged = renderer.shadowMap.enabled !== next.shadows > 0;
    graphics = next;
    graphicsLevel = level;
    renderer.setPixelRatio(Math.min(devicePixelRatio, next.pixelRatio));
    renderer.shadowMap.enabled = next.shadows > 0;
    if (shadowsChanged) scene.traverse((o) => { for (const m of [o.material ?? []].flat()) m.needsUpdate = true; });
    post.setEnabled(next.post);
    resize();
    world?.setGraphics(next);
  };
  const autoGraphics = config.graphics?.default && config.graphics.default !== 'auto' ? config.graphics.default : detectGraphics(renderer);
  const playerDefaults = { ...config.player, graphics: Math.max(0, GRAPHICS_LEVELS.indexOf(autoGraphics)) };
  const settings = createSettings(gameName, playerDefaults, ({ fov, mouseSensitivity, musicVolume, soundVolume, graphics: level }) => {
    if (level !== graphicsLevel) applyGraphics(level);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    player.mouseSensitivity = mouseSensitivity;
    music?.setVolume(musicVolume / 100);
    sounds.setVolume(soundVolume / 100);
  });
  skin = skins.find((s) => s.id === settings.skin) ?? skins[0];
  // The Admin can lock one theme for everyone; otherwise each player's own choice counts.
  const themeLocked = () => themes.some((t) => t.id === shared.state.settings.themeLock);
  const theme = () => themes.find((t) => t.id === (themeLocked() ? shared.state.settings.themeLock : settings.theme)) ?? themes[0];
  const isDark = (t) => shared.state.settings.darkness?.[t.id] ?? Boolean(t.dark);
  const levelName = (level) => theme().levels?.[level.id]?.name ?? level.name;
  const uploaded = (kind, slot) => {
    const file = shared.state.uploads[`${kind}/${theme().id}/${slot}`];
    return file ? shared.url(file) : null;
  };

  // state: menu -> loading -> playing <-> paused -> won | lost
  const game = {
    state: 'menu', time: 0, player, maze: null, config, levelConfig: null, settings, progress,
    hidden: false, threat: 0, intensity: 0, skins: skins.map(({ id, name }) => ({ id, name })),
  };
  Object.defineProperties(game, {
    entities: { enumerable: true, get: () => world?.entities ?? null },
    monsters: { enumerable: true, get: () => world?.monsters.list ?? [] },
    lives: { enumerable: true, get: () => world?.monsters.lives ?? 0 },
    levels: {
      enumerable: true,
      get: () => levels.map((level, i) => ({
        id: level.id, name: level.name, unlocked: progress.isUnlocked(i), best: progress.best(level.id),
      })),
    },
    level: { enumerable: true, get: () => levels[current]?.id ?? null },
    stamina: { enumerable: true, get: () => player.stamina.fraction },
    sprinting: { enumerable: true, get: () => player.sprinting },
    mapVisible: { enumerable: true, get: () => mapPeek.visible },
    mapReady: { enumerable: true, get: () => mapPeek.ready },
    skin: { enumerable: true, get: () => skin.id },
    theme: { enumerable: true, get: () => theme().id },
    themes: { enumerable: true, get: () => themes.map(({ id, name }) => ({ id, name })) },
    dark: { enumerable: true, get: () => lantern.flashlight },
    soundOn: { enumerable: true, get: () => sounds.running },
    graphics: { enumerable: true, get: () => graphics.name },
    holes: { enumerable: true, get: () => (game.maze?.holes ?? []).map(({ x, z, axis }) => ({ x, z, axis })) },
    urgent: { enumerable: true, get: () => rules.timeLimit > 0 && rules.timeLimit - game.time <= rules.timeLimit * 0.2 },
  });
  Object.defineProperty(game, 'view', { value: { renderer, scene, camera } });
  window.game = game;

  // Some embedded browsers refuse mouse capture; arrow keys still turn the view.
  const lockMouse = () => canvas.requestPointerLock?.()?.catch?.(() => {});
  const unlockMouse = () => { if (document.pointerLockElement) document.exitPointerLock(); };
  let hadLock = false;
  let pausedAt = 0;
  let escapeBack = null;

  const setState = (state) => {
    game.state = state;
    player.keys.clear();
    sounds.setActive(state === 'playing');
  };
  const screen = (options) => {
    escapeBack = null;
    menu.show(options);
  };
  let hintLeft = 0;
  let shownKeys = null;
  let flashLeft = 0;
  let caught = false;
  const say = (message) => {
    hint.textContent = message;
    hintLeft = HINT_TIME;
  };
  const showHint = (template, key) => say(template.replace('{key}', key.name));
  // Held keys show as a colour swatch plus the colour name, so colour is never the only clue.
  const renderKeys = () => {
    const held = world.entities.held;
    if (held.join() === shownKeys) return;
    shownKeys = held.join();
    hudKeys.replaceChildren(...held.map((id) => {
      const { name, color } = world.entities.keyInfo(id);
      const item = document.createElement('span');
      item.className = 'hud-key';
      const swatch = document.createElement('span');
      swatch.className = 'hud-swatch';
      swatch.style.background = color;
      item.append(swatch, name);
      return item;
    }));
  };
  const onEntityEvent = (type, key) => {
    if (type === 'gotKey') { showHint(text.gotKey, key); sounds.play('key'); }
    else if (type === 'needKey') showHint(text.needKey, key);
    else if (type === 'doorOpen') sounds.play('door');
    else if (type === 'wallMove') sounds.play('wallMove');
  };
  const resetLevel = () => {
    player.reset();
    world?.entities.reset();
    world?.monsters.reset();
    hintLeft = 0;
    shownKeys = null;
    flashLeft = 0;
    caught = false;
    mapPeek.reset();
    Object.assign(game, { time: 0, hidden: false, threat: 0, intensity: 0 });
    tickHeard = Infinity;
    sounds.reset();
    music?.setIntensity(0);
  };
  const startPlaying = () => {
    intro.stopMusic();
    setState('playing');
    menu.hide();
    sounds.wake();
    music?.start();
    lockMouse();
  };

  const guideColor = () => skin.guideLight ?? game.levelConfig?.look?.exit ?? '#3aa0ff';
  let skinRequest = 0;
  game.setSkin = (id) => {
    const next = skins.find((s) => s.id === String(id));
    if (!next) return false;
    skin = next;
    settings.setSkin(next.id);
    world?.setGuideColor(guideColor());
    lantern.setSkin(next);
    const request = ++skinRequest;
    if (next.lantern.model) {
      loadModel(gameUrl + next.lantern.model)
        .then((model) => { if (request === skinRequest) lantern.setSkin(next, model); })
        .catch((error) => console.warn(`Could not load the lantern model "${next.lantern.model}".`, error));
    }
    return true;
  };
  game.setSkin(skin.id);
  game.setGraphics = (level) => {
    const index = typeof level === 'number' ? level : GRAPHICS_LEVELS.indexOf(String(level).toLowerCase());
    if (!GRAPHICS_LEVELS[index]) return false;
    settings.set('graphics', index);
    return true;
  };

  const horror = themes.find((t) => t.id === 'horror');
  const intro = createIntro({
    videoUrl: gameUrl + 'intro/intro.mp4',
    musicUrl: gameUrl + (horror?.music?.calm ?? config.music.calm),
  });
  const watchIntro = async ({ showMenu = true } = {}) => {
    await intro.play({ volume: settings.musicVolume / 100 });
    if (showMenu) showMainMenu();
  };

  const showMainMenu = () => screen({
    title: config.title,
    text: text.controls,
    buttons: [
      { label: text.play, onClick: () => game.play() },
      { label: text.howToPlay, onClick: showHowToPlay },
      { label: text.skins, onClick: () => showSkins(0) },
      { label: text.settings, onClick: () => openSettings(showMainMenu) },
      { label: 'Watch intro', onClick: () => watchIntro() },
      { label: text.admin, onClick: () => { escapeBack = admin.close; admin.open(); } },
    ],
  });
  // Rebuilds the level behind the menu when the theme or an Admin choice changed how it should look.
  const refreshBackdrop = async () => {
    await shared.load();
    if (game.state === 'menu' && current >= 0) await queueLevel(current).catch((error) => console.error(error));
  };
  const admin = createAdmin({
    root: overlay, shared, themes, levels, audio: sounds,
    onChange: () => { if (game.state === 'menu') queueLevel(Math.max(0, current)).catch((error) => console.error(error)); },
    onClose: () => showMainMenu(),
  });
  const showThemes = () => {
    screen({
      title: text.chooseTheme,
      buttons: [
        ...themes.map((t) => ({
          label: t.name,
          detail: isDark(t) ? 'Dark, with a flashlight' : '',
          onClick: async () => {
            settings.setTheme(t.id);
            showLevelSelect();
            await queueLevel(Math.max(0, current)).catch((error) => console.error(error));
          },
        })),
        { label: text.back, onClick: showMainMenu },
      ],
      focus: Math.max(0, themes.indexOf(theme())),
    });
    escapeBack = showMainMenu;
  };
  const showHowToPlay = () => {
    screen({ title: text.howToPlay, text: text.howToPlayText, buttons: [{ label: text.back, onClick: showMainMenu }] });
    escapeBack = showMainMenu;
  };
  // Choosing a skin applies it at once; the lantern and exit light behind the menu change with it.
  const showSkins = (focus) => {
    screen({
      title: text.skins,
      buttons: [
        ...skins.map((s, i) => ({
          label: s.name,
          detail: s.id === skin.id ? text.selected : '',
          pressed: s.id === skin.id,
          onClick: () => { game.setSkin(s.id); showSkins(i); },
        })),
        { label: text.back, onClick: showMainMenu },
      ],
      focus,
    });
    escapeBack = showMainMenu;
  };
  const showPauseMenu = () => screen({
    title: text.paused,
    buttons: [
      { label: text.resume, onClick: () => game.resume() },
      { label: text.restart, onClick: () => game.restart() },
      { label: text.settings, onClick: () => openSettings(showPauseMenu) },
      { label: text.quit, onClick: () => game.quit() },
    ],
  });
  const canChooseTheme = () => themes.length > 1 && !themeLocked();
  const showLevelSelect = () => {
    screen({
      title: text.chooseLevel,
      buttons: [
        ...levels.map((level, i) => {
          const unlocked = progress.isUnlocked(i);
          const best = progress.best(level.id);
          return {
            label: levelName(level),
            detail: !unlocked ? text.locked : best !== null ? fillTime(text.bestTime, best) : '',
            disabled: !unlocked,
            onClick: () => game.loadLevel(i),
          };
        }),
        { label: text.back, onClick: canChooseTheme() ? showThemes : showMainMenu },
      ],
      focus: progress.unlocked,
    });
    escapeBack = canChooseTheme() ? showThemes : showMainMenu;
  };
  const showResult = () => {
    const won = game.state === 'won';
    const isLast = current === levels.length - 1;
    const best = progress.best(levels[current].id);
    const lines = [fillTime(text.timeTaken, game.time)];
    if (won && best !== null) lines.push(fillTime(text.bestTime, best));
    screen({
      title: won ? (isLast && hasLevelList ? text.allDone : text.win) : caught ? text.caught : text.lose,
      text: lines.join('\n'),
      buttons: [
        ...(won && !isLast ? [{ label: text.nextLevel, onClick: () => game.loadLevel(current + 1) }] : []),
        { label: text.playAgain, onClick: () => game.restart() },
        { label: text.quit, onClick: () => game.quit() },
      ],
    });
  };

  function openSettings(back, focus = 0) {
    const slider = (name, format) => ({
      type: 'slider', label: text[name], ...SETTING_RANGES[name], value: settings[name], format,
      onInput: (value) => settings.set(name, value),
    });
    menu.show({
      title: text.settings,
      controls: [
        slider('fov', (v) => `${v}°`),
        slider('mouseSensitivity', (v) => `${v.toFixed(1)}x`),
        slider('musicVolume', (v) => `${v}%`),
        slider('soundVolume', (v) => `${v}%`),
        slider('graphics', (v) => [text.graphicsLow, text.graphicsMedium, text.graphicsHigh][v]),
      ],
      buttons: [
        { label: text.resetSettings, onClick: () => { settings.reset(); openSettings(back, 5); } },
        { label: text.back, onClick: back },
      ],
      focus,
    });
    escapeBack = back;
  }

  async function prepareLevel(index) {
    const level = levels[index];
    const active = theme();
    const dark = isDark(active);
    const levelCfg = levelConfig(config, level, active);
    const monsterUrl = uploaded('monster', level.id);
    const soundFiles = Object.fromEntries(Object.entries(levelCfg.sounds)
      .map(([slot, file]) => [slot, uploaded('sound', slot)
        ?? (Array.isArray(file) ? file.map((take) => gameUrl + take) : file ? gameUrl + file : null)]));
    const builtNow = JSON.stringify([index, active.id, dark, monsterUrl, soundFiles]);
    const sameWorld = builtNow === builtAs && world;
    const files = Object.fromEntries(Object.entries(musicFiles(levelCfg))
      .map(([layer, file]) => [layer, uploaded('music', layer) ?? (file ? gameUrl + file : null)]));
    if (JSON.stringify(files) !== musicKey) {
      const wasPlaying = game.state === 'playing' || game.state === 'paused';
      music?.dispose();
      musicKey = JSON.stringify(files);
      music = createMusic(files, { volume: settings.musicVolume / 100 });
      if (wasPlaying) music.start();
    }
    if (sameWorld) return;
    const response = await fetch(gameUrl + level.maze);
    if (!response.ok) throw new Error(`Could not load the maze file "${level.maze}".`);
    const maze = parseMaze(await response.text());
    const next = await buildWorld(scene, maze, levelCfg, gameUrl, {
      guideColor: skin.guideLight ?? levelCfg.look.exit, dark, renderer, monsterUrl, graphics,
    });
    world?.dispose();
    world = next;
    current = index;
    builtAs = builtNow;
    rules = levelCfg.rules;
    lantern.setFlashlight(dark);
    applyLook(levelCfg.look);
    sounds.load(soundFiles, { silly: Boolean(active.silly) });
    sounds.setVolume(settings.soundVolume / 100);
    mapPeek = createMapPeek(levelCfg.abilities.mapPeek);
    next.entities.onEvent = onEntityEvent;
    player.setLevel(maze, levelCfg, (x, z) => maze.isWall(x, z) || next.entities.blocks(x, z));
    Object.assign(game, { maze, levelConfig: levelCfg, time: 0 });
  }
  const TONE_MAPPING = { none: THREE.NoToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping };
  const applyLook = (look) => {
    renderer.toneMapping = TONE_MAPPING[look.toneMapping] ?? THREE.NeutralToneMapping;
    renderer.toneMappingExposure = look.exposure ?? 1;
    lantern.setBeam(look.flashlight);
    post.setLook(look);
  };
  // Loads run one after another so two quick requests can never build into the scene at the same time.
  let loadQueue = Promise.resolve();
  const queueLevel = (index) => (loadQueue = loadQueue.catch(() => {}).then(() => prepareLevel(index)));

  game.loadLevel = async (idOrIndex) => {
    const index = typeof idOrIndex === 'number' ? idOrIndex : levels.findIndex((l) => l.id === String(idOrIndex));
    if (!levels[index]) throw new Error(`There is no level "${idOrIndex}".`);
    if (index !== current) {
      setState('loading');
      unlockMouse();
      screen({ title: text.loading });
    }
    try {
      // Admin choices and uploads are fetched before every level, so changes reach players at once.
      await shared.load();
      await queueLevel(index);
    } catch (error) {
      console.error(error);
      setState('menu');
      screen({ title: text.loadError, text: error.message, buttons: [{ label: text.back, onClick: showMainMenu }] });
      return false;
    }
    resetLevel();
    startPlaying();
    return true;
  };
  game.toggleMap = () => game.state === 'playing' && mapPeek.toggle();
  game.play = () => (canChooseTheme() ? showThemes() : hasLevelList ? showLevelSelect() : game.loadLevel(0));
  game.setTheme = async (id) => {
    if (!themes.some((t) => t.id === String(id))) return false;
    settings.setTheme(String(id));
    if (current >= 0) await queueLevel(current);
    return true;
  };
  game.pause = () => {
    if (game.state !== 'playing') return;
    setState('paused');
    music?.pause();
    pausedAt = performance.now();
    unlockMouse();
    showPauseMenu();
  };
  game.resume = () => {
    if (game.state !== 'paused') return;
    music?.resume();
    startPlaying();
  };
  game.restart = () => {
    resetLevel();
    startPlaying();
  };
  game.quit = () => {
    setState('menu');
    music?.stop();
    unlockMouse();
    resetLevel();
    showMainMenu();
    refreshBackdrop();
  };
  // The monsters already went home and took the life; keys and doors stay as they are.
  const loseLife = () => {
    flashLeft = FLASH_TIME;
    sounds.play('hit');
    if (game.lives <= 0) {
      caught = true;
      finish('lost');
      return;
    }
    player.reset();
    game.hidden = false;
    say(text.lostLife.replace('{lives}', game.lives));
  };
  const finish = (state) => {
    setState(state);
    if (state === 'won') progress.complete(current, levels[current].id, game.time);
    music?.stop();
    sounds.play(state === 'won' ? 'win' : 'lose');
    unlockMouse();
    showResult();
  };

  canvas.addEventListener('click', () => { if (game.state === 'playing') lockMouse(); });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      hadLock = true;
      if (game.state !== 'playing') unlockMouse();
    } else if (hadLock) {
      hadLock = false;
      game.pause();
    }
  });
  addEventListener('keydown', (e) => {
    if (game.state !== 'playing' || (e.code !== 'KeyM' && e.code !== 'Tab')) return;
    // Tab would move focus out of the game.
    e.preventDefault();
    if (!e.repeat) mapPeek.toggle();
  });
  addEventListener('keydown', (e) => {
    if (e.repeat || (e.code !== 'Escape' && e.code !== 'KeyP')) return;
    if (escapeBack) {
      if (e.code === 'Escape') escapeBack();
    } else if (game.state === 'playing') {
      game.pause();
    } else if (game.state === 'paused' && performance.now() - pausedAt > 300) {
      // Some browsers also deliver the Escape that released the mouse; don't let it resume at once.
      game.resume();
    }
  });

  screen({ title: text.loading });
  // The intro runs over the loading screen on a first visit; the level keeps building behind it.
  const introKey = `mazerunner.introSeen.${gameName}`;
  let seenIntro = false;
  try { seenIntro = localStorage.getItem(introKey) === '1'; } catch {}
  const introDone = seenIntro ? null : watchIntro({ showMenu: false });
  try { localStorage.setItem(introKey, '1'); } catch {}
  // The furthest unlocked level is built behind the main menu; if it fails, Play still shows the error.
  await queueLevel(progress.unlocked).catch((error) => console.error(error));
  await introDone;
  showMainMenu();

  // One simulation tick, shared by the animation frame and game.step.
  const simulate = (dt) => {
    game.time += dt;
    player.update(dt);
    world.entities.update(dt, player);
    const at = player.currentCell();
    const hidden = world.monsters.isHide(at.x, at.z);
    if (hidden && !game.hidden) sounds.play('hide');
    game.hidden = hidden;
    const target = { x: player.x, z: player.z, moving: player.moved, hidden };
    sounds.setListener(player.x, player.settings.eyeHeight, player.z, player.yaw);
    for (const event of world.monsters.update(dt, target)) {
      const at = world.monsters.list[event.monster];
      if (event.type === 'spot') sounds.play('monsterSpot', { at });
      else if (event.type === 'swing') sounds.play('monsterSwing', { at });
      else if (event.type === 'step') sounds.play(event.state === 'chase' ? 'monsterRun' : 'monsterStep', { at: event, volume: event.state === 'chase' ? 1.3 : 0.9, rate: 0.9 + Math.random() * 0.2 });
      else if (event.type === 'hit') { loseLife(); break; }
    }
    game.threat = world.monsters.threat;
    const hunters = world.monsters.list.filter((m) => m.state === 'chase' || m.state === 'windup');
    sounds.update(dt, { breath: 1 - player.stamina.fraction, danger: world.monsters.danger, hunters });
    // In the last fifth of the time every second ticks; in the last ten seconds every half second.
    if (game.urgent) {
      const left = Math.max(0, rules.timeLimit - game.time);
      const beat = Math.ceil(left * (left <= 10 ? 2 : 1));
      if (beat < tickHeard) {
        tickHeard = beat;
        sounds.play('tick', { volume: left <= 10 ? 1 : 0.7, rate: left <= 10 ? 1.25 : 1 });
      }
    }
    mapPeek.update(dt);
    game.intensity = musicIntensity(game.time, rules.timeLimit, game.threat);
    music?.setIntensity(game.intensity);
    if (game.state !== 'playing') return;
    hintLeft = Math.max(0, hintLeft - dt);
    const { exit } = game.maze;
    if (at.x === exit.x && at.z === exit.z) finish('won');
    else if (rules.timeLimit > 0 && game.time >= rules.timeLimit) finish('lost');
  };
  const stealthWord = () => {
    if (game.hidden) return ['hidden', text.hidden];
    if (world.monsters.list.some((m) => m.state === 'chase' || m.state === 'windup')) return ['spotted', text.spotted];
    if (!player.moved) return ['unseen', text.unseen];
    return ['', ''];
  };
  let shownLives = null;
  const drawHud = (dt) => {
    flashLeft = Math.max(0, flashLeft - dt);
    const shown = rules.timeLimit > 0 ? Math.max(0, rules.timeLimit - game.time) : game.time;
    const hudShown = Boolean(world) && game.state !== 'menu' && game.state !== 'loading';
    const inLevel = hudShown && (game.state === 'playing' || game.state === 'paused');
    hud.classList.toggle('hidden', !hudShown);
    timer.classList.toggle('hidden', !hudShown);
    if (!hudShown) urgentFx.classList.remove('on');
    if (hudShown) {
      // The last 20 percent of the time: bigger, pulsing and with a word, so colour is not the only sign.
      const urgent = rules.timeLimit > 0 && shown <= rules.timeLimit * 0.2;
      hudStatus.textContent = levelName(levels[current]);
      timerValue.textContent = clock(shown);
      timerWord.textContent = urgent ? text.hurry : '';
      timer.classList.toggle('urgent', urgent && inLevel);
      urgentFx.classList.toggle('on', urgent && game.state === 'playing');
      const stamina = player.stamina;
      const showStamina = player.sprintEnabled && (stamina.fraction < 1 || player.sprinting);
      hudStamina.classList.toggle('hidden', !showStamina);
      if (showStamina) {
        hudStaminaLabel.textContent = stamina.exhausted ? text.staminaEmpty : text.stamina;
        hudStaminaFill.style.width = `${(stamina.fraction * 100).toFixed(1)}%`;
        hudStamina.classList.toggle('empty', stamina.exhausted);
      }
      hudMap.classList.toggle('hidden', !mapPeek.enabled);
      hudMap.textContent = mapPeek.visible ? text.mapOpen : mapPeek.ready ? text.mapReady
        : text.mapWait.replace('{time}', Math.ceil(mapPeek.wait));
      hudMap.dataset.ready = String(mapPeek.ready);
      renderKeys();
      const hasMonsters = game.maze.monsters.length > 0;
      hudDanger.classList.toggle('hidden', !hasMonsters);
      if (hasMonsters) {
        const { lives, maxLives } = world.monsters;
        if (`${lives}/${maxLives}` !== shownLives) {
          shownLives = `${lives}/${maxLives}`;
          hudHearts.textContent = '♥'.repeat(lives);
          hudHearts.dataset.lost = '♥'.repeat(maxLives - lives);
          hudLives.textContent = text.lives.replace('{lives}', game.lives);
        }
        const [state, word] = stealthWord();
        hudStealth.dataset.state = state;
        hudStealth.textContent = word;
      }
    }
    // While hunted the red edge throbs like a pulse.
    const danger = inLevel ? world.monsters.danger : 0;
    vignette.style.opacity = (danger * (0.82 + 0.18 * Math.sin(game.time * (7 + 9 * danger)))).toFixed(3);
    hideTint.style.opacity = inLevel && game.hidden ? '1' : '0';
    flash.style.opacity = (flashLeft / FLASH_TIME).toFixed(3);
    hint.classList.toggle('hidden', !(hintLeft > 0 && game.state === 'playing'));
    const mapShown = inLevel && game.state === 'playing' && mapPeek.visible;
    mapCanvas.classList.toggle('hidden', !mapShown);
    if (mapShown) drawMapOverlay();
  };
  const drawMapOverlay = () => {
    const { maze } = game;
    const scale = Math.min(Math.min(innerWidth * 0.92, 560) / maze.width, (innerHeight * 0.75) / maze.height);
    const width = Math.round(maze.width * scale);
    const height = Math.round(maze.height * scale);
    const ratio = Math.min(devicePixelRatio, 2);
    if (mapCanvas.width !== Math.round(width * ratio) || mapCanvas.height !== Math.round(height * ratio)) {
      Object.assign(mapCanvas, { width: Math.round(width * ratio), height: Math.round(height * ratio) });
      Object.assign(mapCanvas.style, { width: `${width}px`, height: `${height}px` });
    }
    const g = mapCanvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const { entities, monsters } = world;
    drawMap(g, width, height, {
      maze, cell: game.levelConfig.size.cell, keys: entities.keys, doors: entities.doors, movers: entities.movers,
      keyInfo: entities.keyInfo, hides: maze.hides, exitColor: guideColor(),
      player: { x: player.x, z: player.z, yaw: player.yaw },
      monsters: mapPeek.settings.showMonsters ? monsters.list : [],
    });
  };
  mapCanvas.setAttribute('aria-label', text.mapLabel);
  const tick = (dt) => {
    if (world) {
      world.exit.rotation.y += dt;
      world.update(dt, camera, renderer.getPixelRatio());
    }
    if (game.state === 'playing') simulate(dt);
    // A hunt shakes the view a little.
    const fear = game.state === 'playing' && !reducedMotion.matches ? world.monsters.danger : 0;
    if (fear > 0) {
      camera.rotation.z = Math.sin(game.time * 31) * 0.012 * fear;
      camera.position.y += Math.sin(game.time * 43) * 0.025 * fear;
    }
    lantern.update(dt, player, game.state === 'playing');
    drawHud(dt);
  };
  // For tests: advances the game like frames would, in steps no longer than a frame can be.
  game.step = (dt = 1 / 60) => {
    for (let left = dt; left > 1e-9 && game.state === 'playing'; left -= TICK) tick(Math.min(left, TICK));
    return game.state;
  };

  // For recording the intro video: stops the page's own drawing and draws one finished frame per call.
  game.film = {
    begin() { renderer.setAnimationLoop(null); },
    load: (id) => queueLevel(levels.findIndex((l) => l.id === id)),
    get world() { return world; },
    get lantern() { return lantern; },
    frame(dt) {
      world?.update(dt, camera, renderer.getPixelRatio());
      lantern.update(dt, player, false);
    },
    draw(dt) {
      post.render(dt);
      if (world) lantern.render(renderer);
    },
  };

  const frames = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(frames.getDelta(), TICK);
    tick(dt);
    post.render(dt);
    if (world) lantern.render(renderer);
  });
}

start().catch((error) => {
  console.error(error);
  menu.show({ title: 'Could not start the game', text: error.message });
});
