const CACHE='zerobrick-static-v59';
const CORE=[
  './','./index.html','./styles.css','./manifest.webmanifest',
  './src/main.js','./src/config.js','./src/core/App.js','./src/world/WorldManager.js',
  './src/player/InputController.js','./src/player/PlayerController.js','./src/player/MovementRules.js','./src/player/PlayerAvatar.js',
  './src/systems/PhysicsSystem.js','./src/systems/InventorySystem.js','./src/systems/ToolMath.js','./src/systems/ToolSystem.js','./src/systems/NexbotSystem.js','./src/systems/WorldLogicSystem.js','./src/systems/GravityToolSystem.js',
  './docs/LOGIC_DEVICES_RU.md','./docs/CHANGELOG_0.3.52_RU.md','./docs/TESTING_0.3.52_RU.md','./docs/CHANGELOG_0.3.51_RU.md','./docs/TESTING_0.3.51_RU.md','./docs/CHANGELOG_0.3.49_RU.md','./docs/TESTING_0.3.49_RU.md','./docs/CHANGELOG_0.3.46_RU.md','./docs/TESTING_0.3.46_RU.md','./docs/CHANGELOG_0.3.48_RU.md','./docs/TESTING_0.3.48_RU.md','./src/systems/SaveSystem.js','./src/systems/SoundSystem.js','./src/systems/WeaponSystem.js','./src/ui/UIManager.js',
  './icons/icon-192.png','./icons/icon-512.png','./icons/icon.svg','./icons/avatar.svg',
  './assets/maps/FlatGrass.jpg','./assets/maps/FlatSand.jpg','./assets/maps/FlatSnow.jpg','./assets/models/vintar.glb','./assets/models/Doska.glb','./assets/models/podon.glb','./assets/models/protochel.glb','./assets/models/zagrasdienei.glb','./assets/models/chertesh.glb',
  './assets/models/Kamen1.glb','./assets/models/Kamen2.glb','./assets/models/Kamen3.glb','./assets/models/Kamen4.glb','./assets/textures/kamen.jpg',
  './assets/textures/trava.jpg','./assets/textures/send.jpg','./assets/textures/sneg.avif','./assets/textures/bocka.jpg','./assets/textures/zelplastik.jpg',
  './assets/maps/Moon.jpg',
  './assets/models/stena.glb',
  './assets/models/kvadroIshik.glb','./assets/models/panelka.glb','./assets/models/nazalka.glb','./assets/models/tablicka.glb',
  './assets/models/dver.glb','./assets/models/stena2.fbx','./assets/models/garagdver.glb','./assets/models/garagproem.glb','./assets/models/balka.glb','./assets/models/stol.glb','./assets/models/futbolmah.glb',
  './assets/models/platforma.glb','./assets/models/plita.glb',
  './assets/textures/Beton.jpg','./assets/textures/metal4.jpg',
  './assets/textures/doski2.jpg',
  './assets/textures/Doski.jpg',
  './assets/textures/derevo.jpg',
  './assets/textures/krasnderevo.jpg',
  './assets/textures/Metal2.jpg',
  './assets/textures/maetal3.avif',
  './assets/textures/MoonSurface.jpg',
  './assets/textures/serui.avif','./assets/textures/spawner_console.jpg','./assets/textures/dverigarag.jpg','./assets/textures/fytbolmah.jpg',
  './assets/models/matras.glb','./assets/models/tabletki.glb','./assets/models/kolbasa.glb',
  './assets/models/Betonblokbarikada.glb','./assets/models/derevzabor.glb','./assets/models/jddoroga.glb','./assets/models/lesnica.glb','./assets/models/pramoygolnik.glb',
  './assets/textures/matras.jpg','./assets/textures/tabletki_label.jpg','./assets/textures/kolbasa.webp','./assets/textures/fytbolmah_tile.jpg'
];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||event.request.method!=='GET')return;
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{
    if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy));}
    return response;
  })));
});
