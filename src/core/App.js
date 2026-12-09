import * as THREE from 'three';
import { APP } from '../config.js';
import { WorldManager } from '../world/WorldManager.js';
import { InputController, DEFAULT_BINDINGS, shouldHandleWorldPointer } from '../player/InputController.js';
import { PlayerController } from '../player/PlayerController.js';
import { PlayerAvatar } from '../player/PlayerAvatar.js';
import { PhysicsSystem } from '../systems/PhysicsSystem.js';
import { ToolSystem } from '../systems/ToolSystem.js';
import { NexbotSystem } from '../systems/NexbotSystem.js';
import { SaveSystem } from '../systems/SaveSystem.js';
import { SoundSystem } from '../systems/SoundSystem.js';
import { UIManager } from '../ui/UIManager.js';
import { WeaponSystem } from '../systems/WeaponSystem.js';
import { WorldLogicSystem } from '../systems/WorldLogicSystem.js';
import { GravityToolSystem } from '../systems/GravityToolSystem.js';
import { InventorySystem } from '../systems/InventorySystem.js';

export class App {
  constructor() {
    this.root=document.getElementById('scene-root');
    this.saves=new SaveSystem();this.ui=new UIManager(this.saves);this.settings=this.ui.settings;this.inventory=new InventorySystem(this.saves);this.inventoryEnabled=this.settings.inventoryMode!=='without';this.inventoryRaycaster=new THREE.Raycaster();
    this.isCoarseInput=matchMedia('(pointer: coarse)').matches;
    this.antialiasApplied=!!this.settings.antialias;
    this.renderer=new THREE.WebGLRenderer({antialias:this.antialiasApplied,alpha:false,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(matchMedia('(pointer: coarse)').matches?1.35:1.0,window.devicePixelRatio||1));this.renderer.info.autoReset=true;
    this.renderer.setSize(window.innerWidth,window.innerHeight,false);
    this.renderer.autoClear=false;
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.0;
    this.renderer.shadowMap.enabled=false;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;this.renderer.shadowMap.autoUpdate=false;
    this.renderer.domElement.id='game-canvas';this.renderer.domElement.tabIndex=0;
    this.root.appendChild(this.renderer.domElement);
    this.camera=new THREE.PerspectiveCamera(75,window.innerWidth/window.innerHeight,.1,1000);
    this.camera.position.set(22,14,22);this.camera.lookAt(0,0,0);
    this.world=new WorldManager(this.renderer,this.camera,this.root);
    this.input=new InputController(this.renderer.domElement,this.ui);this.input.setBindings(this.settings.keyBindings||{});
    this.input.onBindingsChange=(action,code,bindings)=>{this.settings={...this.settings,keyBindings:bindings};this.ui.settings=this.settings;this.saves.saveSettings(this.settings);this.ui.setKeyBindings(bindings);this.ui.toast('Раскладка сохранена');};
    this.player=new PlayerController(this.camera,this.world,this.input);
    this.player.setFov(this.settings.fov||78);
    this.player.onHealthChange=(health,maxHealth)=>this.ui.setHealth(health,maxHealth);
    this.player.onStaminaChange=(stamina,maxStamina)=>this.ui.setStamina(stamina,maxStamina);
    this.ui.setStamina(this.player.stamina,this.player.maxStamina);
    this.player.onVoidRecovery=()=>this.ui.toast('Возвращён на безопасную поверхность');
    this.avatar=new PlayerAvatar(this.world,this.player,this.ui);
    this.physics=new PhysicsSystem(this.world,this.settings);this.audio=new SoundSystem(this.settings);
    this.tools=new ToolSystem(this.world,this.camera,this.player,this.ui);this.tools.canRepeatPlacement=()=>!this.settings.limitObjects||this.world.props.filter(p=>!p.userData?.ghost).length<this.settings.objectLimit;
    this.nexbots=new NexbotSystem(this.world,this.player,this.ui);this.logic=new WorldLogicSystem(this.world,this.player,this.nexbots,this.ui,()=>this.settings);this.weapon=new WeaponSystem(this.world,this.camera,this.player,this.avatar,this.nexbots,this.ui,this.audio);this.gravityTool=new GravityToolSystem(this.world,this.camera,this.player,this.avatar,this.ui);
    this.tools.onPlacementCommit=(object,key,config)=>{if(key==='LogicSpawner')this.configureSpawner(object,config.spawnConfig||{});else if(object.userData.logicDeviceType)this.logic.registerDevice(object,config||{});this.ui.setStats({objects:this.world.props.length,map:this.currentMap,nexbots:this.nexbots.items.length});this.audio.play('spawn');};
    this.currentMap='FlatGrass';this.paused=false;this.gameReady=false;this.fpsFrames=0;this.fpsSampleStart=performance.now();this.fps=0;this.frameTimeMs=0;this.lastFrame=performance.now();this.elapsed=0;this.spawnSelectionRequest=0;this.lastSeatCheck=0;this.adaptiveScale=1;this.adaptiveTimer=0;this.adaptiveFrames=0;this.lastQualityApply=0;this.lastWorldRender=0;this.lastRenderAt=0;
    document.addEventListener('visibilitychange',()=>{const t=performance.now();this.fpsFrames=0;this.fpsSampleStart=t;this.lastFrame=t;});
    this.bindCallbacks();this.bindWorldInputs();this.applySettings();this.registerServiceWorker();
    this.world.start('FlatGrass').then(()=>{
      if(!this.gameReady && ['main-menu','single-menu'].includes(this.ui.activeScreen))return this.addMenuProps();
    }).catch(console.error);
    this.animate=this.animate.bind(this);requestAnimationFrame(this.animate);
  }


  bindCallbacks(){
    this.ui.setCallbacks({
      onStartMap:(map,mode)=>this.startMap(map,mode),
      onLoadSave:(id)=>this.loadSave(id),
      onPause:()=>this.pause(),onResume:()=>this.resume(),onSave:()=>this.saveCurrent(),
      onRespawn:()=>this.respawnPlayer(),
      onReturnToMaps:()=>this.returnToMaps(),
      onSettingsChange:(s)=>this.updateSettings(s),
      onWorldSettings:(e)=>{this.world.setEnvironment(e);this.physics.setGravity(e.gravity);this.player.gravity=THREE.MathUtils.clamp(Number(e.gravity??9.81),0,30);},
      getEnvironment:()=>this.world.environment,
      onSpawnProp:(key,config)=>this.spawnProp(key,config),
      onPropPreview:(key)=>this.world.getModel(key),
      onAddNexbot:(data)=>this.nexbots.add(data),
      onCreateTrigger:(data)=>this.spawnProp('LogicTrigger',{logicConfig:data}),
      onCreateSpawner:(data)=>this.createSpawner(data),
      onWireStart:()=>{this.setToolMode();if(this.logic.beginWireMode())this.input.setPointerLockSuppressed(true);},
      onBlueprintAction:(action)=>this.tools.setBlueprintAction(action),
      onBlueprintCommit:(action)=>action==='group'?this.tools.commitGroup():this.tools.clearGroupSelection(),
      onEquipWeapon:()=>this.equipWeapon(),
      onEquipGravityPistol:()=>this.equipGravityPistol(),
      onInventoryAdd:(key,amount)=>this.addInventoryItem(key,amount),
      onInventorySelectWeapon:(key)=>this.selectInventoryWeapon(key),
      onInventoryQuickSlot:(index)=>this.useQuickSlot(index),
      onInventoryAssign:(index,key)=>this.assignInventoryQuickSlot(index,key),
      onInventoryOpenChange:(open)=>{
        if(open){if(this.gameReady&&!this.paused){this.player.active=false;this.input.setEnabled(false);}if(document.pointerLockElement)document.exitPointerLock?.();}
        else if(this.gameReady&&!this.paused&&!this.ui.isSpawnOpen()){this.player.active=true;this.input.setEnabled(true);if(!this.input.isTouchDevice()){try{const lock=this.renderer.domElement.requestPointerLock?.();lock?.catch?.(()=>{});}catch{}}}
      },
      onGravityMode:(mode)=>this.gravityTool.setMode(mode),
      onGravityDirection:(axis)=>this.gravityTool.setDirectionAxis(axis),
      onGravityRotation:(axis,angle)=>this.gravityTool.setRotation(axis,angle),
      onGravityPrimaryStart:()=>this.gravityTool.setPrimaryHeld(true),
      onGravityPrimaryStop:()=>this.gravityTool.setPrimaryHeld(false),
      onGravityPrimary:()=>this.gravityTool.primaryAction(),
      onGravitySecondary:()=>this.gravityTool.secondaryAction(),
      onGravityDistance:(delta)=>this.gravityTool.adjustDistance(delta),
      onGravityTuning:(push,impulse)=>this.gravityTool.setPowers(push,impulse),
      onEquipHands:()=>this.equipHands(),
      onResetBindings:()=>{this.input.setBindings(DEFAULT_BINDINGS);this.settings={...this.settings,keyBindings:this.input.getBindings()};this.ui.settings=this.settings;this.saves.saveSettings(this.settings);this.ui.setKeyBindings(this.settings.keyBindings);this.ui.toast('Раскладка сброшена');},
      onRebind:(action)=>this.input.startRebind(action),
      onToolMode:(mode)=>this.setToolMode(mode),
      onToolAction:(action)=>this.toolAction(action),
      onDuplicate:(action,axis)=>this.duplicateAction(action,axis),
      onResize:()=>this.resize(),
      onToggleSpawnMenu:()=>this.ui.setSpawnOpen(!this.ui.isSpawnOpen()),
      onSpawnOpenChange:(open)=>{if(open){if(document.pointerLockElement)document.exitPointerLock?.();}else if(!this.logic.wireMode&&this.gameReady&&!this.paused&&!this.input.isTouchDevice()){try{const lock=this.renderer.domElement.requestPointerLock?.();lock?.catch?.(()=>{});}catch{}}},
      onRotateObject:(axis,amount)=>this.tools.rotateHeld(axis,amount),
      onMoveHeldVertical:(amount)=>this.tools.moveHeldVertically(amount)
    });
    this.input.onMenu=()=>this.ui.setSpawnOpen(!this.ui.isSpawnOpen());
    this.input.onPause=()=>{if(this.tools.placementGhost||this.tools.placementRepeatSpec){this.tools.cancelPlacement();this.ui.toast('Размещение отменено');return;}if(this.logic.wireMode){this.logic.cancelWireMode();this.input.setPointerLockSuppressed(false);}else this.paused?this.resume():this.pause();};
    this.input.onUse=()=>this.useAction();
    this.input.onSit=()=>this.toggleSit();
    this.input.onConfirm=()=>this.tools.confirmDuplicate();
    this.input.onCancel=()=>{if(this.tools.placementGhost||this.tools.placementRepeatSpec)this.tools.cancelPlacement();else this.tools.cancelDuplicate();};
    this.input.onAxis=(axis)=>this.tools.setDuplicateAxis(axis);
    this.input.onFireStart=()=>this.weapon.setTrigger(true);
    this.input.onFireStop=()=>this.weapon.setTrigger(false);
    this.input.onAim=(value)=>this.weapon.setAiming(value);
    this.input.onAimToggle=()=>this.weapon.setAiming(!this.weapon.aiming);
    this.input.onReload=()=>this.weapon.reload();
    this.input.onEquipWeapon=()=>this.equipWeapon();
    this.input.onEquipHands=()=>this.equipHands();
    this.input.onBlueprint=()=>this.setToolMode('blueprint');
    this.input.onDrop=()=>{if(this.tools.held)this.tools.throwHeld();};
  }

  bindWorldInputs(){
    window.addEventListener('wheel',e=>{if(!this.ui.isGameActive())return;e.preventDefault();if(this.gravityTool.equipped)this.gravityTool.handleWheel(e.deltaY);else this.tools.handleWheel(e.deltaY);},{passive:false});
    const gameSurface=document.getElementById('game-screen');
    this.lastMouseButtonAt={0:0,1:0,2:0};
    const handleMouseAction=e=>{
      if(!this.ui.isGameActive()||!Number.isInteger(e.button))return;
      const touchGroupTap=e.pointerType==='touch'&&this.avatar?.activeItem==='blueprint'&&this.tools?.activeBlueprintAction==='group';
      if(e.pointerType==='touch'&&!touchGroupTap)return;
      const blocked='button,input,select,textarea,a,.overlay-panel,.modal-backdrop,#inventory-panel,.quick-access-bar,.tool-dock,.dup-controls,.weapon-inventory,.weapon-hud,.gravity-hud,.blueprint-modes-menu,.gravity-mode-menu,.health-widget,.joystick,.mobile-actions,.mobile-combat,#open-spawn-btn';
      if(e.target?.closest?.(blocked))return;
      const locked=document.pointerLockElement===this.renderer.domElement;
      const isWorldSurface=e.target===this.renderer.domElement||e.target===gameSurface||gameSurface.contains(e.target);
      if(!locked&&!isWorldSurface)return;
      if(this.input.captureMouseBinding(e.button)){e.preventDefault?.();return;}
      const now=performance.now();
      if(now-(this.lastMouseButtonAt[e.button]||0)<45)return;
      this.lastMouseButtonAt[e.button]=now;
      if(this.logic.wireMode){
        if(e.button===0){e.preventDefault?.();e.stopPropagation?.();this.logic.handleWirePointer(e,this.camera,this.renderer.domElement);if(!this.logic.wireMode){this.input.setPointerLockSuppressed(false);if(!this.input.isTouchDevice()){try{const lock=this.renderer.domElement.requestPointerLock?.();lock?.catch?.(()=>{});}catch{}}}}
        else if(e.button===2){e.preventDefault?.();this.logic.cancelWireMode();this.input.setPointerLockSuppressed(false);}
        return;
      }
      if(this.gravityTool.equipped){if(e.button===0){e.preventDefault?.();this.gravityTool.setPrimaryHeld(true);this.gravityTool.primaryAction();}else if(e.button===2){e.preventDefault?.();e.stopPropagation?.();this.gravityTool.secondaryAction();}return;}
      if(e.button===0&&this.weapon.equipped){e.preventDefault?.();this.weapon.setAiming(!this.weapon.aiming);return;}
      if(e.button===0&&this.avatar?.activeItem==='blueprint'){e.preventDefault?.();e.stopPropagation?.();this.tools.handlePointerAction(e,this.renderer.domElement);return;}
      if(e.button===0&&!this.weapon.equipped&&!this.gravityTool.equipped&&this.avatar?.activeItem==='hands'&&this.logic.interact(this.camera,e,this.renderer.domElement)){e.preventDefault?.();e.stopPropagation?.();return;}
      if(e.button===2&&this.weapon.equipped){e.preventDefault?.();e.stopPropagation?.();this.weapon.triggerHeld=false;this.weapon.shoot();return;}
      if(this.input.matchesMouseBinding('interact',e.button)){e.preventDefault?.();this.useAction();return;}
      if(e.button===2&&this.tools.held){e.preventDefault?.();this.tools.throwHeld();return;}
      if(e.button===0&&this.tools.ghost)this.tools.confirmDuplicate();
    };
    // Pointer Events are preferred; mousedown remains a fallback for browsers
    // that suppress pointer events under pointer lock. A short dedupe window avoids
    // firing twice when both event families are emitted for one physical click.
    if('PointerEvent' in window)document.addEventListener('pointerdown',handleMouseAction,true);
    const stopGravityBeam=()=>this.gravityTool?.setPrimaryHeld(false);
    document.addEventListener('pointerup',stopGravityBeam,true);document.addEventListener('pointercancel',stopGravityBeam,true);document.addEventListener('mouseup',stopGravityBeam,true);window.addEventListener('blur',stopGravityBeam);
    document.addEventListener('mousedown',e=>{if('PointerEvent' in window&&performance.now()-(this.lastMouseButtonAt[e.button]||0)<60)return;handleMouseAction(e);},true);
    document.addEventListener('contextmenu',e=>{if(this.ui.isGameActive()&&e.target?.closest?.('#game-screen'))e.preventDefault();},true);
  }

  async addMenuProps(){
    const isMenu=()=>!this.gameReady && ['main-menu','single-menu'].includes(this.ui.activeScreen);
    const menuProps=[['Bocka',-1,0,0],['Kamen2',2,0,-1],['Doska',1,0,2],['Kanistra',-2,0,1]];
    for(const [key,x,y,z] of menuProps){
      if(!isMenu())return;
      try{
        const object=await this.world.addProp(key,{x,y,z},{physicsEnabled:false});
        // A menu prop that finishes loading after the game starts must not block the spawn point.
        if(!isMenu())this.world.removeProp(object);
      }catch(e){console.warn('Menu prop failed',key,e);}
    }
  }

  async startMap(mapKey='FlatGrass',inventoryMode=this.settings.inventoryMode||'with'){
    this.inventoryEnabled=inventoryMode!=='without';if(!this.inventoryEnabled)this.ui.resetNoInventoryWeaponAccess?.();this.settings={...this.settings,inventoryMode:this.inventoryEnabled?'with':'without'};this.saves.saveSettings(this.settings);this.inventory.restore(this.saves.getInventory()||this.inventory.serialize());
    if(!['FlatGrass','FlatSand','FlatSnow','Moon'].includes(mapKey))mapKey='FlatGrass';
    this.stopPlayer();this.gravityTool.equip(false);this.nexbots.removeAll();this.logic.clear();this.currentMap=mapKey;this.ui.showGame(mapKey);this.ui.toast('Загрузка карты…');
    try{
      const worldStarted=await this.world.start(mapKey);
      if(!worldStarted)return;
      this.world.setSpawnPoint({x:0,z:12});
      this.weapon.reset();this.player.reset(this.world.getSpawnPoint());this.player.setCameraMode('first');this.player.setCameraDistance(this.settings.cameraDistance||5.2);this.player.setLookSensitivity(this.settings.cameraSensitivity||1.15);
      this.player.active=true;this.avatar.setVisible(true);this.avatar.setEmptyHands();this.ui.setCameraMode('first');this.ui.selectToolButton('hands-btn');this.ui.setToolName('Пустые руки');this.ui.setInventoryState(this.inventoryEnabled,this.inventory.getState());
      this.input.clear();this.input.setEnabled(true);this.paused=false;this.gameReady=true;
      this.player.updateCamera();this.resize();try{this.renderer.domElement.focus({preventScroll:true});}catch{this.renderer.domElement.focus?.();}
      this.tools.cancelDuplicate();this.tools.held=null;this.ui.setHeldState(false);this.tools.setMode('blueprint');this.ui.selectToolButton('hands-btn');this.ui.setToolName('Пустые руки');this.ui.setToolDockVisible(false);
      this.ui.setStats({objects:0,map:this.currentMap,nexbots:0});this.ui.toast(`${mapKey} готова`);
    }catch(error){
      console.error('Map load failed:',error);this.stopPlayer();this.ui.showSingle();this.ui.toast('Не удалось загрузить карту');
    }
  }

  async loadSave(id){
    const save=this.saves.get(id);if(!save)return;this.inventoryEnabled=(save.inventoryMode??this.settings.inventoryMode??'with')!=='without';this.settings={...this.settings,inventoryMode:this.inventoryEnabled?'with':'without'};if(save.inventory)this.inventory.restore(save.inventory);else this.inventory.restore(this.saves.getInventory());
    this.stopPlayer();this.gravityTool.equip(false);this.nexbots.removeAll();this.logic.clear();this.currentMap=save.mapKey;this.ui.showGame(this.currentMap);this.ui.toast('Загрузка сохранения…');
    const worldStarted=await this.world.start(this.currentMap);if(!worldStarted)return;
    await this.world.restoreObjects(save.objects||[]);await this.nexbots.restore((save.objects||[]).filter(o=>o.kind==='nexbot'));this.logic.restore(save.objects||[]);this.weapon.reset();this.tools.held=null;this.ui.setHeldState(false);this.tools.setMode('blueprint');this.ui.setToolDockVisible(false);this.ui.selectToolButton('hands-btn');
    this.world.setSpawnPoint(save.spawnPoint||{x:0,z:12});
    if(save.environment){this.world.setEnvironment(save.environment);this.physics.setGravity(save.environment.gravity??9.81);this.player.gravity=THREE.MathUtils.clamp(Number(save.environment.gravity??9.81),0,30);}
    if(save.player){const savedX=THREE.MathUtils.clamp(Number(save.player.x)||0,-this.world.worldHalf+2,this.world.worldHalf-2),savedZ=THREE.MathUtils.clamp(Number(save.player.z)||0,-this.world.worldHalf+2,this.world.worldHalf-2),rawY=Math.max(-3,Number(save.player.y)||0);const savedSupport=this.world.getGroundHeightAt(savedX,savedZ,this.player.radius,Infinity);const savedY=Math.max(savedSupport,rawY);const isOnSupport=rawY<=savedSupport+.45;this.player.position.set(savedX,isOnSupport?savedSupport:savedY,savedZ);this.player.velocityY=0;this.player.grounded=isOnSupport;this.player.fallPeakY=this.player.position.y;this.player.fallStartY=this.player.position.y;this.player.restoreHealth();this.player.yaw=save.player.yaw??0;this.player.pitch=save.player.pitch??0;this.player.setCameraMode('first');this.player.updateCamera();}else{this.player.reset(this.world.getSpawnPoint());this.player.setCameraMode('first');this.player.setCameraDistance(this.settings.cameraDistance||5.2);}
    this.player.setLookSensitivity(this.settings.cameraSensitivity||1.15);this.ui.setCameraMode('first');
    this.player.active=true;this.avatar.setVisible(true);this.avatar.setEmptyHands();this.ui.setInventoryState(this.inventoryEnabled,this.inventory.getState());this.ui.selectToolButton('hands-btn');this.ui.setToolName('Пустые руки');this.ui.setToolDockVisible(false);this.input.clear();this.input.setEnabled(true);this.paused=false;this.gameReady=true;this.player.updateCamera();this.resize();this.ui.setStats({objects:this.world.props.length,map:this.currentMap,nexbots:this.nexbots.items.length});this.ui.toast(`Загружено: ${save.name}`);
  }

  async spawnProp(key,placementOptions={}){
    if(!this.gameReady||this.paused)return null;
    if(key==='SpawnPoint'){
      const forward=this.player.getForward(new THREE.Vector3());
      const position=this.player.position.clone().addScaledVector(forward,4.5);
      position.y=this.world.getGroundHeightAt(position.x,position.z,.45,Infinity);
      this.world.setSpawnPoint(position);this.ui.toast('Место спавна установлено');return this.world.spawnMarker;
    }
    if(this.settings.limitObjects&&this.world.props.filter(p=>!p.userData?.ghost).length>=this.settings.objectLimit){this.ui.toast(`Лимит объектов: ${this.settings.objectLimit}`);return null;}
    const worldRequest=this.world.startRequest;
    const selectionRequest=++this.spawnSelectionRequest;
    const logicConfig=placementOptions?.logicConfig||placementOptions||{};
    try{
      await this.world.getModel(key);
      if(!this.gameReady||this.paused||worldRequest!==this.world.startRequest||selectionRequest!==this.spawnSelectionRequest)return null;
      this.gravityTool.equip(false);this.weapon.setEquipped(false);this.weapon.setTrigger(false);this.weapon.setAiming(false);
      this.setToolMode();
      const isLogic=['LogicEngine','LogicButton','LogicTimer','LogicTrigger','LogicRotator','LogicSpawner','TextSign'].includes(key);
      return await this.tools.beginPlacement(key,{physicsEnabled:isLogic?false:!!this.settings.physicsOnSpawn,logicConfig});
    }catch(error){console.error('Prop placement preparation failed:',error);this.ui.toast('Не удалось подготовить модель к размещению');return null;}
  }

  async createSpawner(config={}){
    if(!this.gameReady||this.paused)return null;
    if(this.settings.limitObjects&&this.world.props.length>=this.settings.objectLimit){this.ui.toast(`Лимит объектов: ${this.settings.objectLimit}`);return null;}
    const spawnConfig={
      type:config.type==='nexbot'?'nexbot':'prop',modelKey:config.modelKey||'kirpich',
      name:String(config.name||'Нексбот').slice(0,24),mode:['stand','wander','follow'].includes(config.mode)?config.mode:'stand',
      interval:THREE.MathUtils.clamp(Number(config.interval)||5,1,120),
      maxAlive:THREE.MathUtils.clamp(Math.floor(Number(config.maxAlive)||5),1,50),
      offset:THREE.MathUtils.clamp(Number(config.offset)||2.5,1,10),
      activation:['timer','signal','both'].includes(config.activation)?config.activation:'signal',hp:100,size:1
    };
    return this.spawnProp('LogicSpawner',{logicConfig:{spawnConfig}});
  }

  configureSpawner(object,config={}){
    if(!object)return null;
    const source=config.spawnConfig||config;
    object.userData.isSpawner=true;object.userData.spawnTimer=0;object.userData.signalPending=0;
    object.userData.spawnConfig={
      type:source.type==='nexbot'?'nexbot':'prop',modelKey:source.modelKey||'kirpich',
      name:String(source.name||'Нексбот').slice(0,24),mode:['stand','wander','follow'].includes(source.mode)?source.mode:'stand',
      interval:THREE.MathUtils.clamp(Number(source.interval)||5,1,120),
      maxAlive:THREE.MathUtils.clamp(Math.floor(Number(source.maxAlive)||5),1,50),
      offset:THREE.MathUtils.clamp(Number(source.offset)||2.5,1,10),
      activation:['timer','signal','both'].includes(source.activation)?source.activation:'signal',hp:100,size:1
    };
    this.ui.toast('Спавнер установлен · подключи провод к источнику сигнала');
    return object;
  }

  equipWeapon(){
    if(!this.gameReady||this.paused)return;
    if(this.inventoryEnabled&&!this.inventory.has('vintar')){this.ui.toast('Винтаря нет в инвентаре');return;}if(!this.inventoryEnabled&&!this.ui.hasWeaponAccess('vintar')){this.ui.toast('Сначала возьми Винтарь во вкладке «Оружие»');return;}
    this.tools.cancelPlacement();this.gravityTool.equip(false);this.logic.setBlueprintVisible(false);this.tools.release();this.tools.cancelDuplicate();
    this.weapon.setEquipped(true);this.avatar.setWeaponVisible(true);
    this.ui.setToolDockVisible(false);this.ui.setToolName('Винтарь');this.ui.selectToolButton('vintar-btn');
  }
  equipGravityPistol(){
    if(!this.gameReady||this.paused)return;
    if(this.inventoryEnabled&&!this.inventory.has('gravipistol')){this.ui.toast('Гравипушки нет в инвентаре');return;}if(!this.inventoryEnabled&&!this.ui.hasWeaponAccess('gravipistol')){this.ui.toast('Сначала возьми гравипушку во вкладке «Оружие»');return;}
    this.tools.cancelPlacement();this.weapon.setEquipped(false);this.weapon.setTrigger(false);this.weapon.setAiming(false);this.tools.release();this.tools.cancelDuplicate();
    this.logic.setBlueprintVisible(false);this.gravityTool.equip(true);this.ui.selectToolButton('gravipistol-btn');this.ui.setToolDockVisible(false);this.ui.setToolName('Гравипушка');
  }
  toggleCamera(){return 'first';}

  equipHands(){
    if(!this.gameReady||this.paused)return;
    this.tools.cancelPlacement();this.gravityTool.equip(false);this.logic.setBlueprintVisible(false);this.weapon.setEquipped(false);this.weapon.setTrigger(false);this.weapon.setAiming(false);this.tools.release();this.tools.cancelDuplicate();
    this.avatar.setEmptyHands();this.ui.selectToolButton('hands-btn');this.ui.setToolName('Пустые руки');this.ui.setToolDockVisible(false);
  }

  setToolMode(){
    this.gravityTool.equip(false);this.weapon.setEquipped(false);this.weapon.setTrigger(false);this.logic.setBlueprintVisible(true);this.tools.setMode('blueprint');
    this.avatar.setWeaponVisible(false);this.avatar.setBlueprintVisible(true);
    this.ui.selectToolButton('blueprint-btn');this.ui.setToolDockVisible(true);
    this.ui.setToolName('Чертёж');
  }
  toolAction(action){
    if(action==='grab'){
      if(this.tools.activeBlueprintAction!=='move')this.tools.setBlueprintAction('move');
      if(this.tools.handlePointerAction())this.audio.play('grab');
    }
    if(action==='noclip')this.tools.toggleNoclip();
    if(action==='release')this.tools.release();
    if(action==='throw')this.tools.throwHeld();
    if(action==='freeze'){
      if(this.tools.activeBlueprintAction!=='move')this.tools.setBlueprintAction('move');
      this.tools.togglePhysics();
    }
    if(action==='duplicate')this.tools.setBlueprintAction('duplicate');
    if(action==='delete')this.tools.setBlueprintAction('delete');
    this.ui.setStats({objects:this.world.props.length,map:this.currentMap,nexbots:this.nexbots.items.length});
  }
  duplicateAction(action,value){if(action==='cancel')this.tools.cancelDuplicate();else if(action==='confirm')this.tools.confirmDuplicate();else if(action==='axis')this.tools.setDuplicateAxis(value);else if(action==='distance')this.tools.setDuplicateDistance(value);}
  toggleSit(){
    if(!this.gameReady||this.paused)return;
    const ok=this.player.toggleSit();
    if(!ok)this.ui.toast('Рядом нет стула');
    else this.ui.setSitAvailability(true);
  }

  useAction(){
    if(!this.ui.isGameActive())return;
    if(this.tools.placementGhost){this.tools.confirmPlacement();return;}
    if(this.avatar?.activeItem==='hands'&&!this.tools.held&&this.tryPickupInventoryItem())return;
    if(this.avatar?.activeItem==='hands'&&this.logic.interact(this.camera))return;
    if(this.avatar?.activeItem==='blueprint'){this.tools.activateAtCrosshair();return;}
    if(this.player.sitting){this.player.stand();return;}
    if(this.world.findNearbySeat(this.player.position,3.0)){this.toggleSit();return;}
    if(this.weapon.equipped||this.gravityTool.equipped)return;
    if(this.tools.ghost){this.tools.confirmDuplicate();return;}
    if(this.tools.held){this.tools.release();return;}
    this.tools.grab(this.avatar.activeItem==='hands'?'hands':'blueprint');
  }

  addInventoryItem(key,amount=1){
    if(!this.inventoryEnabled){this.ui.toast('Инвентарь отключён в этом режиме');return false;}
    const added=this.inventory.add(key,amount);
    if(added){this.ui.setInventoryState(true,this.inventory.getState());const item=this.inventory.getItem(key);this.ui.toast(`${item?.label||key} добавлено · ${item?.count||1}`);}
    return added;
  }

  assignInventoryQuickSlot(index,key){
    const ok=this.inventory.assignQuickSlot(index,key);
    if(ok)this.ui.setInventoryState(this.inventoryEnabled,this.inventory.getState());
    else this.ui.toast('В быстрые слоты можно положить только таблетки');
    return ok;
  }

  selectInventoryWeapon(key){
    if(this.inventoryEnabled&&!this.inventory.has(key)){this.ui.toast('Этого оружия нет в инвентаре');return;}
    if(key==='vintar')this.equipWeapon();
    else if(key==='gravipistol')this.equipGravityPistol();
  }

  useQuickSlot(index){
    if(!this.inventoryEnabled||!this.gameReady||this.paused)return;
    const key=this.inventory.quickSlots[Number(index)];
    if(key!=='tabletki'||!this.inventory.has('tabletki'))return;
    if(this.avatar.medicineAnimationTime>=0||this.avatar.pendingMedicineUse){this.ui.toast('Подожди, пока закончится анимация');return;}
    if(this.player.health>=this.player.maxHealth){this.ui.toast('Здоровье уже полное');return;}
    const restored=this.player.heal(25);
    if(restored<=0)return;
    const returnTo=this.weapon.equipped?'vintar':this.gravityTool.equipped?'gravipistol':this.avatar.activeItem==='blueprint'?'blueprint':'hands';
    this.weapon.setEquipped(false);this.weapon.setTrigger(false);this.weapon.setAiming(false);this.gravityTool.equip(false);this.logic.setBlueprintVisible(false);
    this.avatar.setEmptyHands();
    this.inventory.remove('tabletki',1);
    this.avatar.onMedicineAnimationComplete=()=>{
      if(!this.gameReady||this.paused)return;
      if(returnTo==='vintar'&&this.inventory.has('vintar'))this.equipWeapon();
      else if(returnTo==='gravipistol'&&this.inventory.has('gravipistol'))this.equipGravityPistol();
      else if(returnTo==='blueprint')this.setToolMode();
      else this.equipHands();
    };
    this.avatar.playMedicineAnimation?.();
    this.ui.setWeaponEquipped(false);this.ui.setGravityEquipped(false);this.ui.setInventoryState(true,this.inventory.getState());
    this.ui.toast(`+${restored} HP`);
  }

  tryPickupInventoryItem(){
    this.camera.updateMatrixWorld(true);
    this.inventoryRaycaster.setFromCamera(new THREE.Vector2(0,0),this.camera);
    const candidates=this.world.props.filter(p=>p?.userData?.inventoryItemKey&&!p.userData.held&&!p.userData.ghost);
    if(!candidates.length)return false;
    const hits=this.inventoryRaycaster.intersectObjects(candidates,true);
    const hit=hits.find(h=>h.distance<=3.8);
    if(!hit)return false;
    let root=hit.object;while(root&&!this.world.props.includes(root))root=root.parent;
    if(!root)return false;
    const key=root.userData.inventoryItemKey;
    if(key==='vintar'||key==='gravipistol'){
      if(this.inventoryEnabled){this.inventory.add(key,1);this.ui.setInventoryState(true,this.inventory.getState());this.world.removeProp(root);this.ui.toast(`${key==='vintar'?'Винтарь':'Гравипушка'} добавлен в инвентарь`);}
      else{this.world.removeProp(root);this.ui.markNoInventoryWeaponAvailable?.(key);if(key==='vintar')this.equipWeapon();else this.equipGravityPistol();this.ui.toast('Предмет поднят');}
      return true;
    }
    if(!this.inventoryEnabled){this.ui.toast('Для подбора предметов нужен режим с инвентарём');return true;}
    if(!this.inventory.add(key,1))return false;
    this.world.removeProp(root);this.ui.setInventoryState(true,this.inventory.getState());
    this.ui.toast(`${this.inventory.getItem(key)?.label||key} подобрано`);
    return true;
  }

  saveCurrent(){
    const objects=[...this.world.serialize(),...this.nexbots.serialize(),...this.logic.serialize()];
    const player={x:this.player.position.x,y:this.player.position.y,z:this.player.position.z,yaw:this.player.yaw,pitch:this.player.pitch,cameraMode:this.player.cameraMode};
    let name=`${this.currentMap} — ${new Date().toLocaleString('ru-RU')}`;
    try{const chosen=prompt('Название сохранения:',name);if(chosen===null)return;name=chosen.trim()||name;}catch{}
    try{const saved=this.saves.createSave({mapKey:this.currentMap,name,objects,environment:this.world.environment,player,spawnPoint:{x:this.world.spawnPosition.x,y:this.world.spawnPosition.y,z:this.world.spawnPosition.z},inventory:this.inventory.serialize(),inventoryMode:this.inventoryEnabled?'with':'without'});this.audio.play('success');this.ui.toast(`Сохранено: ${saved.name}`);}
    catch(e){console.error(e);this.ui.toast('Не удалось сохранить. Возможно, хранилище заполнено.');}
  }

  pause(){if(!this.gameReady||this.paused)return;this.paused=true;this.gravityTool.equip(false);this.weapon.setTrigger(false);this.weapon.setAiming(false);this.audio.play('pause');this.player.active=false;this.input.setEnabled(false);this.tools.cancelPlacement();this.tools.release();this.ui.showPause(this.world.props.length);}
  resume(){if(!this.gameReady)return;this.paused=false;this.audio.play('success');this.ui.hidePause();this.ui.hideModal('game-settings-overlay');this.player.active=true;this.input.setEnabled(true);}
  respawnPlayer(){
    if(!this.gameReady)return;
    this.weapon.reset();this.tools.cancelDuplicate();this.tools.release();this.tools.setMode('blueprint');
    this.player.reset(this.world.getSpawnPoint());this.player.setCameraMode('first');
    this.player.setCameraDistance(this.settings.cameraDistance||5.2);this.player.setLookSensitivity(this.settings.cameraSensitivity||1.15);
    this.player.active=true;this.avatar.setVisible(true);this.avatar.setEmptyHands();
    this.ui.setCameraMode('first');this.ui.selectToolButton('hands-btn');this.ui.setToolName('Пустые руки');this.ui.setToolDockVisible(false);
    this.paused=false;this.input.clear();this.input.setEnabled(true);this.ui.hidePause();this.ui.hideModal('game-settings-overlay');
    this.ui.toast('Перерождение');
  }
  stopPlayer(){this.gravityTool?.equip(false);this.player.active=false;this.input.setEnabled(false);this.input.clear();this.weapon?.reset();this.tools.cancelPlacement();this.tools.cancelDuplicate();this.tools.release();this.tools.clearGroupSelection?.();this.gameReady=false;}
  returnToMaps(){
    this.stopPlayer();this.avatar.setVisible(false);this.paused=false;this.nexbots.removeAll();this.logic.clear();this.ui.showSingle();
    this.world.start('FlatGrass').then(()=>{
      if(!this.gameReady && this.ui.activeScreen==='single-menu')return this.addMenuProps();
    }).catch(console.error);
  }

  updateSettings(settings){
    this.settings=settings;if(this.isCoarseInput&&settings.adaptiveResolution===false)this.adaptiveScale=1;this.input.setBindings(settings.keyBindings||{});this.input.setCrouchToggle?.(settings.crouchToggle===true);this.player.setCameraDistance(settings.cameraDistance);this.player.setLookSensitivity(settings.cameraSensitivity||1.15);this.player.setFov(settings.fov||78);this.physics.setSettings(settings);this.audio.update(settings);this.applyRenderQuality();if(!!settings.antialias!==this.antialiasApplied)this.ui.toast('Сглаживание применится после перезапуска игры.');
    if(settings.showFPS)this.ui.setFps(this.fps,this.frameTimeMs);this.ui.setStats({objects:this.world.props.length,map:this.currentMap,nexbots:this.nexbots.items.length});
  }
  applySettings(){this.input.setCrouchToggle?.(this.settings.crouchToggle===true);this.applyRenderQuality();this.physics.setSettings(this.settings);}
  applyRenderQuality(){this.world.applyQuality({...this.settings,resolutionScale:this.adaptiveScale});}
  resize(){const w=window.innerWidth,h=window.innerHeight;this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h,false);this.applyRenderQuality();}

  async registerServiceWorker(){if('serviceWorker' in navigator && location.protocol!=='file:'){try{await navigator.serviceWorker.register('./sw.js');}catch(e){console.warn('Service worker:',e);}}}

  animate(now){
    requestAnimationFrame(this.animate);
    const realFrameDt=Math.max(0,(now-this.lastFrame)/1000);const dt=Math.min(.10,Math.max(.001,realFrameDt));this.lastFrame=now;this.elapsed+=dt;
    if(this.gameReady&&!this.paused){this.physics.update(dt);this.player.update(dt);this.avatar.update(dt,this.player,this.input.getMovement());this.tools.update(dt);this.nexbots.update(dt);this.logic.update(dt);this.weapon.update(dt);this.gravityTool.update(dt);if(this.player.downed&&!this.paused){this.pause();this.ui.toast('Здоровье закончилось — выбери «Переродиться» в паузе');}if(this.elapsed-this.lastSeatCheck>.25){this.lastSeatCheck=this.elapsed;this.ui.setSitAvailability(!!this.world.findNearbySeat(this.player.position,2.5)||this.player.sitting);}}
    else if(this.ui.activeScreen!=='game-screen'){}
    if(!this.paused&&(this.gameReady||this.ui.activeScreen==='main-menu'))this.world.update(dt);
    if(this.ui.activeScreen==='main-menu'){
      const t=now*.00008;this.camera.position.set(Math.cos(t)*24,12,Math.sin(t)*24);this.camera.lookAt(0,.4,0);
    }
    // Uncapped render loop: render once per requestAnimationFrame. The browser and
    // display refresh rate determine the physical maximum; no artificial FPS gate.
    const hidden=document.visibilityState==='hidden';
    if(!hidden){this.renderer.clear();this.renderer.render(this.world.scene,this.camera);if(this.gameReady&&this.avatar?.visible&&!this.paused){this.avatar.syncOverlayCamera();this.renderer.clearDepth();this.renderer.render(this.avatar.fpScene,this.camera);}this.lastWorldRender=now;this.lastRenderAt=now;this.fpsFrames++;if(this.gameReady&&!this.paused)this.adaptiveFrames++;}
    if(this.gameReady&&!this.paused&&!hidden)this.adaptiveTimer+=dt;
    if(this.isCoarseInput&&this.settings.adaptiveResolution!==false&&!hidden&&this.adaptiveTimer>=2.5){
      const observed=this.adaptiveFrames/this.adaptiveTimer;
      let next=this.adaptiveScale;
      if(observed<27)next=Math.max(.95,this.adaptiveScale-.05);
      else if(observed<36)next=Math.max(.95,this.adaptiveScale-.025);
      else if(observed>52)next=Math.min(1,this.adaptiveScale+.025);
      if(Math.abs(next-this.adaptiveScale)>.005){this.adaptiveScale=next;this.applyRenderQuality();}
      this.adaptiveTimer=0;this.adaptiveFrames=0;
    }
    if(hidden){this.fpsFrames=0;this.fpsSampleStart=now;}
    const fpsWindow=Math.max(0,(now-this.fpsSampleStart)/1000);
    if(!hidden&&fpsWindow>=.65){this.fps=this.fpsFrames/fpsWindow;this.frameTimeMs=this.fpsFrames>0?(fpsWindow*1000/this.fpsFrames):0;this.fpsFrames=0;this.fpsSampleStart=now;if(this.settings.showFPS)this.ui.setFps(this.fps,this.frameTimeMs);if(this.settings.showStats)this.ui.setStats({objects:this.world.props.length,map:this.currentMap,nexbots:this.nexbots.items.length});}
  }
}
