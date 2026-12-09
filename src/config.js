export const APP = {
  name: 'ZeroBrick',
  version: '0.3.52',
  maps: {
    FlatGrass: { label: 'FlatGrass', texture: 'trava.jpg', preview: 'FlatGrass.jpg', fallback: 0x567d43, sky: 0x78a9d6 },
    FlatSand:  { label: 'FlatSand',  texture: 'send.jpg',  preview: 'FlatSand.jpg',  fallback: 0xb69a68, sky: 0xb7b3a0 },
    FlatSnow:  { label: 'FlatSnow',  texture: 'sneg.avif', preview: 'FlatSnow.jpg', fallback: 0xd9e2e0, sky: 0xa9c1c5 },
    Moon:      { label: 'Moon',      texture: 'MoonSurface.jpg',    preview: 'Moon.jpg',      fallback: 0x777b7b, sky: 0x424a52 }
  },
  assetRoot: './assets/',
  worldSize: 250,
  defaultSettings: {
    quality: 'medium', shadows: false, antialias: false, adaptiveResolution: true, crouchToggle: false, inventoryMode: 'with',
    limitObjects: true, objectLimit: 300,
    sound: true, volume: 65, showFPS: true, showStats: false, showCrosshair: true, fpsLimit:0,
    physicsOnSpawn: true, maxNexbots: 25, cameraDistance: 5.2, cameraSensitivity: 1.15, fov: 78,
    controlLayout: { inventory:{x:4,y:16}, blueprint:{x:96,y:38}, gravity:{x:96,y:72} },
    keyBindings: { moveForward:'KeyW', moveBackward:'KeyS', moveLeft:'KeyA', moveRight:'KeyD', jump:'Space', sprint:'ShiftLeft', crouch:'ControlLeft', interact:'KeyE', sit:'KeyF', spawn:'KeyI', pause:'Escape', blueprint:'Digit1', weapon:'Digit2', reload:'KeyR', hands:'Digit3', drop:'KeyQ' }
  }
};

// Только модели из пользовательских архивов. Встроенные процедурные пропы удалены.
export const PROP_LIBRARY = [
  { key:'Bocka', label:'Бочка', category:'Улица', icon:'🛢', texture:'bocka.jpg', textureRepeat:.34, scale:.94, mass:12 },
  { key:'Kanistra', label:'Канистра', category:'Улица', icon:'⛽', texture:'zelplastik.jpg', scale:0.70, mass:4 },
  { key:'Doska', label:'Доска', category:'Стройка', icon:'▱', forceTexture:true, boxProjectUV:true, texture:'Doaka.jpg', scale:1.7, mass:2 },
  { key:'protochel', label:'Манекен', category:'Персонажи', icon:'♟', forceTexture:true, boxProjectUV:true, texture:'derevo.jpg', scale:1.62, mass:30 },
  { key:'Kamen1', label:'Камень A', category:'Природа', icon:'🪨', texture:'kamen.jpg', scale:1.85, mass:48 },
  { key:'Kamen2', label:'Камень B', category:'Природа', icon:'💎', texture:'kamen.jpg', scale:1.45, mass:30 },
  { key:'Kamen3', label:'Камень C', category:'Природа', icon:'🗿', texture:'kamen.jpg', scale:1.9, mass:52 },
  { key:'Kamen4', label:'Камень D', category:'Природа', icon:'🪵', texture:'kamen.jpg', scale:1.8, mass:45 },
  { key:'Znak', label:'Дорожный знак', category:'Улица', icon:'⚠', scale:1.7, mass:16 },
  { key:'kirpich', label:'Кирпич', category:'Стройка', icon:'🧱', forceTexture:true, boxProjectUV:true, texture:'kirpich.jpg', scale:0.72, mass:3 },
  { key:'kvadroIshik', label:'Ящик деревянный', category:'Дом', icon:'📦', texture:'8640003215_50cc68f8cf_b.jpg', textureRepeat:1.15, forcePlanarUV:true, scale:1.1, mass:10 },
  { key:'MeshokCementa', label:'Мешок цемента', category:'Стройка', icon:'🛍', forceTexture:true, boxProjectUV:true, texture:'meshok.png', scale:1.58, mass:24 },
  { key:'palkaraz', label:'Деревянный столб', category:'Стройка', icon:'┃', texture:'derevo.jpg', scale:1.6, mass:13 },
  { key:'podon', label:'Поддон', category:'Стройка', icon:'▦', forceTexture:true, boxProjectUV:true, texture:'Doski.jpg', scale:2.12, mass:15 },
  { key:'Slab', label:'Плита бетонная', category:'Стройка', icon:'◼', modelFile:'plita.glb', texture:'Beton.jpg', forceTexture:true, scale:2.65, mass:54 },
  { key:'Stena', label:'Стена бетонная', category:'Стройка', icon:'▤', modelFile:'stena.glb', texture:'Beton.jpg', forceTexture:true, scale:3.2, mass:120 },
  { key:'SlabWood', label:'Плита деревянная', category:'Стройка', icon:'🪚', modelFile:'plita.glb', texture:'Doski.jpg', forceTexture:true, scale:2.65, mass:54 },
  { key:'SlabMetal', label:'Плита металлическая', category:'Стройка', icon:'▰', modelFile:'plita.glb', texture:'maetal3.avif', forceTexture:true, scale:2.65, mass:54 },
  { key:'StenaWood', label:'Стена деревянная', category:'Стройка', icon:'▨', modelFile:'stena.glb', texture:'derevo.jpg', forceTexture:true, scale:3.2, mass:120 },
  { key:'StenaRedWood', label:'Стена красное дерево', category:'Стройка', icon:'▧', modelFile:'stena.glb', texture:'krasnderevo.jpg', forceTexture:true, scale:3.2, mass:120 },
  { key:'StenaMetal', label:'Стена металлическая', category:'Стройка', icon:'▩', modelFile:'stena.glb', texture:'Metal2.jpg', forceTexture:true, scale:3.2, mass:120 },
  { key:'pokriska', label:'Покрышка', category:'Улица', icon:'◉', texture:'shuna.jpg', scale:1.55, mass:8 },
  { key:'StylGorizont', label:'Стул деревянный', category:'Мебель', icon:'🪑', forceTexture:true, boxProjectUV:true, texture:'derevo.jpg', scale:1.45, mass:8, seat:true, seatType:'chair', seatTopRatio:.476 },
  { key:'Vedro', label:'Ведро', category:'Улица', icon:'🪣', forceTexture:true, boxProjectUV:true, texture:'metal4.jpg', scale:1.05, mass:2 },
  { key:'zagrasdienei', label:'Деревянное заграждение', category:'Улица', icon:'╫', forceTexture:true, boxProjectUV:true, texture:'derevo.jpg', scale:1.9, mass:35 },
  { key:'WoodStool', label:'Табурет деревянный', category:'Мебель', icon:'▣', special:'stool', forceTexture:true, boxProjectUV:true, texture:'derevo.jpg', scale:.85, mass:5, seat:true, seatType:'stool', seatTopRatio:1.0 },
  { key:'SpawnPoint', label:'Место спавна', category:'Разное', icon:'◎', special:'spawnpoint', scale:1, mass:0 },
  // Пользовательские модели из zipka.zip. Все электрические устройства создаются через чертёж.
  { key:'LogicEngine', label:'Двигатель', category:'Электрика', icon:'⚙', modelFile:'kvadroIshik.glb', texture:'maetal3.avif', forceTexture:true, boxProjectUV:true, textureRepeat:1.0, scale:.38, mass:4, friction:.72, logicDeviceType:'engine' },
  { key:'LogicButton', label:'Кнопка', category:'Электрика', icon:'🔘', special:'logicButton', scale:.78, mass:1.2, friction:.72, logicDeviceType:'button' },
  { key:'LogicTimer', label:'Таймер', category:'Электрика', icon:'⏱', modelFile:'nazalka.glb', texture:'serui.avif', scale:.46, mass:1.5, friction:.72, logicDeviceType:'timer' },
  { key:'LogicTrigger', label:'Триггер', category:'Электрика', icon:'⌁', modelFile:'nazalka.glb', texture:'serui.avif', scale:.25, mass:.8, friction:.72, logicDeviceType:'trigger' },
  { key:'LogicRotator', label:'Ротатор', category:'Электрика', icon:'⟳', modelFile:'kvadroIshik.glb', texture:'metal4.jpg', forceTexture:true, boxProjectUV:true, textureRepeat:1.0, scale:.36, mass:3, friction:.72, logicDeviceType:'rotator' },
  { key:'LogicSpawner', label:'Спавнер', category:'Электрика', icon:'▣', modelFile:'kvadroIshik.glb', texture:'spawner_console.jpg', scale:.22, mass:2.4, friction:.72 },
  { key:'TextSign', label:'Табличка', category:'Дом', icon:'🪧', modelFile:'tablicka.glb', texture:'serui.avif', forceTexture:true, boxProjectUV:true, scale:1.8, mass:2.4, friction:.72, logicDeviceType:'sign' },
  { key:'Door', label:'Дверь', category:'Стройка', icon:'🚪', modelFile:'dver.glb', texture:'derevo.jpg', forceTexture:true, boxProjectUV:true, textureRepeat:.9, scale:1.9, mass:38 },
  { key:'GarageDoor', label:'Ворота гаража', category:'Стройка', icon:'▤', modelFile:'garagdver.glb', texture:'dverigarag.jpg', scale:1.9, mass:45 },
  { key:'GarageOpening', label:'Гаражный проём', category:'Стройка', icon:'▥', modelFile:'garagproem.glb', scale:2.22, mass:55 },
  { key:'Stena2', label:'Стена 2', category:'Стройка', icon:'▨', format:'fbx', path:'models/stena2.fbx', texture:'Beton.jpg', forceTexture:true, boxProjectUV:true, scale:2.0, mass:52 },
  { key:'Beam', label:'Балка', category:'Стройка', icon:'━', modelFile:'balka.glb', texture:'derevo.jpg', scale:1.35, mass:8 },
  { key:'TableNew', label:'Стол', category:'Мебель', icon:'▤', modelFile:'stol.glb', texture:'derevo.jpg', scale:1.75, mass:22 },
  { key:'FootballMachine', label:'Футбольный мяч', category:'Разное', icon:'⚽', modelFile:'futbolmah.glb', texture:'fytbolmah_tile.jpg', textureRepeat:1, forceTexture:true, scale:.52, mass:.43, friction:.32, restitution:.28, colliderShape:'sphere' },
  { key:'Matras', label:'Матрас', category:'Мебель', icon:'▱', modelFile:'matras.glb', texture:'matras.jpg', textureRepeat:3.2, forceTexture:true, boxProjectUV:true, scale:2.7, mass:12, friction:.86 },
  { key:'Tabletki', label:'Таблетки', category:'Медицина', icon:'✚', modelFile:'tabletki.glb', texture:'tabletki_label.jpg', textureRepeat:1, forceTexture:true, boxProjectUV:true, scale:.62, mass:.18, friction:.55, inventoryItemKey:'tabletki' },
  { key:'Kolbasa', label:'Колбаса', category:'Еда', icon:'▰', modelFile:'kolbasa.glb', texture:'kolbasa.webp', textureRepeat:1, forceTexture:true, boxProjectUV:true, scale:.9, mass:.22, friction:.45, inventoryItemKey:'kolbasa' },
  { key:'Betonblokbarikada', label:'Бетонная баррикада', category:'Стройка', icon:'▰', modelFile:'Betonblokbarikada.glb', scale:2.2, mass:95 },
  { key:'derevzabor', label:'Деревянный забор', category:'Улица', icon:'╫', modelFile:'derevzabor.glb', texture:'derevo.jpg', forceTexture:true, boxProjectUV:true, scale:2.5, mass:28 },
  { key:'jddoroga', label:'Железная дорога', category:'Стройка', icon:'═', modelFile:'jddoroga.glb', texture:'metal4.jpg', forceTexture:true, boxProjectUV:true, scale:2.4, mass:60 },
  { key:'lesnica', label:'Лестница', category:'Стройка', icon:'▥', modelFile:'lesnica.glb', texture:'derevo.jpg', forceTexture:true, boxProjectUV:true, scale:2.2, mass:18 },
  { key:'pramoygolnik', label:'Прямоугольный блок', category:'Стройка', icon:'▰', modelFile:'pramoygolnik.glb', texture:'Beton.jpg', forceTexture:true, boxProjectUV:true, scale:1.2, mass:16 },
  { key:'VintarPickup', label:'Винтарь · предмет', category:'Оружие', icon:'⌁', modelFile:'vintar.glb', scale:1.0, mass:3, inventoryItemKey:'vintar', hiddenFromProps:true },
  { key:'gravipistol', label:'Гравипушка · предмет', category:'Оружие', icon:'✧', modelFile:'gravipistol.glb', scale:.82, mass:4, inventoryItemKey:'gravipistol', hiddenFromProps:true }
];


// Equipment models are loaded by the avatar/weapon systems and never appear in the prop browser.
export const WEAPON_LIBRARY = [
  { key:'vintar', label:'Винтарь', path:'models/vintar.glb', modelFile:'vintar.glb', scale:1.05, mass:3 },
  { key:'chertesh', label:'Чертёж', path:'models/chertesh.glb', modelFile:'chertesh.glb', texture:'chertesh.jpg', scale:1.15, mass:.2 },
  { key:'gravipistol', label:'Гравипушка', path:'models/gravipistol.glb', modelFile:'gravipistol.glb', scale:.82, mass:4 }
];
