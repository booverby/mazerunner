import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildSmoothWalls } from './walls.js';
import { createEntities } from './entities.js';
import { createMonsters } from './monsters.js';
import { guideMaterials } from './skins.js';
import { createDecor } from './decor.js';
import { createSky, moonDirection } from './sky.js';
import { buildGround, buildMist, GROUND_STYLES } from './ground.js';
import { buildCeiling } from './ceiling.js';
import { createLamps } from './lamps.js';
import { createParticles } from './particles.js';
import { GRAPHICS } from './post.js';

const loader = new GLTFLoader();
const modelCache = new Map();

// Cached by URL so revisiting a level is instant; every caller gets its own clone.
export async function loadModel(url) {
  if (!modelCache.has(url)) {
    const loading = loader.loadAsync(url).then((gltf) => gltf.scene);
    loading.catch(() => modelCache.delete(url));
    modelCache.set(url, loading);
  }
  return (await modelCache.get(url)).clone();
}

// Scales a Blender model to fit one maze cell and rests it on the floor.
function fitToCell(model, cell, height) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const scale = Math.min(cell / size.x, height / size.y, cell / size.z);
  model.scale.multiplyScalar(scale);
  box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
  const holder = new THREE.Group();
  holder.add(model);
  return holder;
}

// Keeps a model at its own size (times scale), centred and on the floor, pushed offset metres towards its back (-Z).
function atScale(model, scale, offset) {
  model.scale.multiplyScalar(scale);
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z + offset;
  model.position.y -= box.min.y;
  return new THREE.Group().add(model);
}

// The highest point of the wall mesh in each cell, so a ceiling can rest exactly on the walls.
function topsOf(geometry, cell) {
  const tops = new Map();
  const at = geometry.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const key = `${Math.floor(at.getX(i) / cell)},${Math.floor(at.getZ(i) / cell)}`;
    tops.set(key, Math.max(tops.get(key) ?? 0, at.getY(i)));
  }
  return tops;
}

// Turns each hiding place so its back (-Z) faces a wall, the far end of a dead end when there is one.
function faceHidesToWalls(maze, cell, group) {
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const h of maze.hides) {
    const walls = sides.filter(([dx, dz]) => maze.isWall(h.x + dx, h.z + dz));
    if (!walls.length) continue;
    const [wx, wz] = walls.find(([dx, dz]) => !maze.isWall(h.x - dx, h.z - dz)) ?? walls[0];
    const prop = group.children.find((o) => o.position.x === (h.x + 0.5) * cell && o.position.z === (h.z + 0.5) * cell && o.position.y === 0);
    if (prop) prop.rotation.y = Math.atan2(-wx, -wz);
  }
}

// A soft sky-to-ground surrounding for glossy walls and floors to mirror.
function buildSurroundings(renderer, sky, ground, whiten = 0.5) {
  const maker = new THREE.PMREMGenerator(renderer);
  const room = new THREE.Scene();
  const ball = new THREE.SphereGeometry(10, 24, 16);
  const top = new THREE.Color(sky).lerp(new THREE.Color('#ffffff'), whiten);
  const low = new THREE.Color(ground);
  const colors = [];
  const at = ball.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const t = Math.min(1, Math.max(0, at.getY(i) / 10 * 0.5 + 0.5));
    const c = low.clone().lerp(top, t * t).multiplyScalar(t > 0.92 ? 2 : 1);
    colors.push(c.r, c.g, c.b);
  }
  ball.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  room.add(new THREE.Mesh(ball, paint));
  const target = maker.fromScene(room, 0.03);
  maker.dispose();
  ball.dispose();
  paint.dispose();
  return target;
}

export function wallStyle(config) {
  const hasModel = Boolean(config.models?.wall);
  const style = config.walls?.style ?? (hasModel ? 'model' : 'blocks');
  if (style === 'model' && hasModel) return 'model';
  return style === 'smooth' ? 'smooth' : 'blocks';
}

function tint(material) {
  material.color?.multiplyScalar(0.72);
  return material;
}

// Builds a level off-screen, then adds it to the scene. dispose() removes it and frees what it created.
// guideColor tints the exit's glow; setGuideColor() changes it later.
// dark: only what the player's light reaches is visible. monsterUrl: an uploaded monster model, used before the game's own.
// look.sky is either a plain colour or a sky section such as { "style": "night", ... }.
// look.ceiling roofs the level over (then there is no sky or sun); look.lamps adds torches or crystals, look.particles dust, snow and wisps.
export async function buildWorld(scene, maze, config, gameUrl, { guideColor = config.look.exit, dark = false, renderer = null, monsterUrl = null, graphics = GRAPHICS.medium } = {}) {
  const { cell, wallHeight } = config.size;
  const skyConfig = config.look.sky && typeof config.look.sky === 'object' ? config.look.sky : null;
  const ceilingConfig = config.look.ceiling && typeof config.look.ceiling === 'object' ? config.look.ceiling : null;
  const night = skyConfig?.style === 'night' && !ceilingConfig;
  const look = { ...config.look, sky: skyConfig ? (skyConfig.horizonColor ?? '#2a2550') : config.look.sky };
  const models = config.models ?? {};
  const walls = config.walls ?? {};
  const style = wallStyle(config);
  const hideScale = Number(models.hideScale) > 0 ? Number(models.hideScale) : null;
  const centerOf = (c) => new THREE.Vector3((c.x + 0.5) * cell, 0, (c.z + 0.5) * cell);
  const root = new THREE.Group();
  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };

  const [wallModel, exitModel, keyModel, doorModel, monsterModel, hideModel] = await Promise.all([
    style === 'model' ? loadModel(gameUrl + models.wall) : null,
    models.exit ? loadModel(gameUrl + models.exit) : null,
    models.key && maze.keys.length ? loadModel(gameUrl + models.key) : null,
    models.door && maze.doors.length ? loadModel(gameUrl + models.door) : null,
    maze.monsters.length && (monsterUrl || models.monster)
      ? loadModel(monsterUrl ?? gameUrl + models.monster).catch((error) => { console.warn('Could not load the monster model.', error); return null; })
      : null,
    models.hide && maze.hides.length
      ? loadModel(gameUrl + models.hide).catch((error) => { console.warn(`Hiding place model "${models.hide}" is missing, so the built-in one is used.`, error?.message ?? error); return null; })
      : null,
  ]);

  const dim = dark ? (look.darkLight ?? 0.03) : 1;
  const sun = night
    ? new THREE.DirectionalLight(skyConfig.moonLightColor ?? '#9fb0ff', skyConfig.moonLight ?? 0.6)
    : new THREE.DirectionalLight(look.sunColor ?? '#ffffff', dark || ceilingConfig ? 0 : (look.sunIntensity ?? 1.5));
  sun.position.set(3, 10, 5);
  root.add(new THREE.HemisphereLight(look.skyLight ?? '#ffffff', look.groundLight ?? '#444455', (look.lightIntensity ?? 2) * dim), sun, sun.target);
  const sky = night ? createSky(skyConfig, graphics) : null;
  if (sky) root.add(sky.group);
  // The moon (or the sun, when look.shadows is on) casts shadows; the shadow camera hugs the maze so they stay sharp.
  const shadows = !ceilingConfig && (night || look.shadows === true);
  const width = maze.width * cell, depth = maze.height * cell;
  const middle = new THREE.Vector3(width / 2, 0, depth / 2);
  const reach = Math.hypot(width, depth) / 2 + wallHeight * 2;
  sun.target.position.copy(middle);
  sun.position.copy(middle).addScaledVector(night ? moonDirection(skyConfig) : sun.position.clone().normalize(), reach);
  if (shadows) {
    sun.updateMatrixWorld();
    const view = new THREE.Matrix4().lookAt(sun.position, middle, new THREE.Vector3(0, 1, 0)).invert()
      .multiply(new THREE.Matrix4().makeTranslation(-sun.position.x, -sun.position.y, -sun.position.z));
    const box = new THREE.Box3();
    for (const x of [0, width]) for (const y of [0, wallHeight * 1.6]) for (const z of [0, depth]) box.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(view));
    Object.assign(sun.shadow.camera, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: Math.max(0.1, -box.max.z - 1), far: -box.min.z + 1 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
  }
  const setShadows = (preset) => {
    sun.castShadow = shadows && preset.shadows > 0;
    if (!sun.castShadow || sun.shadow.mapSize.x === preset.shadows) return;
    sun.shadow.mapSize.set(preset.shadows, preset.shadows);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  };

  // Under a ceiling the reflections mirror the ceiling's own colour, so they work in the dark too.
  const dim3 = (color) => new THREE.Color(color).multiplyScalar(look.reflectionLight ?? 0.3);
  const shine = renderer && look.reflections > 0 && (ceilingConfig || !dark)
    ? own(ceilingConfig ? buildSurroundings(renderer, dim3(ceilingConfig.color ?? look.floor), dim3(look.floor), 0) : buildSurroundings(renderer, look.sky, look.floor))
    : null;
  const mirror = (material) => {
    if (shine) Object.assign(material, { envMap: shine.texture, envMapIntensity: look.reflections });
    return material;
  };

  const lamps = await createLamps(maze, config, { load: (file) => loadModel(gameUrl + file), graphics });
  if (lamps) root.add(lamps.group);
  if (GROUND_STYLES.includes(look.ground?.style)) {
    const ground = own(buildGround(maze, cell, look.ground, graphics, lamps));
    if (look.ground.style !== 'path') mirror(ground.mesh.material);
    root.add(ground.mesh);
  } else {
    const floor = new THREE.Mesh(
      own(new THREE.PlaneGeometry(width, depth)),
      mirror(own(new THREE.MeshStandardMaterial({ color: look.floor, roughness: look.floorRoughness ?? 1, metalness: look.floorMetalness ?? 0 }))),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(width / 2, 0, depth / 2);
    root.add(floor);
  }
  const mist = look.mist > 0 ? own(buildMist(maze, cell, look.mist, look.mistColor, look.mistBrightness)) : null;
  if (mist) root.add(mist.mesh);

  // Moving walls get a darker tint of the wall colour so attentive players can spot them.
  const wallColor = walls.color ?? look.wall;
  const movingColor = walls.movingColor ?? new THREE.Color(wallColor).multiplyScalar(0.72).getStyle();
  let moverTemplate = null;
  let wallTops = null;
  if (style === 'model') {
    const template = fitToCell(wallModel, cell, wallHeight);
    for (const w of maze.walls) {
      const copy = template.clone();
      copy.position.copy(centerOf(w));
      root.add(copy);
    }
    moverTemplate = template.clone();
    moverTemplate.traverse((o) => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material) ? o.material.map((m) => tint(own(m.clone()))) : tint(own(o.material.clone()));
    });
  } else if (style === 'smooth') {
    if (maze.walls.length) {
      const mesh = buildSmoothWalls(maze, config.size, { ...walls, color: wallColor });
      wallTops = topsOf(mesh.geometry, cell);
      own(mesh.geometry);
      mirror(own(mesh.material));
      root.add(mesh);
    }
    if (maze.movers.length) {
      // A 3 x 3 grid whose only wall is the centre gives one free-standing rounded block.
      const single = { width: 3, height: 3, isWall: (x, z) => x === 1 && z === 1 };
      const block = buildSmoothWalls(single, config.size, { ...walls, color: movingColor });
      own(block.geometry);
      mirror(own(block.material));
      block.position.set(-1.5 * cell, 0, -1.5 * cell);
      moverTemplate = new THREE.Group().add(block);
    }
  } else {
    const material = (color) => {
      const opacity = walls.opacity ?? 1;
      return own(new THREE.MeshStandardMaterial({
        color, roughness: walls.roughness ?? 1, metalness: walls.metalness ?? 0, opacity, transparent: opacity < 1,
      }));
    };
    const box = own(new THREE.BoxGeometry(cell, wallHeight, cell).translate(0, wallHeight / 2, 0));
    if (maze.walls.length) {
      const blocks = own(new THREE.InstancedMesh(box, material(wallColor), maze.walls.length));
      const m = new THREE.Matrix4();
      maze.walls.forEach((w, i) => {
        const p = centerOf(w);
        blocks.setMatrixAt(i, m.makeTranslation(p.x, 0, p.z));
      });
      root.add(blocks);
    }
    moverTemplate = new THREE.Mesh(box, material(movingColor));
  }

  const ceiling = ceilingConfig ? own(buildCeiling(maze, config.size, ceilingConfig, {
    heightVariation: walls.heightVariation ?? 0, lamps, graphics, wallTop: wallTops ? (x, z) => wallTops.get(`${x},${z}`) : null,
  })) : null;
  if (ceiling) root.add(ceiling.group);

  let exit;
  let guideMats;
  if (exitModel) {
    exit = fitToCell(exitModel, cell * 0.6, Math.min(config.size.exitHeight ?? wallHeight * 0.8, ceiling ? ceiling.base - 0.1 : Infinity));
    guideMats = guideMaterials(exit, own);
  } else {
    const gemMaterial = own(new THREE.MeshStandardMaterial({ color: look.exit, emissive: look.exit, emissiveIntensity: 0.6 }));
    const gem = new THREE.Mesh(own(new THREE.OctahedronGeometry(0.6)), gemMaterial);
    gem.position.y = 1.3;
    exit = new THREE.Group();
    exit.add(gem);
    guideMats = [gemMaterial];
  }
  exit.position.copy(centerOf(maze.exit));
  root.add(exit);
  const glow = new THREE.PointLight(look.exit, 30, cell * 3);
  glow.position.copy(centerOf(maze.exit)).setY(1.5);
  root.add(glow);
  const setGuideColor = (color) => {
    for (const m of guideMats) {
      m.color?.set(color);
      m.emissive.set(color);
    }
    glow.color.set(color);
  };
  setGuideColor(guideColor);

  const entities = createEntities(maze, config, {
    keyModel: keyModel && fitToCell(keyModel, 0.8, 0.8),
    doorModel: doorModel && fitToCell(doorModel, cell, wallHeight),
    moverTemplate,
  });
  root.add(entities.group);

  const monsters = createMonsters(maze, config, {
    solid: (x, z) => entities.blocksMonster(x, z),
    opaque: (x, z) => entities.blocks(x, z),
    monsterModel: monsterModel && fitToCell(monsterModel, cell * 0.5, 2.2),
    hideModel: hideModel && (hideScale ? atScale(hideModel, hideScale, models.hideOffset ?? 0) : fitToCell(hideModel, cell, wallHeight)),
  });
  if (hideModel && hideScale) faceHidesToWalls(maze, cell, monsters.group);
  entities.occupied = monsters.occupies;
  root.add(monsters.group);

  const decor = await createDecor(maze, config, {
    load: (file) => loadModel(gameUrl + file), graphics, ceiling, avoid: lamps ? lamps.spots.map((l) => `${l.cell.x},${l.cell.z}`) : [],
  });
  root.add(decor.group);
  const particles = createParticles(maze, config, { ceiling, lamps, graphics });
  if (particles) root.add(particles.group);

  if (shadows || lamps) {
    root.traverse((o) => {
      if (!o.isMesh && !o.isInstancedMesh) return;
      o.receiveShadow = true;
      if (!o.material?.transparent) o.castShadow = true;
    });
    if (sky) sky.group.traverse((o) => { o.castShadow = o.receiveShadow = false; });
    if (mist) mist.mesh.castShadow = mist.mesh.receiveShadow = false;
  }

  const background = new THREE.Color(dark ? (look.darkSky ?? '#020203') : look.sky);
  const fogColor = look.fogColor ? new THREE.Color(look.fogColor)
    : night ? new THREE.Color(skyConfig.fogColor ?? (dark ? '#06060e' : look.sky)) : background;
  if (ceiling) background.copy(fogColor);
  const fog = new THREE.Fog(fogColor, 1, dark ? (look.darkFogDistance ?? 34) : look.fogDistance);
  scene.add(root);
  scene.background = background;
  scene.fog = fog;

  const setGraphics = (preset) => {
    setShadows(preset);
    sky?.setGraphics(preset);
    decor.setGraphics(preset);
    lamps?.setGraphics(preset);
    ceiling?.setGraphics(preset);
    particles?.setGraphics(preset);
    if (mist) mist.mesh.visible = preset.mist;
  };
  setGraphics(graphics);

  return {
    exit,
    style,
    entities,
    monsters,
    setGuideColor,
    setGraphics,
    update(dt, camera, pixelRatio) {
      sky?.update(dt, camera, pixelRatio);
      mist?.update(dt);
      decor.update(dt, pixelRatio);
      lamps?.update(dt, camera, pixelRatio);
      particles?.update(dt, camera, pixelRatio);
    },
    dispose() {
      scene.remove(root);
      if (scene.background === background) scene.background = null;
      if (scene.fog === fog) scene.fog = null;
      root.traverse((o) => { if (o.isLight) o.dispose(); });
      entities.dispose();
      monsters.dispose();
      decor.dispose();
      lamps?.dispose();
      particles?.dispose();
      sky?.dispose();
      // Model clones share geometry and textures with the cache, so only what this level created is freed.
      for (const thing of owned) thing.dispose();
      owned.length = 0;
    },
  };
}
