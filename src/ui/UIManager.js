import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { APP, PROP_LIBRARY } from '../config.js';

export class UIManager {
  constructor(saveSystem){this.saves=saveSystem;this.callbacks={};this.settings=this.saves.getSettings(APP.defaultSettings);this.inventoryMode=this.settings.inventoryMode==='without'?'without':'with';this.inventoryEnabled=false;this.inventoryState={items:[],quickSlots:[null,null,null,null,null]};this.noInventoryWeapons=new Set();this.settings.controlLayout=this.normalizeControlLayout(this.settings.controlLayout);if(!this.settings._physicsSpawnMigrated){this.settings.physicsOnSpawn=true;this.settings._physicsSpawnMigrated=true;this.saves.saveSettings(this.settings);}if(!this.settings._fpsHudMigrated){this.settings.showFPS=true;this.settings._fpsHudMigrated=true;this.saves.saveSettings(this.settings);}this.profile=this.saves.getProfile();this.activeScreen='main-menu';this.spawnTab='props';this.spawnCategory='Все';this.activeToolPanel='blueprint';this.selectedProp='Bocka';this.selectedMap='FlatGrass';this.blueprintAction='move';this.blueprintSelectionCount=0;this.avatarBusy=false;this.avatarLoadToken=0;this.toastTimer=null;this.hitMarkerTimer=null;this.previewRenderer=null;this.previewScene=null;this.previewCamera=null;this.previewGroup=null;this.previewSurface=null;this.previewRequest=0;this.previewQueue=[];this.previewPending=new Map();this.previewBusy=false;this.previewImageCache=new Map();this.propPreviewObserver=null;this.bindBase();document.querySelectorAll('.health-widget').forEach((el,i)=>{if(i>0)el.remove();});this.syncProfile();this.syncSettings();this.setVersionLabel();this.setKeyBindings(this.settings.keyBindings||{});}
  setCallbacks(callbacks){this.callbacks=callbacks;}
  byId(id){return document.getElementById(id);}
  normalizeControlLayout(layout={}){
    const defaults=APP.defaultSettings.controlLayout;
    const result={};
    for(const group of ['inventory','blueprint','gravity']){
      const value=layout?.[group]||{};
      result[group]={x:THREE.MathUtils.clamp(Number(value.x??defaults[group].x)||defaults[group].x,2,98),y:THREE.MathUtils.clamp(Number(value.y??defaults[group].y)||defaults[group].y,4,94)};
    }
    return result;
  }
  syncControlLayout(){
    const layout=this.normalizeControlLayout(this.settings.controlLayout);
    this.settings.controlLayout=layout;
    for(const [group,ids] of Object.entries({inventory:['control-inventory-x','control-inventory-y'],blueprint:['control-blueprint-x','control-blueprint-y'],gravity:['control-gravity-x','control-gravity-y']})){
      const [xId,yId]=ids,point=layout[group];
      document.documentElement.style.setProperty(`--${group}-control-x`,`${point.x}%`);
      document.documentElement.style.setProperty(`--${group}-control-y`,`${point.y}%`);
      const anchorElement=this.byId(group==='inventory'?'weapon-inventory':group==='blueprint'?'tool-dock':'gravity-hud');
      anchorElement?.classList.toggle('anchor-left',group==='inventory'?point.x<=50:point.x<50);
      anchorElement?.classList.toggle('anchor-right',group==='inventory'&&point.x>50);
      if(group==='gravity')document.documentElement.classList.toggle('gravity-control-anchor-left',point.x<50);
      for(const [id,value] of [[xId,point.x],[yId,point.y]]){
        const input=this.byId(id),output=this.byId(`${id}-value`);
        if(input)input.value=String(value);
        if(output)output.textContent=`${value}%`;
      }
    }
  }
  showScreen(id){document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));this.byId(id)?.classList.add('active');this.activeScreen=id;}
  isGameActive(){return this.activeScreen==='game-screen'&&this.byId('pause-overlay')?.classList.contains('hidden')&&this.byId('game-settings-overlay')?.classList.contains('hidden');}
  showGame(mapKey){this.showScreen('game-screen');this.setInventoryPanelOpen(false);this.setSpawnOpen(false);this.hideModal('pause-overlay');this.hideModal('game-settings-overlay');}
  showMain(){this.showScreen('main-menu');}
  showSingle(){this.renderSaves();this.showScreen('single-menu');this.selectMap(this.selectedMap);this.syncInventoryModeButtons();}
  syncInventoryModeButtons(){
    document.querySelectorAll('[data-inventory-mode]').forEach(button=>{
      const selected=button.dataset.inventoryMode===this.inventoryMode;
      button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));
    });
  }
  setInventoryMode(mode){
    this.inventoryMode=mode==='without'?'without':'with';
    this.settings={...this.settings,inventoryMode:this.inventoryMode};
    this.saves.saveSettings(this.settings);this.syncInventoryModeButtons();
  }
  setInventoryState(enabled,state={items:[],quickSlots:[null,null,null,null,null]}){
    const wasEnabled=this.inventoryEnabled;this.inventoryEnabled=!!enabled;this.inventoryState=state||{items:[],quickSlots:[]};if(!this.inventoryEnabled&&wasEnabled)this.noInventoryWeapons.clear();
    this.byId('inventory-open-btn')?.classList.toggle('hidden',!this.inventoryEnabled);
    this.byId('quick-access-bar')?.classList.toggle('hidden',!this.inventoryEnabled);
    const items=new Map((this.inventoryState.items||[]).map(item=>[item.key,item]));
    const weaponKeys=['vintar','gravipistol'];
    for(const [key,id] of [['vintar','vintar-btn'],['gravipistol','gravipistol-btn']]){
      const button=this.byId(id);if(!button)continue;
      const available=this.inventoryEnabled?(items.get(key)?.count>0):this.noInventoryWeapons.has(key);
      button.classList.toggle('hidden',!available);button.disabled=!available;
    }
    this.renderQuickSlots();this.renderInventoryItems();
    if(!this.inventoryEnabled)this.setInventoryPanelOpen(false);
  }
  renderQuickSlots(){
    const root=this.byId('quick-access-bar');if(!root)return;
    const slots=this.inventoryState.quickSlots||[];const items=new Map((this.inventoryState.items||[]).map(item=>[item.key,item]));
    root.querySelectorAll('[data-quick-slot]').forEach(button=>{
      const key=slots[Number(button.dataset.quickSlot)],item=key?items.get(key):null;
      button.classList.toggle('filled',!!item);button.innerHTML=`<small>${Number(button.dataset.quickSlot)+1}</small><span>${item?item.icon:'＋'}</span>${item?`<b>${item.count}</b>`:''}`;
      button.title=item?`${item.label} · нажми, чтобы использовать`:`Пустой быстрый слот ${Number(button.dataset.quickSlot)+1}`;
    });
  }
  renderInventoryItems(){
    const root=this.byId('inventory-items-list');if(!root)return;root.innerHTML='';
    const items=this.inventoryState.items||[];
    if(!items.length){root.innerHTML='<p class="inventory-empty">Инвентарь пуст. Подбирай предметы клавишей E.</p>';return;}
    for(const item of items){
      const card=document.createElement('article');card.className='inventory-item-card';
      const icon=document.createElement('span');icon.className='inventory-item-icon';icon.textContent=item.icon||'□';
      const title=document.createElement('strong');title.textContent=item.label;
      const count=document.createElement('small');count.textContent=`× ${item.count}`;
      const meta=document.createElement('div');meta.className='inventory-item-meta';meta.append(title,count);
      card.append(icon,meta);
      if(item.type==='weapon'){
        const select=document.createElement('button');select.type='button';select.className='inventory-item-action';select.textContent='Выбрать';select.dataset.selectInventoryWeapon=item.key;card.append(select);
      }
      if(item.key==='tabletki'){
        const label=document.createElement('label');label.className='inventory-quick-assign';label.textContent='Быстрый слот';
        const select=document.createElement('select');select.dataset.assignQuickSlot=item.key;select.innerHTML='<option value="">Не назначено</option>'+[0,1,2,3,4].map(i=>`<option value="${i}">Слот ${i+1}</option>`).join('');
        const existing=(this.inventoryState.quickSlots||[]).indexOf(item.key);select.value=existing>=0?String(existing):'';label.append(select);card.append(label);
      }
      root.append(card);
    }
  }
  resetNoInventoryWeaponAccess(){this.noInventoryWeapons.clear();}
  markNoInventoryWeaponAvailable(key){if(key==='vintar'||key==='gravipistol'){this.noInventoryWeapons.add(key);this.setInventoryState(false,this.inventoryState);}}
  hasWeaponAccess(key){return this.inventoryEnabled?(this.inventoryState.items||[]).some(item=>item.key===key&&item.count>0):this.noInventoryWeapons.has(key);}

  setInventoryPanelOpen(open){
    if(!this.inventoryEnabled&&open)return;
    const panel=this.byId('inventory-panel');if(!panel)return;
    if(open)this.setInventoryOpen(false);
    panel.classList.toggle('hidden',!open);panel.classList.toggle('open',!!open);
    if(open!==this.inventoryPanelOpen){this.inventoryPanelOpen=!!open;this.callbacks.onInventoryOpenChange?.(!!open);}
  }
  handleInventoryClick(e){
    const weapon=e.target.closest('[data-select-inventory-weapon]');
    if(weapon){this.callbacks.onInventorySelectWeapon?.(weapon.dataset.selectInventoryWeapon);this.setInventoryPanelOpen(false);}
  }
  handleInventoryChange(e){
    const select=e.target.closest('[data-assign-quick-slot]');if(!select)return;
    const key=select.dataset.assignQuickSlot;const oldIndex=(this.inventoryState.quickSlots||[]).indexOf(key);const index=select.value===''?oldIndex:Number(select.value);if(index>=0)this.callbacks.onInventoryAssign?.(index,select.value===''?null:key);
  }

  selectMap(mapKey){
    if(!APP.maps[mapKey])mapKey='FlatGrass';
    this.selectedMap=mapKey;
    document.querySelectorAll('.map-card').forEach(card=>{const selected=card.dataset.map===mapKey;card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));const marker=card.querySelector('.map-arrow');if(marker)marker.textContent=selected?'✓':'○';});
    const label=this.byId('selected-map-name');if(label)label.textContent=mapKey;
  }
  setVersionLabel(){const version=`v${APP.version}`;for(const id of ['app-version','footer-version']){const el=this.byId(id);if(el)el.textContent=version;}}
  openSettings(){this.syncSettings();this.showScreen('settings-screen');}
  showPause(propCount=0){this.setInventoryPanelOpen(false);const count=this.byId('pause-prop-count');if(count)count.textContent=`Пропов на карте: ${Math.max(0,Number(propCount)||0)}`;this.showModal('pause-overlay');this.byId('spawn-panel').classList.add('hidden');this.byId('tool-dock').classList.add('hidden');}
  hidePause(){this.hideModal('pause-overlay');this.syncToolDock();}
  showModal(id){this.byId(id)?.classList.remove('hidden');}
  hideModal(id){this.byId(id)?.classList.add('hidden');}
  toast(message){const el=this.byId('toast');el.textContent=message;el.classList.remove('hidden');clearTimeout(this.toastTimer);this.toastTimer=setTimeout(()=>el.classList.add('hidden'),2600);}
  setToolName(name){this.currentToolName=name;}
  setBlueprintAction(action,count=this.blueprintSelectionCount){
    this.blueprintAction=action;this.blueprintSelectionCount=count;
    document.querySelectorAll('[data-blueprint-action]').forEach(button=>button.classList.toggle('active',button.dataset.blueprintAction===action));
    const labels={move:'Перемещение / заморозка',delete:'Удаление',duplicate:'Дублирование',group:'Группировка',ungroup:'Отделение объекта'};
    const badge=this.byId('blueprint-selection-count');if(badge)badge.textContent=`Выбрано: ${count}`;
    const status=this.byId('blueprint-tool-status');if(status)status.textContent=`Активно: ${labels[action]||action}`;
    const commit=this.byId('blueprint-group-commit');if(commit)commit.disabled=count<2;
    const visibleByMode={move:['grab','freeze','noclip','release','throw','rotate-left','rotate-right','rotate-up','raise','lower'],delete:['delete'],duplicate:['duplicate','release'],group:[],ungroup:[]};
    const allowed=new Set(visibleByMode[action]||[]);
    document.querySelectorAll('#tool-dock [data-tool-action]').forEach(button=>button.classList.toggle('hidden',!allowed.has(button.dataset.toolAction)));
    const groupCommit=this.byId('tool-group-commit'),groupClear=this.byId('tool-group-clear');
    groupCommit?.classList.toggle('hidden',action!=='group');groupClear?.classList.toggle('hidden',action!=='group');
    if(groupCommit){groupCommit.title=count>=2?`Собрать группу из ${count} объектов`:'Выбери минимум два объекта';groupCommit.setAttribute('aria-label',groupCommit.title);groupCommit.disabled=count<2;}
    if(groupClear){groupClear.title=`Снять выделение (${count})`;groupClear.setAttribute('aria-label',groupClear.title);groupClear.disabled=count===0;}
  }
  setToolDockVisible(v){this.toolDockEnabled=v;this.setBlueprintAction(this.blueprintAction||'move',this.blueprintSelectionCount||0);this.syncToolDock();}
  syncToolDock(){
    const pauseOpen=!this.byId('pause-overlay').classList.contains('hidden');
    this.byId('tool-dock').classList.toggle('hidden',!this.toolDockEnabled||pauseOpen);
  }
  setDuplicateControls(v){this.byId('dup-controls').classList.toggle('hidden',!v);this.syncToolDock();}
  setDuplicateDistance(value){this.byId('dup-distance').value=String(value);this.byId('dup-distance-value').textContent=`${Number(value).toFixed(2)} м`;}
  setDuplicateAxis(axis){this.byId('dup-controls').querySelectorAll('[data-axis]').forEach(b=>b.classList.toggle('active',b.dataset.axis===axis));}
  updateToolDockState(physicsEnabled){const button=this.byId('tool-freeze');if(!button)return;const label=physicsEnabled?'Заморозить':'Включить физику';button.title=label;button.setAttribute('aria-label',label);button.classList.toggle('active',!!physicsEnabled);}
  setNoclipState(value){const button=this.byId('tool-noclip');if(!button)return;button.classList.toggle('active',!!value);button.setAttribute('aria-pressed',String(!!value));button.title=value?'Выключить режим без коллизии':'Включить режим без коллизии';button.setAttribute('aria-label',button.title);}
  setHealth(health,maxHealth=100){
    const value=this.byId('health-value'),fill=this.byId('health-fill'),widget=this.byId('health-widget');
    const amount=THREE.MathUtils.clamp(Number(health)||0,0,maxHealth),ratio=maxHealth>0?amount/maxHealth:0;
    if(value)value.textContent=String(Math.round(amount));
    if(fill)fill.style.width=`${ratio*100}%`;
    widget?.classList.toggle('low-health',ratio<=.3);
  }
  setStamina(){ /* Stamina remains a gameplay stat; its separate HUD bar is intentionally hidden. */ }
  setCrosshairVisible(value){
    const cross=this.byId('crosshair');if(cross)cross.classList.toggle('hidden',!value);
    this.settings.showCrosshair=!!value;
  }
  setSpawnOpen(open){const wasOpen=this.isSpawnOpen();open=!!open;if(open)this.setInventoryPanelOpen(false);this.byId('spawn-panel').classList.toggle('hidden',!open);this.byId('game-screen')?.classList.toggle('spawn-open',open);if(open){this.renderSpawnTab(this.spawnTab);}this.syncToolDock();if(wasOpen!==open)this.callbacks.onSpawnOpenChange?.(open);}
  setSitAvailability(available){const button=this.byId('mobile-interact');if(!button)return;button.classList.toggle('near-seat',!!available);button.title=available?'Сесть / встать (E)':'Взаимодействовать (E)';}
  setWeaponEquipped(value){
    this.byId('vintar-btn')?.classList.toggle('selected',!!value);
    this.byId('mobile-combat')?.classList.toggle('hidden',!value);
    this.byId('weapon-hud')?.classList.toggle('hidden',!value);
    if(value)this.setGravityEquipped(false);
  }
  setGravityEquipped(value){
    this.byId('gravipistol-btn')?.classList.toggle('selected',!!value);
    this.byId('gravity-hud')?.classList.toggle('hidden',!value);
    if(value){this.byId('weapon-hud')?.classList.add('hidden');this.byId('mobile-combat')?.classList.add('hidden');}
    else this.byId('gravity-mode-menu')?.classList.add('hidden');
  }
  setGravityMode(mode){
    const labels={pull:'Захват / приблизить',push:'Оттолкнуть',rotate:'Повернуть',impulse:'Сильный импульс'};
    const button=this.byId('gravity-mode-toggle');if(button){button.textContent='✧';button.title=`Режим: ${labels[mode]||mode}. Нажми, чтобы сменить`;button.setAttribute('aria-label',button.title);}
    this.byId('gravity-mode-menu')?.querySelectorAll('[data-gravity-mode]').forEach(b=>b.classList.toggle('active',b.dataset.gravityMode===mode));
  }
  setHeldState(value){this.byId('held-throw-btn')?.classList.toggle('hidden',!value);this.byId('tool-throw')?.classList.toggle('hidden',!value);this.byId('weapon-inventory')?.classList.toggle('has-held',!!value);}
  setCameraMode(){return 'first';}
  setWeaponState({equipped=false,ammo=12,maxAmmo=12,state='ГОТОВ'}={}){
    this.setWeaponEquipped(equipped);
    const amount=this.byId('weapon-ammo'),label=this.byId('weapon-state');
    if(amount)amount.textContent=`${ammo} / ${maxAmmo}`;
    if(label)label.textContent=state;
  }
  setAimVisible(value){this.byId('aim-overlay')?.classList.toggle('hidden',!value);this.byId('game-screen')?.classList.toggle('aim-active',!!value);this.byId('crosshair')?.classList.toggle('aim-mode',!!value);this.byId('mobile-aim')?.classList.toggle('active',!!value);this.byId('crosshair')?.classList.toggle('hidden',!this.settings.showCrosshair&&!value);}
  isAimActive(){return !this.byId('aim-overlay')?.classList.contains('hidden');}
  showHitMarker(){const cross=this.byId('crosshair');if(!cross)return;cross.classList.add('hit');clearTimeout(this.hitMarkerTimer);this.hitMarkerTimer=setTimeout(()=>cross.classList.remove('hit'),130);}

  setFps(fps,frameTimeMs=0){const value=this.byId('fps-readout');if(!value)return;const rate=Number.isFinite(Number(fps))?Number(fps):0;const frame=Number.isFinite(Number(frameTimeMs))?Number(frameTimeMs):0;value.textContent=`FPS: ${rate.toFixed(1)} · ${frame.toFixed(2)} ms`;value.title='Фактическая частота отрисовки и среднее время кадра за окно измерения. requestAnimationFrame следует частоте обновления дисплея; для более 60 FPS нужен экран и режим браузера с частотой выше 60 Гц.';value.classList.toggle('hidden',!this.settings.showFPS);}
  setStats({objects=0,map='FlatGrass',nexbots=0}){this.byId('stats-readout').innerHTML=`Объекты: ${objects}<br>Персонажи: ${nexbots}`;this.byId('stats-readout').classList.toggle('hidden',!this.settings.showStats);}

  bindBase(){
    this.byId('single-game-btn').addEventListener('click',()=>this.showSingle());
    this.byId('settings-btn').addEventListener('click',()=>this.openSettings());
    this.byId('multiplayer-btn').addEventListener('click',()=>this.showModal('multiplayer-modal'));
    this.byId('close-multiplayer').addEventListener('click',()=>this.hideModal('multiplayer-modal'));
    this.byId('exit-btn').addEventListener('click',()=>this.showModal('exit-modal'));
    this.byId('close-exit-modal').addEventListener('click',()=>this.hideModal('exit-modal'));
    document.querySelectorAll('[data-back="main"]').forEach(b=>b.addEventListener('click',()=>this.showMain()));
    document.querySelectorAll('.map-card').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();this.selectMap(b.dataset.map);}));
    this.byId('start-selected-map-btn')?.addEventListener('click',()=>this.callbacks.onStartMap?.(this.selectedMap,this.inventoryMode));
    document.querySelectorAll('[data-inventory-mode]').forEach(b=>b.addEventListener('click',()=>this.setInventoryMode(b.dataset.inventoryMode)));
    this.byId('inventory-open-btn')?.addEventListener('click',()=>this.setInventoryPanelOpen(true));
    this.byId('inventory-close-btn')?.addEventListener('click',()=>this.setInventoryPanelOpen(false));
    this.byId('inventory-items-list')?.addEventListener('click',e=>this.handleInventoryClick(e));
    this.byId('inventory-items-list')?.addEventListener('change',e=>this.handleInventoryChange(e));
    this.byId('quick-access-bar')?.addEventListener('click',e=>{const b=e.target.closest('[data-quick-slot]');if(b)this.callbacks.onInventoryQuickSlot?.(Number(b.dataset.quickSlot));});
    this.byId('load-saves-btn').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();this.renderSaves();this.showModal('saves-overlay');});
    document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>this.hideModal(b.dataset.close)));
    this.byId('save-profile-btn').addEventListener('click',()=>this.saveProfileFromForm());
    this.byId('avatar-upload')?.addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(file)this.previewAvatar(file);});
    this.byId('menu-avatar-upload')?.addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(file)this.previewAvatar(file);});
    this.byId('menu-save-profile-btn')?.addEventListener('click',()=>this.saveProfileFromMenu());
    this.byId('menu-nickname-input')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();this.saveProfileFromMenu();}});
    this.byId('weapon-inventory-toggle')?.addEventListener('click',()=>this.setInventoryOpen(this.byId('weapon-inventory-list').classList.contains('hidden')));
    this.byId('hands-btn')?.addEventListener('click',()=>{this.callbacks.onEquipHands?.();this.selectToolButton('hands-btn');});
    this.byId('pause-btn').addEventListener('click',()=>this.callbacks.onPause?.());
    this.byId('resume-btn').addEventListener('click',()=>this.callbacks.onResume?.());
    this.byId('respawn-btn')?.addEventListener('click',()=>this.callbacks.onRespawn?.());
    this.byId('save-game-btn').addEventListener('click',()=>this.callbacks.onSave?.());
    this.byId('return-maps-btn').addEventListener('click',()=>this.callbacks.onReturnToMaps?.());
    this.byId('pause-settings-btn').addEventListener('click',()=>this.showModal('game-settings-overlay'));
    this.byId('close-game-settings').addEventListener('click',()=>this.hideModal('game-settings-overlay'));
    this.byId('back-to-pause').addEventListener('click',()=>this.hideModal('game-settings-overlay'));
    this.byId('open-spawn-btn').addEventListener('click',()=>this.callbacks.onToggleSpawnMenu?.());
    this.byId('close-spawn-btn').addEventListener('click',()=>this.callbacks.onToggleSpawnMenu?.());
    document.querySelectorAll('.spawn-tab').forEach(b=>b.addEventListener('click',()=>{this.spawnTab=b.dataset.tab;document.querySelectorAll('.spawn-tab').forEach(x=>x.classList.toggle('active',x===b));this.renderSpawnTab(this.spawnTab);}));
    this.byId('fullscreen-btn').addEventListener('click',()=>this.toggleFullscreen());
    this.byId('menu-fullscreen-btn')?.addEventListener('click',()=>this.toggleFullscreen());
    document.addEventListener('fullscreenchange',()=>this.syncFullscreenButton());
    document.addEventListener('webkitfullscreenchange',()=>this.syncFullscreenButton());
    this.syncFullscreenButton();
    this.byId('blueprint-btn').addEventListener('click',()=>{this.callbacks.onToolMode?.('blueprint');this.selectToolButton('blueprint-btn');});
    this.byId('vintar-btn').addEventListener('click',()=>this.callbacks.onEquipWeapon?.());
    this.byId('gravipistol-btn')?.addEventListener('click',()=>{this.callbacks.onEquipGravityPistol?.();this.setInventoryOpen(false);});
    this.byId('blueprint-modes-toggle')?.addEventListener('click',()=>this.byId('blueprint-modes-menu')?.classList.toggle('hidden'));
    this.byId('blueprint-modes-menu')?.addEventListener('click',e=>{const b=e.target.closest('[data-blueprint-action]');if(!b)return;this.callbacks.onToolMode?.('blueprint');this.callbacks.onBlueprintAction?.(b.dataset.blueprintAction);this.byId('blueprint-modes-menu').classList.add('hidden');});
    this.byId('gravity-mode-toggle')?.addEventListener('click',()=>this.byId('gravity-mode-menu')?.classList.toggle('hidden'));
    this.byId('gravity-mode-menu')?.addEventListener('click',e=>{const b=e.target.closest('[data-gravity-mode]');if(b){this.callbacks.onGravityMode?.(b.dataset.gravityMode);this.setGravityMode(b.dataset.gravityMode);this.byId('gravity-mode-menu')?.classList.add('hidden');}});
    this.byId('gravity-direction')?.addEventListener('change',e=>this.callbacks.onGravityDirection?.(e.target.value));
    const applyGravityRotation=()=>this.callbacks.onGravityRotation?.(this.byId('gravity-rotation-axis')?.value||'y',Number(this.byId('gravity-angle')?.value||45));
    this.byId('gravity-rotation-axis')?.addEventListener('change',applyGravityRotation);this.byId('gravity-angle')?.addEventListener('change',applyGravityRotation);
    this.byId('gravity-primary-btn')?.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture?.(e.pointerId);this.callbacks.onGravityPrimaryStart?.();this.callbacks.onGravityPrimary?.();});
    this.byId('gravity-secondary-btn')?.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();this.callbacks.onGravitySecondary?.();});
    this.byId('gravity-distance-minus')?.addEventListener('click',()=>this.callbacks.onGravityDistance?.(-.65));
    this.byId('gravity-distance-plus')?.addEventListener('click',()=>this.callbacks.onGravityDistance?.(.65));
    this.byId('tool-grab').addEventListener('click',()=>this.callbacks.onToolAction?.('grab'));
    this.byId('tool-noclip')?.addEventListener('click',()=>this.callbacks.onToolAction?.('noclip'));
    this.byId('tool-freeze').addEventListener('click',()=>this.callbacks.onToolAction?.('freeze'));
    this.byId('tool-duplicate').addEventListener('click',()=>this.callbacks.onToolAction?.('duplicate'));
    this.byId('tool-delete').addEventListener('click',()=>this.callbacks.onToolAction?.('delete'));
    this.byId('tool-release').addEventListener('click',()=>this.callbacks.onToolAction?.('release'));
    this.byId('tool-throw')?.addEventListener('click',()=>this.callbacks.onToolAction?.('throw'));
    this.byId('tool-rotate-left')?.addEventListener('click',()=>this.callbacks.onRotateObject?.('y',-Math.PI/12));
    this.byId('tool-rotate-right')?.addEventListener('click',()=>this.callbacks.onRotateObject?.('y',Math.PI/12));
    this.byId('tool-rotate-up')?.addEventListener('click',()=>this.callbacks.onRotateObject?.('x',Math.PI/12));
    this.byId('tool-raise')?.addEventListener('click',()=>this.callbacks.onMoveHeldVertical?.(.25));
    this.byId('tool-lower')?.addEventListener('click',()=>this.callbacks.onMoveHeldVertical?.(-.25));
    this.byId('tool-wire')?.addEventListener('click',()=>this.callbacks.onWireStart?.());
    this.byId('tool-group-commit')?.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();this.callbacks.onBlueprintCommit?.('group');});
    this.byId('tool-group-clear')?.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();this.callbacks.onBlueprintCommit?.('clear');});
    this.byId('held-throw-btn')?.addEventListener('click',()=>this.callbacks.onToolAction?.('throw'));
    this.setHeldState(false);
    this.byId('dup-cancel').addEventListener('click',()=>this.callbacks.onDuplicate?.('cancel'));
    this.byId('dup-confirm').addEventListener('click',()=>this.callbacks.onDuplicate?.('confirm'));
    this.byId('dup-controls').querySelectorAll('[data-axis]').forEach(b=>b.addEventListener('click',()=>this.callbacks.onDuplicate?.('axis',b.dataset.axis)));
    this.byId('dup-distance').addEventListener('input',e=>this.callbacks.onDuplicate?.('distance',Number(e.target.value)));
    this.byId('keybindings-list')?.addEventListener('click',e=>{const b=e.target.closest('[data-binding]');if(b)this.callbacks.onRebind?.(b.dataset.binding);});
    this.byId('reset-bindings-btn')?.addEventListener('click',()=>this.callbacks.onResetBindings?.());
    this.byId('mobile-jump').addEventListener('contextmenu',e=>e.preventDefault());
    ['graphics-quality','shadows-toggle','antialias-toggle','adaptive-resolution-toggle','object-limit-toggle','object-limit','sound-toggle','sound-volume','fps-toggle','stats-toggle','crosshair-toggle','camera-sensitivity','fov-range','crouch-toggle'].forEach(id=>{const el=this.byId(id);['change','input'].forEach(type=>el.addEventListener(type,()=>this.updateSettingsFromForm()));});
    ['quick-quality','quick-shadows','quick-antialias','quick-adaptive-resolution','quick-sound','quick-volume','quick-limit-enabled','quick-object-limit','quick-fps','quick-stats','quick-fov','quick-crouch-toggle'].forEach(id=>{const el=this.byId(id);['change','input'].forEach(type=>el.addEventListener(type,()=>this.updateQuickSettings()));});
    ['control-inventory-x','control-inventory-y','control-blueprint-x','control-blueprint-y','control-gravity-x','control-gravity-y'].forEach(id=>{const el=this.byId(id);['input','change'].forEach(type=>el?.addEventListener(type,()=>this.updateSettingsFromForm()));});
    this.byId('spawn-content').addEventListener('click',e=>this.handleSpawnClick(e));
    this.byId('spawn-content').addEventListener('change',e=>this.handleSpawnChange(e));
    this.byId('spawn-content').addEventListener('input',e=>this.handleWorldInput(e));
    this.byId('fov-range')?.addEventListener('input',e=>{this.byId('fov-value').textContent=`${e.target.value}°`;});
    this.byId('quick-fov')?.addEventListener('input',e=>{this.byId('quick-fov-value').textContent=`${e.target.value}°`;});
    window.addEventListener('resize',()=>this.callbacks.onResize?.());
  }

  isSpawnOpen(){return !this.byId('spawn-panel').classList.contains('hidden');}
  selectToolButton(id){this.byId('hands-btn')?.classList.toggle('selected',id==='hands-btn');this.byId('blueprint-btn')?.classList.toggle('selected',id==='blueprint-btn');this.byId('vintar-btn')?.classList.toggle('selected',id==='vintar-btn');this.byId('gravipistol-btn')?.classList.toggle('selected',id==='gravipistol-btn');this.setInventoryOpen(false);}
  setInventoryOpen(open){const panel=this.byId('weapon-inventory-list'),toggle=this.byId('weapon-inventory-toggle'),wrap=this.byId('weapon-inventory');if(!panel||!toggle)return;if(open)this.setInventoryPanelOpen(false);panel.classList.toggle('hidden',!open);toggle.setAttribute('aria-expanded',String(!!open));toggle.classList.toggle('open',!!open);wrap?.classList.toggle('expanded',!!open);}
  formatBinding(code){const labels={Space:'Пробел',ShiftLeft:'Shift',ShiftRight:'Shift',ControlLeft:'Ctrl',ControlRight:'Ctrl',AltLeft:'Alt',AltRight:'Alt',Escape:'Esc',Enter:'Enter',Backspace:'Backspace',Mouse0:'ЛКМ',Mouse1:'СКМ',Mouse2:'ПКМ',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'};return labels[code]||(/^Key[A-Z]$/.test(code)?code.slice(3):/^Digit[0-9]$/.test(code)?code.slice(5):/^Numpad/.test(code)?code.replace('Numpad','Num '):code||'—');}
  setKeyBindings(bindings={}){this.byId('keybindings-list')?.querySelectorAll('[data-binding]').forEach(b=>{const code=bindings[b.dataset.binding]||({moveForward:'KeyW',moveBackward:'KeyS',moveLeft:'KeyA',moveRight:'KeyD',jump:'Space',sprint:'ShiftLeft',crouch:'ControlLeft',interact:'KeyE',sit:'KeyF',spawn:'KeyI',pause:'Escape',blueprint:'Digit1',weapon:'Digit2',reload:'KeyR',hands:'Digit3',drop:'KeyQ'})[b.dataset.binding];b.textContent=this.formatBinding(code);});}
  syncFullscreenButton(){
    const button=this.byId('fullscreen-btn'),menuButton=this.byId('menu-fullscreen-btn');
    const active=!!(document.fullscreenElement||document.webkitFullscreenElement);
    if(button){button.innerHTML=active?'↙ <span>СВЕРНУТЬ</span>':'⛶ <span>РАЗВЕРНУТЬ</span>';button.title=active?'Свернуть полноэкранный режим':'Развернуть на весь экран';}
    if(menuButton){const label=menuButton.querySelector('b');if(label)label.textContent=active?'Оконный режим':'На весь экран';menuButton.title=active?'Выйти из полноэкранного режима':'Открыть игру на весь экран';menuButton.setAttribute('aria-pressed',String(active));}
  }
  async toggleFullscreen(){
    try{
      const active=!!(document.fullscreenElement||document.webkitFullscreenElement);
      if(!active){
        const root=document.documentElement,request=root.requestFullscreen||root.webkitRequestFullscreen;
        if(!request){this.toast('Полный экран не поддерживается этим браузером');return false;}
        await request.call(root);
        try{await screen.orientation?.lock?.('landscape');}catch{}
      }else{
        const exit=document.exitFullscreen||document.webkitExitFullscreen;
        if(exit)await exit.call(document);else{this.toast('Выход из полного экрана не поддерживается');return false;}
      }
      this.syncFullscreenButton();return true;
    }catch(e){this.toast('Полный экран недоступен в этом браузере');return false;}
  }

  syncProfile(){
    const nickname=(this.profile.nickname||'Игрок').trim()||'Игрок';
    const nameInput=this.byId('menu-nickname-input');if(nameInput&&document.activeElement!==nameInput)nameInput.value=nickname;
    const accountName=this.byId('account-name');if(accountName)accountName.textContent=nickname;
    this.byId('account-id').textContent=this.profile.id||'00000000';
    this.byId('account-avatar').src=this.profile.avatar||'./icons/avatar.svg';
    const avatarPreview=this.byId('profile-preview-img');if(avatarPreview)avatarPreview.src=this.profile.avatar||'./icons/avatar.svg';
  }
  openProfile(){
    this.profile=this.saves.getProfile();this.syncProfile();
    this.byId('nickname-input').value=this.profile.nickname||'Игрок';
    this.byId('profile-id-text').textContent=this.profile.id||'00000000';
    this.byId('profile-preview-img').src=this.profile.avatar||'./icons/avatar.svg';
    this.byId('save-profile-btn').disabled=false;
    this.showModal('profile-overlay');
  }
  async previewAvatar(file){
    if(!file)return;
    if(!file.type?.startsWith('image/')){this.toast('Выбери изображение');return;}
    if(file.size>8_000_000){this.toast('Изображение должно быть меньше 8 МБ');return;}
    const token=++this.avatarLoadToken;
    const button=this.byId('menu-save-profile-btn')||this.byId('save-profile-btn');
    this.avatarBusy=true;if(button)button.disabled=true;
    try{
      const dataUrl=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onerror=()=>reject(new Error('Не удалось прочитать файл'));
        reader.onload=()=>resolve(reader.result);reader.readAsDataURL(file);
      });
      const image=await new Promise((resolve,reject)=>{
        const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Формат изображения не поддерживается'));img.src=dataUrl;
      });
      if(token!==this.avatarLoadToken)return;
      const canvas=document.createElement('canvas');
      const side=192;canvas.width=side;canvas.height=side;
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw new Error('Canvas недоступен');
      ctx.fillStyle='#18251b';ctx.fillRect(0,0,side,side);
      const scale=Math.max(side/image.width,side/image.height);
      const w=image.width*scale,h=image.height*scale;
      ctx.drawImage(image,(side-w)/2,(side-h)/2,w,h);
      const compressed=canvas.toDataURL('image/jpeg',.72);
      this.profile.avatar=compressed;
      const modalPreview=this.byId('profile-preview-img');if(modalPreview)modalPreview.src=compressed;
      const menuPreview=this.byId('account-avatar');if(menuPreview)menuPreview.src=compressed;
      this.toast('Изображение добавлено');
    }catch(error){if(token===this.avatarLoadToken){console.warn('Avatar import failed:',error);this.toast('Не удалось загрузить изображение');}}
    finally{if(token===this.avatarLoadToken){this.avatarBusy=false;if(button)button.disabled=false;}}
  }
  saveProfileFromMenu(){
    if(this.avatarBusy){this.toast('Изображение ещё загружается');return;}
    const nickname=(this.byId('menu-nickname-input')?.value||'Игрок').trim().replace(/[\u0000-\u001f]/g,'').slice(0,22)||'Игрок';
    const next={...this.profile,nickname,updatedAt:Date.now()};
    const saved=this.saves.saveProfile(next);this.profile=next;this.syncProfile();
    this.toast(saved===false?'Профиль сохранён до закрытия вкладки':'Профиль сохранён');
  }
  saveProfileFromForm(){
    if(this.avatarBusy){this.toast('Изображение ещё загружается');return;}
    const nickname=(this.byId('nickname-input').value||'Игрок').trim().replace(/[\u0000-\u001f]/g,'').slice(0,22)||'Игрок';
    const next={...this.profile,nickname,updatedAt:Date.now()};
    const saved=this.saves.saveProfile(next);
    this.profile=next;
    if(saved===false)this.toast('Профиль сохранён до закрытия вкладки');
    else this.toast('Профиль сохранён');
    this.syncProfile();this.hideModal('profile-overlay');
  }
  readSettings(){return {
    quality:this.byId('graphics-quality').value,shadows:false,antialias:this.byId('antialias-toggle').checked,adaptiveResolution:this.byId('adaptive-resolution-toggle')?.checked??true,
    limitObjects:this.byId('object-limit-toggle').checked,objectLimit:Number(this.byId('object-limit').value),
    sound:this.byId('sound-toggle').checked,volume:Number(this.byId('sound-volume').value),
    showFPS:this.byId('fps-toggle').checked,showStats:this.byId('stats-toggle').checked,showCrosshair:this.byId('crosshair-toggle')?.checked??true,
    cameraSensitivity:Number(this.byId('camera-sensitivity')?.value||1.15),fov:Number(this.byId('fov-range')?.value||78),crouchToggle:Boolean(this.byId('crouch-toggle')?.checked ?? false),inventoryMode:this.inventoryMode||'with',physicsOnSpawn:this.settings.physicsOnSpawn??false,controlLayout:{inventory:{x:Number(this.byId('control-inventory-x')?.value??4),y:Number(this.byId('control-inventory-y')?.value??16)},blueprint:{x:Number(this.byId('control-blueprint-x')?.value??96),y:Number(this.byId('control-blueprint-y')?.value??38)},gravity:{x:Number(this.byId('control-gravity-x')?.value??96),y:Number(this.byId('control-gravity-y')?.value??72)}}
  };}
  syncSettings(){
    this.byId('graphics-quality').value=this.settings.quality;this.byId('shadows-toggle').checked=false;this.byId('shadows-toggle').disabled=true;this.byId('antialias-toggle').checked=this.settings.antialias;if(this.byId('adaptive-resolution-toggle'))this.byId('adaptive-resolution-toggle').checked=this.settings.adaptiveResolution!==false;
    this.byId('object-limit-toggle').checked=this.settings.limitObjects;this.byId('object-limit').value=String(this.settings.objectLimit);
    this.byId('sound-toggle').checked=this.settings.sound;this.byId('sound-volume').value=this.settings.volume;
    this.byId('fps-toggle').checked=this.settings.showFPS;this.byId('stats-toggle').checked=this.settings.showStats;if(this.byId('crosshair-toggle'))this.byId('crosshair-toggle').checked=this.settings.showCrosshair??true;if(this.byId('crouch-toggle'))this.byId('crouch-toggle').checked=this.settings.crouchToggle===true;if(this.byId('quick-crouch-toggle'))this.byId('quick-crouch-toggle').checked=this.settings.crouchToggle===true;
    if(this.byId('camera-sensitivity'))this.byId('camera-sensitivity').value=String(this.settings.cameraSensitivity??1.15);
    if(this.byId('fov-range'))this.byId('fov-range').value=String(this.settings.fov??78);
    if(this.byId('fov-value'))this.byId('fov-value').textContent=`${this.settings.fov??78}°`;
    if(this.byId('quick-fov'))this.byId('quick-fov').value=String(this.settings.fov??78);
    if(this.byId('quick-fov-value'))this.byId('quick-fov-value').textContent=`${this.settings.fov??78}°`;
    this.byId('object-limit-row').style.opacity=this.settings.limitObjects?'1':'.4';
    this.byId('quick-quality').value=this.settings.quality;this.byId('quick-shadows').checked=false;this.byId('quick-shadows').disabled=true;this.byId('quick-antialias').checked=this.settings.antialias;if(this.byId('quick-adaptive-resolution'))this.byId('quick-adaptive-resolution').checked=this.settings.adaptiveResolution!==false;
    this.byId('quick-sound').checked=this.settings.sound;this.byId('quick-volume').value=this.settings.volume;
    this.byId('quick-limit-enabled').checked=this.settings.limitObjects;this.byId('quick-object-limit').value=String(this.settings.objectLimit);
    this.byId('quick-fps').checked=this.settings.showFPS;this.byId('quick-stats').checked=this.settings.showStats;
    this.byId('object-limit-value').textContent=String(this.settings.objectLimit);
    this.byId('quick-object-limit-value').textContent=String(this.settings.objectLimit);
    this.byId('sound-volume-value').textContent=`${this.settings.volume}%`;
    if(this.byId('camera-sensitivity-value'))this.byId('camera-sensitivity-value').textContent=`${(this.settings.cameraSensitivity??1.15).toFixed(2)}×`;
    this.byId('fps-readout').classList.toggle('hidden',!this.settings.showFPS);this.byId('stats-readout').classList.toggle('hidden',!this.settings.showStats);this.setCrosshairVisible(this.settings.showCrosshair??true);this.syncControlLayout();
  }
  updateSettingsFromForm(){this.settings={...this.settings,...this.readSettings()};this.saves.saveSettings(this.settings);this.syncSettings();this.callbacks.onSettingsChange?.(this.settings);}
  updateQuickSettings(){this.settings={...this.settings,quality:this.byId('quick-quality').value,shadows:false,antialias:this.byId('quick-antialias').checked,adaptiveResolution:this.byId('quick-adaptive-resolution')?.checked??true,sound:this.byId('quick-sound').checked,volume:Number(this.byId('quick-volume').value),limitObjects:this.byId('quick-limit-enabled').checked,objectLimit:Number(this.byId('quick-object-limit').value),showFPS:this.byId('quick-fps').checked,showStats:this.byId('quick-stats').checked,showCrosshair:this.settings.showCrosshair??true,crouchToggle:Boolean(this.byId('quick-crouch-toggle')?.checked ?? this.settings.crouchToggle ?? false),fov:Number(this.byId('quick-fov')?.value||78)};this.saves.saveSettings(this.settings);this.syncSettings();this.callbacks.onSettingsChange?.(this.settings);}

  renderSaves(){
    const list=this.saves.list();const root=this.byId('saves-list');root.innerHTML='';
    if(!list.length){root.innerHTML='<div class="spawn-note">Нет сохранений</div>';return;}
    for(const save of list){
      const row=document.createElement('div');row.className='save-row';
      const thumb=document.createElement('div');thumb.className='save-thumb';thumb.style.backgroundImage=`url(./assets/maps/${save.mapKey||'FlatGrass'}.jpg)`;thumb.style.backgroundSize='cover';thumb.style.backgroundPosition='center';
      const meta=document.createElement('div');meta.className='save-meta';const title=document.createElement('b');title.textContent=save.name;const details=document.createElement('small');details.textContent=`${save.mapKey} · ${new Date(save.createdAt).toLocaleString('ru-RU')} · ${save.objects?.length||0} объектов`;meta.append(title,details);
      const load=document.createElement('button');load.textContent='Загрузить';load.addEventListener('click',()=>{this.hideModal('saves-overlay');this.callbacks.onLoadSave?.(save.id);});
      const remove=document.createElement('button');remove.textContent='×';remove.title='Удалить сохранение';remove.addEventListener('click',()=>{if(confirm('Удалить это сохранение?')){this.saves.delete(save.id);this.renderSaves();}});
      row.append(thumb,meta,load,remove);root.append(row);
    }
  }

  renderSpawnTab(tab){
    const root=this.byId('spawn-content');root.innerHTML='';
    if(tab==='props'){
      const propLibrary=PROP_LIBRARY.filter(p=>!p.logicDeviceType&&p.key!=='LogicSpawner'&&!p.hiddenFromProps);
      const cats=['Все',...new Set(propLibrary.map(p=>p.category))];
      if(!cats.includes(this.spawnCategory))this.spawnCategory='Все';
      const layout=document.createElement('div');layout.className='prop-browser-layout';
      const rail=document.createElement('aside');rail.className='spawn-category-rail';
      cats.forEach(cat=>{const b=document.createElement('button');b.className='category-pill'+(this.spawnCategory===cat?' active':'');b.textContent=cat;b.dataset.category=cat;rail.append(b);});
      this.propPreviewObserver?.disconnect();this.propPreviewObserver=null;
      const grid=document.createElement('div');grid.className='prop-grid';
      const available=propLibrary.filter(p=>this.spawnCategory==='Все'||p.category===this.spawnCategory);
      available.forEach(p=>{
        const wrap=document.createElement('div');wrap.className='prop-card-wrap';
        const b=document.createElement('button');b.type='button';b.className='prop-card';b.dataset.spawnProp=p.key;
        b.title=`Создать: ${p.label}`;b.setAttribute('aria-label',`Создать ${p.label}`);
        const frame=document.createElement('span');frame.className='prop-thumb-frame';
        const img=document.createElement('img');img.className='prop-model-thumb';img.loading='lazy';img.alt='';img.dataset.modelPreview=p.key;
        img.setAttribute('role','img');img.setAttribute('aria-label',`3D-модель: ${p.label}`);
        const cached=this.previewImageCache.get(`prop:${p.key}`);if(cached)img.src=cached;
        frame.append(img);b.append(frame);
        const name=document.createElement('b');name.textContent=p.label;b.append(name);wrap.append(b);
        if(p.inventoryItemKey){const add=document.createElement('button');add.type='button';add.className='prop-add-inventory';add.dataset.addInventory=p.inventoryItemKey;add.textContent='В инвентарь';add.disabled=!this.inventoryEnabled;add.title=this.inventoryEnabled?'Добавить предмет в инвентарь':'Включи режим с инвентарём для подбора';wrap.append(add);}
        grid.append(wrap);
      });
      layout.append(rail,grid);root.append(layout);
      this.observePropThumbnails(root);
      const physics=document.createElement('label');physics.className='physics-toggle';physics.innerHTML='<span>Физика при создании</span><input id="physics-on-spawn" type="checkbox">';
      physics.querySelector('input').checked=!!this.settings.physicsOnSpawn;
      physics.querySelector('input').addEventListener('change',e=>{this.settings.physicsOnSpawn=e.target.checked;this.saves.saveSettings(this.settings);this.callbacks.onSettingsChange?.(this.settings);});root.append(physics);
    }else if(tab==='weapons'){
      const action=(key,label)=>this.inventoryEnabled?`<button class="primary-btn" data-add-inventory="${key}">Добавить в инвентарь</button><button class="outline-btn" data-spawn-prop="${key==='vintar'?'VintarPickup':'gravipistol'}">Создать предмет</button>`:`<button class="primary-btn" data-equip-weapon="${key}">${label}</button><button class="outline-btn" data-spawn-prop="${key==='vintar'?'VintarPickup':'gravipistol'}">Создать предмет</button>`;
      root.innerHTML=`<div class="weapon-select-grid"><div class="weapon-select-card"><canvas id="vintar-preview" width="520" height="250"></canvas><div class="weapon-select-meta"><div><b>Винтарь</b><small>Аркадное оружие · магазин 8</small></div><div class="weapon-actions">${action('vintar','Взять в руки')}</div></div></div><div class="weapon-select-card"><canvas id="gravipistol-preview" width="520" height="250"></canvas><div class="weapon-select-meta"><div><b>Гравипушка</b><small>Захват, перемещение и импульс предметов</small></div><div class="weapon-actions">${this.inventoryEnabled?`<button class="primary-btn" data-add-inventory="gravipistol">Добавить в инвентарь</button><button class="outline-btn" data-spawn-prop="gravipistol">Создать предмет</button>`:`<button class="primary-btn" data-equip-gravity="1">Взять в руки</button><button class="outline-btn" data-spawn-prop="gravipistol">Создать предмет</button>`}</div></div></div></div>`;
      this.renderWeaponPreview(this.byId('vintar-preview'));this.requestModelPreview('gravipistol',this.byId('gravipistol-preview'),{width:420,height:200,cacheKey:null});
    }else if(tab==='nexbots'){
      root.innerHTML=`<div class="spawn-form nexbot-form">
        <label>Название<input id="nexbot-name" type="text" maxlength="24" value="Нексбот"></label>
        <label>Картинка<input id="nexbot-image" type="file" accept="image/*"></label>
        <label>Поведение<select id="nexbot-mode"><option value="stand">Стоит</option><option value="wander">Блуждает</option><option value="follow">Преследует и наносит урон</option></select></label>
        <label>Здоровье <output id="nexbot-hp-value">100 HP</output><input id="nexbot-hp" type="range" min="10" max="1000" step="10" value="100"></label>
        <label>Размер <output id="nexbot-size-value">1.0×</output><input id="nexbot-size" type="range" min="0.5" max="2.6" step="0.1" value="1"></label>
        <button class="primary-btn" data-add-nexbot="1">Добавить</button>
      </div>`;
    }else if(tab==='tools'){
      root.innerHTML=`<div class="tools-layout">
        <nav class="tools-rail" aria-label="Инструменты">
          <button data-tool-panel="blueprint" class="${this.activeToolPanel==='blueprint'?'active':''}"><i class="tool-rail-icon blueprint-icon">▤</i><span>Чертёж</span></button>
          <button data-tool-panel="engine" class="${this.activeToolPanel==='engine'?'active':''}"><i class="tool-rail-icon engine-icon">⚙</i><span>Двигатель</span></button>
          <button data-tool-panel="button" class="${this.activeToolPanel==='button'?'active':''}"><i class="tool-rail-icon button-icon">●</i><span>Кнопка</span></button>
          <button data-tool-panel="timer" class="${this.activeToolPanel==='timer'?'active':''}"><i class="tool-rail-icon timer-icon">◷</i><span>Таймер</span></button>
          <button data-tool-panel="trigger" class="${this.activeToolPanel==='trigger'?'active':''}"><i class="tool-rail-icon trigger-icon">◎</i><span>Триггер</span></button>
          <button data-tool-panel="rotator" class="${this.activeToolPanel==='rotator'?'active':''}"><i class="tool-rail-icon rotator-icon">⟳</i><span>Ротатор</span></button>
          <button data-tool-panel="spawner" class="${this.activeToolPanel==='spawner'?'active':''}"><i class="tool-rail-icon spawner-icon">▦</i><span>Спавнер</span></button>
          <button data-tool-panel="sign" class="${this.activeToolPanel==='sign'?'active':''}"><i class="tool-rail-icon sign-icon">▧</i><span>Табличка</span></button>
          <button data-tool-panel="gravity" class="${this.activeToolPanel==='gravity'?'active':''}"><i class="tool-rail-icon gravity-icon">✧</i><span>Гравипушка</span></button>
        </nav>
        <div id="tool-config" class="tool-config"></div>
      </div>`;
      this.renderToolPanel(this.activeToolPanel);
    }else if(tab==='world'){
      root.innerHTML=`<div class="world-controls">
        <label class="check-row"><span>Автоматически менять время</span><input id="day-cycle" type="checkbox" checked></label>
        <label>Время суток <output id="time-label">08:30</output><input id="world-time" type="range" min="0" max="24" step="0.05" value="8.5"></label>
        <label>Длительность суток <output id="day-length-value">25 мин</output><input id="day-length" type="range" min="5" max="120" step="5" value="25"></label>
        <label class="check-row"><span>Показывать солнце</span><input id="world-sun" type="checkbox"></label>
        <label>Сила притяжения <output id="world-gravity-value">9.8 м/с²</output><input id="world-gravity" type="range" min="0" max="30" step="0.1" value="9.8"></label>
        
        <label class="check-row"><span>Туман</span><input id="world-fog" type="checkbox" checked></label>
        <label>Плотность тумана <output id="fog-density-value">55%</output><input id="fog-density" type="range" min="0" max="100" step="1" value="55"></label>
        <label class="check-row"><span>Облака</span><input id="world-clouds" type="checkbox" checked></label>
        <label class="check-row"><span>Физика при создании</span><input id="world-physics" type="checkbox"></label>
        <label>Погода<select id="world-weather"><option value="auto">Авто (по карте)</option><option value="clear">Ясно</option><option value="rain">Дождь</option><option value="snow">Снегопад</option></select></label>
        <button class="outline-btn" data-world-apply="1">Применить</button>
      </div>`;
      const env=this.callbacks.getEnvironment?.()||{};
      this.byId('day-cycle').checked=env.dayCycle??true;this.byId('world-time').value=String((env.time??.35)*24);this.byId('day-length').value=String(env.dayLengthMinutes??25);this.byId('day-length-value').textContent=`${env.dayLengthMinutes??25} мин`;
      this.byId('world-sun').checked=!!env.sunVisible;if(this.byId('world-gravity'))this.byId('world-gravity').value=String(env.gravity??9.81);if(this.byId('world-gravity-value'))this.byId('world-gravity-value').textContent=`${Number(env.gravity??9.81).toFixed(1)} м/с²`;
      this.byId('world-fog').checked=env.fog??true;this.byId('fog-density').value=String(Math.round((env.fogDensity??.55)*100));
      this.byId('world-physics').checked=!!this.settings.physicsOnSpawn;this.byId('world-clouds').checked=env.clouds??true;this.byId('world-weather').value=env.weatherMode||'auto';this.updateTimeLabel();
    }
  }

  renderToolPanel(panel='blueprint'){
    const target=this.byId('tool-config');if(!target)return;
    const models=PROP_LIBRARY.filter(p=>!p.special&&!p.logicDeviceType&&p.key!=='LogicSpawner');
    const modelOptions=models.map(p=>`<option value="${p.key}">${p.label}</option>`).join('');
    if(panel==='blueprint'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">ЧЕРТЁЖ И РАБОТА С ОБЪЕКТАМИ</div>
        <div id="blueprint-tool-status" class="spawn-note">Активно: Перемещение / заморозка</div>
        <div class="spawn-note">Выбирай режим отдельной кнопкой с иконкой листа справа. Инструменты вынесены из этого окна, чтобы не закрывать обзор мира.</div>
        <div class="spawn-note">Провода подключаются отдельной кнопкой справа: нажми источник сигнала, затем устройство-получатель. Для двигателя и ротатора сначала выбери устройство, затем объект-цель.</div>
        <div id="blueprint-selection-count" class="spawn-note">Выбрано: 0</div>
      </section>`;
      this.setBlueprintAction(this.blueprintAction||'move',this.blueprintSelectionCount||0);
    }else if(panel==='engine'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">ДВИГАТЕЛЬ</div><div class="spawn-form">
        <label>Скорость, м/с <output id="engine-speed-value">3.0 м/с</output><input id="engine-speed" type="range" min="0.2" max="12" step="0.2" value="3"></label>
        <label>Ось движения<select id="engine-axis"><option value="x">X — влево / вправо</option><option value="y">Y — вверх / вниз</option><option value="z" selected>Z — вперёд / назад</option></select></label>
        <label>Направление<select id="engine-direction"><option value="1">В положительную сторону</option><option value="-1">В отрицательную сторону</option></select></label>
        <button class="primary-btn" data-place-device="LogicEngine">Поставить двигатель</button>
        <div class="spawn-note">После размещения: в режиме проводов сначала нажми двигатель, затем объект, который он будет двигать. Отдельно подключи источник сигнала к двигателю.</div>
      </div></section>`;
    }else if(panel==='button'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">КНОПКА</div><div class="spawn-form">
        <div class="spawn-note">Панель собрана из твоей модели panelka, нажимная часть — из nazalka. Нажми E, кликни мышью при пустых руках или используй мобильное взаимодействие — по проводу уйдёт импульс.</div>
        <button class="primary-btn" data-place-device="LogicButton">Поставить кнопку</button>
      </div></section>`;
    }else if(panel==='timer'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">ТАЙМЕР</div><div class="spawn-form">
        <label>Задержка, секунд<input id="timer-delay" type="number" min="0.05" max="600" step="0.05" value="2"></label>
        <button class="primary-btn" data-place-device="LogicTimer">Поставить таймер</button>
        <div class="spawn-note">Входной импульс запускает отсчёт. После заданной задержки таймер отправляет новый сигнал дальше по подключённым проводам.</div>
      </div></section>`;
    }else if(panel==='trigger'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">ТРИГГЕРНАЯ ЗОНА</div><div class="spawn-form">
        <div class="logic-size-grid"><label>Ширина X, м<input id="trigger-width" type="number" min="0.5" max="60" step="0.5" value="4"></label><label>Высота Y, м<input id="trigger-height" type="number" min="0.5" max="40" step="0.5" value="3"></label><label>Глубина Z, м<input id="trigger-depth" type="number" min="0.5" max="60" step="0.5" value="4"></label></div>
        <label>Реагирует на<select id="trigger-react"><option value="player">Игрока</option><option value="nexbots">Нексботов</option><option value="props">Предметы</option><option value="all">Всех</option></select></label>
        <label>Тип зоны<select id="trigger-effect"><option value="signal">Только сигнал</option><option value="damage">Постепенный урон + сигнал</option><option value="kill">Зона уничтожения + сигнал</option></select></label>
        <label id="trigger-damage-row" class="hidden">Урон в секунду<input id="trigger-damage" type="number" min="1" max="250" step="1" value="12"></label>
        <label class="check-label">Выход сигнала<input id="trigger-signal" type="checkbox" checked></label>
        <label>Сигнал<select id="trigger-signal-mode"><option value="onEnter">Один импульс при входе</option><option value="whileInside">Пока объект внутри</option></select></label>
        <label>Интервал сигнала, сек<input id="trigger-signal-interval" type="number" min="0.25" max="10" step="0.25" value="1"></label>
        <button class="primary-btn" data-create-trigger="1">Поставить триггер</button>
        <div class="spawn-note">Корпус датчика — маленькая nazalka у нижнего края зоны. Размер зоны настраивается отдельно по X, Y и Z.</div>
      </div></section>`;
    }else if(panel==='rotator'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">РОТАТОР</div><div class="spawn-form">
        <label>Ось вращения<select id="rotator-axis"><option value="y" selected>Y — вертикальная</option><option value="x">X — поперечная</option><option value="z">Z — продольная</option></select></label>
        <label>Угол поворота, градусов<input id="rotator-angle" type="number" min="-360" max="360" step="5" value="90"></label>
        <button class="primary-btn" data-place-device="LogicRotator">Поставить ротатор</button>
        <div class="spawn-note">Сначала подключи ротатор к объекту, который он должен вращать, затем подай сигнал на сам ротатор.</div>
      </div></section>`;
    }else if(panel==='gravity'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">НАСТРОЙКИ ГРАВИПУШКИ</div><div class="spawn-form">
        <div class="spawn-note">Захват удерживает предмет перед камерой. Колёсико мыши или кнопки + / − меняют дистанцию. Вторичная кнопка отпускает предмет с импульсом.</div>
        <label>Направление импульса<select id="tool-gravity-direction"><option value="camera">По направлению камеры</option><option value="x">+X — вправо</option><option value="-x">−X — влево</option><option value="y">+Y — вверх</option><option value="-y">−Y — вниз</option><option value="z">+Z</option><option value="-z">−Z</option></select></label>
        <label>Ось вращения<select id="tool-gravity-rotation-axis"><option value="x">X</option><option value="y" selected>Y</option><option value="z">Z</option></select></label>
        <label>Угол поворота<input id="tool-gravity-angle" type="number" min=1 max=180 value=45></label>
        <label>Сила отталкивания<input id="tool-gravity-push" type="range" min=1 max=24 value=8></label>
        <label>Сила импульса<input id="tool-gravity-impulse" type="range" min=4 max=60 value=28></label>
        <div class="spawn-note">Режимы переключаются отдельной кнопкой справа от экрана: захват, отталкивание, вращение и мощный импульс.</div>
      </div></section>`;
    }else if(panel==='sign'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">ТАБЛИЧКА</div><div class="spawn-form">
        <div class="spawn-note">Размести табличку через чертёж. Затем переключись на пустые руки, наведи на табличку и нажми E или кликни мышью. Поддерживаются обычный текст и эмодзи.</div>
        <button class="primary-btn" data-place-device="TextSign">Поставить табличку</button>
      </div></section>`;
    }else if(panel==='spawner'){
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">СПАВНЕР ОБЪЕКТОВ</div><div class="spawn-form">
        <div class="spawn-note">Компактный кубический корпус с отдельной текстурой панели. После размещения подай на него сигнал проводом.</div>
        <label>Что создавать<select id="spawner-type"><option value="prop">Предмет / проп</option><option value="nexbot">Нексбот</option></select></label>
        <label class="spawner-prop-field">Предмет<select id="spawner-model">${modelOptions}</select></label>
        <label class="spawner-nexbot-field hidden">Имя нексбота<input id="spawner-nexbot-name" type="text" maxlength="24" value="Нексбот"></label>
        <label class="spawner-nexbot-field hidden">Поведение нексбота<select id="spawner-nexbot-mode"><option value="stand">Стоит</option><option value="wander">Блуждает</option><option value="follow">Следует за игроком</option></select></label>
        <label>Запуск<select id="spawner-activation"><option value="signal">По сигналу</option><option value="timer">По таймеру</option><option value="both">Таймер + сигнал</option></select></label>
        <label>Интервал, секунд<input id="spawner-interval" type="number" min="1" max="120" step="1" value="5"></label>
        <label>Максимум одновременно<input id="spawner-limit" type="number" min="1" max="50" step="1" value="5"></label>
        <label>Дистанция появления<input id="spawner-offset" type="number" min="1" max="10" step="0.5" value="2.5"></label>
        <button class="primary-btn" data-create-spawner="1">Поставить спавнер</button>
      </div></section>`;
    }else{
      target.innerHTML=`<section class="tool-section"><div class="spawn-section-title">ИНСТРУМЕНТЫ</div><div class="spawn-note">Выбери устройство слева, задай параметры и поставь его через чертёж.</div></section>`;
    }
  }

  ensurePreviewRenderer(width=192,height=192){
    width=Math.max(96,Math.min(420,Math.round(width||192)));height=Math.max(96,Math.min(420,Math.round(height||192)));
    if(!this.previewRenderer){
      this.previewSurface=document.createElement('canvas');
      this.previewRenderer=new THREE.WebGLRenderer({canvas:this.previewSurface,antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
      this.previewRenderer.setPixelRatio(1);
      this.previewRenderer.outputColorSpace=THREE.SRGBColorSpace;
      this.previewRenderer.toneMapping=THREE.ACESFilmicToneMapping;
      this.previewRenderer.toneMappingExposure=1.0;
      this.previewScene=new THREE.Scene();this.previewScene.background=null;
      this.previewRenderer.setClearColor(0x000000,0);
      this.previewScene.add(new THREE.HemisphereLight(0xe9f1e6,0x354536,.82));
      const keyLight=new THREE.DirectionalLight(0xfff0d8,1.45);keyLight.position.set(3.5,5,4);this.previewScene.add(keyLight);
      const fill=new THREE.DirectionalLight(0xa8c9e8,.34);fill.position.set(-4,2,-3);this.previewScene.add(fill);
      const rim=new THREE.DirectionalLight(0xffffff,.16);rim.position.set(0,3,-5);this.previewScene.add(rim);
      this.previewCamera=new THREE.PerspectiveCamera(34,width/height,.01,300);
    }
    if(this.previewSurface.width!==width||this.previewSurface.height!==height)this.previewRenderer.setSize(width,height,false);
    this.previewCamera.aspect=width/height;this.previewCamera.updateProjectionMatrix();
  }
  drawPreviewToCanvas(canvas){
    if(!canvas?.isConnected||!this.previewRenderer)return;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    try{ctx.drawImage(this.previewSurface,0,0,canvas.width,canvas.height);}catch{}
  }
  observePropThumbnails(root){
    const images=root.querySelectorAll('img[data-model-preview]');
    if(!images.length)return;
    if(typeof IntersectionObserver==='undefined'){
      for(const image of images)this.requestModelPreview(image.dataset.modelPreview,image,{width:192,height:192,cacheKey:`prop:${image.dataset.modelPreview}`});
      return;
    }
    this.propPreviewObserver=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const image=entry.target;this.propPreviewObserver?.unobserve(image);
        this.requestModelPreview(image.dataset.modelPreview,image,{width:192,height:192,cacheKey:`prop:${image.dataset.modelPreview}`});
      }
    },{root:this.byId('spawn-content'),rootMargin:'100px',threshold:.01});
    for(const image of images){if(!image.hasAttribute('src'))this.propPreviewObserver.observe(image);}
  }
  requestModelPreview(key,target,{width=192,height=192,cacheKey=null}={}){
    if(!key||!target)return;
    const cached=cacheKey?this.previewImageCache.get(cacheKey):null;
    if(cached){
      if(target.tagName==='CANVAS'){
        const image=new Image();image.onload=()=>{if(!target.isConnected)return;const ctx=target.getContext('2d');ctx?.clearRect(0,0,target.width,target.height);ctx?.drawImage(image,0,0,target.width,target.height);};image.src=cached;
      }else target.src=cached;
      return;
    }
    const queueKey=cacheKey||`preview:${key}:${width}x${height}`;
    const pending=this.previewPending.get(queueKey);
    if(pending){pending.targets.push(target);return;}
    this.previewPending.set(queueKey,{key,targets:[target],width,height,cacheKey});
    this.previewQueue.push(queueKey);this.processPreviewQueue();
  }
  async processPreviewQueue(){
    if(this.previewBusy)return;this.previewBusy=true;
    try{
      while(this.previewQueue.length){
        const queueKey=this.previewQueue.shift(),job=this.previewPending.get(queueKey);if(!job)continue;
        const {key,width,height,cacheKey,targets}=job;
        const previewMaterials=[];
        if(!targets.some(target=>target?.isConnected)){this.previewPending.delete(queueKey);continue;}
        try{
          const object=await this.callbacks.onPropPreview?.(key);
          if(!object)throw new Error(`Модель ${key} не загружена`);
          this.ensurePreviewRenderer(width,height);
          if(this.previewGroup){this.previewScene.remove(this.previewGroup);this.previewGroup=null;}
          const group=new THREE.Group();object.traverse(node=>{if(node.isMesh&&node.material){const cloneMaterial=material=>{if(!material)return material;const clone=material.clone?.()||material;if(clone!==material)previewMaterials.push(clone);return clone;};node.material=Array.isArray(node.material)?node.material.map(cloneMaterial):cloneMaterial(node.material);}});group.add(object);this.previewGroup=group;this.previewScene.add(group);
          group.updateMatrixWorld(true);
          const bounds=new THREE.Box3().setFromObject(group);
          if(bounds.isEmpty())throw new Error(`Модель ${key} не содержит геометрии`);
          const center=bounds.getCenter(new THREE.Vector3());group.position.sub(center);group.rotation.y=-.48;group.updateMatrixWorld(true);
          const fitted=new THREE.Box3().setFromObject(group),sphere=fitted.getBoundingSphere(new THREE.Sphere());
          const radius=Math.max(sphere.radius,.05),halfFov=THREE.MathUtils.degToRad(this.previewCamera.fov*.5);
          const distance=radius/Math.sin(halfFov)*1.24;
          this.previewCamera.position.set(distance*.88,distance*.58,distance*1.22);this.previewCamera.lookAt(0,0,0);
          this.previewCamera.near=Math.max(.01,distance/1000);this.previewCamera.far=Math.max(300,distance*5);this.previewCamera.updateProjectionMatrix();
          this.previewRenderer.setClearColor(0x000000,0);this.previewRenderer.clear(true,true,true);this.previewRenderer.render(this.previewScene,this.previewCamera);
          const dataUrl=this.previewSurface.toDataURL('image/png');if(cacheKey)this.previewImageCache.set(cacheKey,dataUrl);
          for(const target of targets){
            if(!target?.isConnected)continue;
            if(target.tagName==='CANVAS')this.drawPreviewToCanvas(target);
            else target.src=dataUrl;
          }
          this.previewScene.remove(group);this.previewGroup=null;
          // Yield between models so opening a large spawn catalogue does not lock the main thread.
          await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
        }catch(error){
          console.warn('3D model thumbnail failed:',key,error);
          // Keep the thumbnail transparent and empty if the actual GLB render fails.
          for(const target of targets){if(target?.isConnected){
            if(target.tagName==='CANVAS')target.getContext('2d')?.clearRect(0,0,target.width,target.height);
            else target.removeAttribute('src');
            // Never substitute stale flat prop art: the catalogue uses the real model render.
            target.parentElement?.classList.add('no-preview');
          }}
        }finally{for(const material of previewMaterials)material.dispose?.();this.previewPending.delete(queueKey);}
      }
    }finally{this.previewBusy=false;if(this.previewQueue.length)this.processPreviewQueue();}
  }
  async renderLivePreview(key,canvas){
    if(!canvas)return;
    const ratio=(canvas.width||320)/Math.max(1,canvas.height||200);
    const width=ratio>=1?420:Math.max(128,Math.round(300*ratio));
    const height=ratio>=1?Math.max(128,Math.round(420/ratio)):300;
    this.requestModelPreview(key,canvas,{width,height,cacheKey:null});
  }
  async renderWeaponPreview(canvas){return this.renderLivePreview('vintar',canvas);}

  updateTimeLabel(){const el=this.byId('time-label');const hours=Number(this.byId('world-time')?.value??8.5);if(el){const h=Math.floor(hours)%24,m=Math.round((hours-h)*60);el.textContent=`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;}}
  handleSpawnClick(e){
    const gravityMode=e.target.closest('[data-gravity-mode]');if(gravityMode){this.callbacks.onGravityMode?.(gravityMode.dataset.gravityMode);this.setGravityMode(gravityMode.dataset.gravityMode);return;}
    const toolPanel=e.target.closest('[data-tool-panel]');if(toolPanel){this.activeToolPanel=toolPanel.dataset.toolPanel;this.renderSpawnTab('tools');return;}
    const category=e.target.closest('[data-category]');if(category){this.spawnCategory=category.dataset.category;this.renderSpawnTab('props');return;}
    const addInventory=e.target.closest('[data-add-inventory]');if(addInventory){this.callbacks.onInventoryAdd?.(addInventory.dataset.addInventory,1);return;}
    const prop=e.target.closest('[data-spawn-prop]');if(prop){const key=prop.dataset.spawnProp;if(key){this.callbacks.onSpawnProp?.(key);this.setSpawnOpen(false);}return;}
    if(e.target.closest('[data-equip-weapon]')){this.markNoInventoryWeaponAvailable('vintar');this.callbacks.onEquipWeapon?.();this.selectToolButton('vintar-btn');this.setSpawnOpen(false);return;}
    if(e.target.closest('[data-equip-gravity]')){this.markNoInventoryWeaponAvailable('gravipistol');this.callbacks.onEquipGravityPistol?.();this.selectToolButton('gravipistol-btn');this.setSpawnOpen(false);return;}
    if(e.target.closest('[data-equip-blueprint]')){this.callbacks.onToolMode?.('blueprint');this.selectToolButton('blueprint-btn');return;}
    const blueprint=e.target.closest('[data-blueprint-action]');if(blueprint){this.callbacks.onToolMode?.('blueprint');this.callbacks.onBlueprintAction?.(blueprint.dataset.blueprintAction);this.setToolName('Чертёж');return;}
    if(e.target.closest('[data-blueprint-commit=\"group\"]')){this.callbacks.onBlueprintCommit?.('group');return;}
    if(e.target.closest('[data-blueprint-commit=\"clear\"]')){this.callbacks.onBlueprintCommit?.('clear');return;}
    if(e.target.closest('[data-blueprint-freeze]')){this.callbacks.onToolAction?.('freeze');return;}
    if(e.target.closest('[data-start-wire]')){this.callbacks.onWireStart?.();return;}
    if(e.target.closest('[data-create-trigger]')){const values=this.readLogicConfig('LogicTrigger');this.callbacks.onSpawnProp?.('LogicTrigger',{logicConfig:values});return;}
    const device=e.target.closest('[data-place-device]');if(device){const key=device.dataset.placeDevice;this.callbacks.onSpawnProp?.(key,{logicConfig:this.readLogicConfig(key)});return;}
    if(e.target.closest('[data-create-spawner]')){const values={type:this.byId('spawner-type').value,modelKey:this.byId('spawner-model').value,name:this.byId('spawner-nexbot-name').value,mode:this.byId('spawner-nexbot-mode').value,interval:Number(this.byId('spawner-interval').value),maxAlive:Number(this.byId('spawner-limit').value),offset:Number(this.byId('spawner-offset').value),activation:this.byId('spawner-activation').value};this.callbacks.onCreateSpawner?.(values);return;}
    if(e.target.closest('[data-add-nexbot]')){this.createNexbotFromForm();return;}
    if(e.target.closest('[data-world-apply]')){this.applyWorldSettings();return;}
  }
  readLogicConfig(key){
    if(key==='LogicEngine')return {speed:Number(this.byId('engine-speed')?.value||3),axis:this.byId('engine-axis')?.value||'z',direction:Number(this.byId('engine-direction')?.value||1)};
    if(key==='LogicTimer')return {delay:Number(this.byId('timer-delay')?.value||2)};
    if(key==='LogicRotator')return {axis:this.byId('rotator-axis')?.value||'y',angle:Number(this.byId('rotator-angle')?.value||90)};
    if(key==='LogicTrigger')return {size:{x:Number(this.byId('trigger-width')?.value||4),y:Number(this.byId('trigger-height')?.value||3),z:Number(this.byId('trigger-depth')?.value||4)},reactTo:this.byId('trigger-react')?.value||'player',effect:this.byId('trigger-effect')?.value||'signal',damagePerSecond:Number(this.byId('trigger-damage')?.value||12),signalEnabled:!!this.byId('trigger-signal')?.checked,signalMode:this.byId('trigger-signal-mode')?.value||'onEnter',signalInterval:Number(this.byId('trigger-signal-interval')?.value||1)};
    return {};
  }

  handleSpawnChange(e){
    if(e.target.id==='spawner-type'){document.querySelectorAll('.spawner-prop-field').forEach(el=>el.classList.toggle('hidden',e.target.value!=='prop'));document.querySelectorAll('.spawner-nexbot-field').forEach(el=>el.classList.toggle('hidden',e.target.value!=='nexbot'));}
    if(e.target.id==='trigger-effect'){const row=this.byId('trigger-damage-row');if(row)row.classList.toggle('hidden',e.target.value==='signal');const signal=this.byId('trigger-signal');if(signal&&e.target.value==='signal'){signal.checked=true;signal.disabled=true;}else if(signal){signal.disabled=false;}}
    if(['tool-gravity-direction','tool-gravity-rotation-axis','tool-gravity-angle','tool-gravity-push','tool-gravity-impulse'].includes(e.target.id))this.applyGravityToolSettings();
    if(e.target.id==='engine-speed'){const out=this.byId('engine-speed-value');if(out)out.textContent=`${Number(e.target.value).toFixed(1)} м/с`;}
    if(e.target.id==='world-time')this.updateTimeLabel();
    if(e.target.id==='world-gravity'){const out=this.byId('world-gravity-value');if(out)out.textContent=`${Number(e.target.value).toFixed(1)} м/с²`;}
    if(e.target.id==='day-length'){const out=this.byId('day-length-value');if(out)out.textContent=`${e.target.value} мин`;}
    if(e.target.id==='fog-density'){const out=this.byId('fog-density-value');if(out)out.textContent=`${e.target.value}%`;}
    if(e.target.id==='nexbot-hp'){const out=this.byId('nexbot-hp-value');if(out)out.textContent=`${e.target.value} HP`;}
    if(e.target.id==='nexbot-size'){const out=this.byId('nexbot-size-value');if(out)out.textContent=`${Number(e.target.value).toFixed(1)}×`;}
    if(e.target.id==='world-physics'){this.settings.physicsOnSpawn=e.target.checked;this.saves.saveSettings(this.settings);this.callbacks.onSettingsChange?.(this.settings);}
  }
  applyGravityToolSettings(){const axis=this.byId('tool-gravity-rotation-axis')?.value||'y',angle=Number(this.byId('tool-gravity-angle')?.value||45);this.callbacks.onGravityDirection?.(this.byId('tool-gravity-direction')?.value||'camera');this.callbacks.onGravityRotation?.(axis,angle);this.callbacks.onGravityTuning?.(Number(this.byId('tool-gravity-push')?.value||8),Number(this.byId('tool-gravity-impulse')?.value||28));}
  handleWorldInput(e){
    if(e.target.id==='world-time')this.updateTimeLabel();
    if(e.target.id==='world-gravity'){const out=this.byId('world-gravity-value');if(out)out.textContent=`${Number(e.target.value).toFixed(1)} м/с²`;}
    if(e.target.id==='day-length'){const out=this.byId('day-length-value');if(out)out.textContent=`${e.target.value} мин`;}
    if(e.target.id==='fog-density'){const out=this.byId('fog-density-value');if(out)out.textContent=`${e.target.value}%`;}
    if(e.target.id==='nexbot-hp'){const out=this.byId('nexbot-hp-value');if(out)out.textContent=`${e.target.value} HP`;}
    if(e.target.id==='nexbot-size'){const out=this.byId('nexbot-size-value');if(out)out.textContent=`${Number(e.target.value).toFixed(1)}×`;}
  }
  applyWorldSettings(){
    const values={dayCycle:this.byId('day-cycle').checked,time:Number(this.byId('world-time').value)/24,dayLengthMinutes:Number(this.byId('day-length').value),sunVisible:this.byId('world-sun').checked,pointLights:0,gravity:Number(this.byId('world-gravity')?.value??9.81),fog:this.byId('world-fog').checked,fogDensity:Number(this.byId('fog-density').value)/100,clouds:this.byId('world-clouds')?.checked??true,weatherMode:this.byId('world-weather')?.value||'auto'};
    this.settings.physicsOnSpawn=this.byId('world-physics').checked;this.saves.saveSettings(this.settings);this.callbacks.onWorldSettings?.(values);this.callbacks.onSettingsChange?.(this.settings);this.toast('Настройки мира применены');
  }
  async createNexbotFromForm(){const file=this.byId('nexbot-image')?.files?.[0];let imageData='';if(file){if(file.size>5_000_000){this.toast('Исходное изображение должно быть меньше 5 МБ');return;}imageData=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement('canvas');const scale=Math.min(1,512/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL('image/jpeg',.78));};img.onerror=()=>resolve('');img.src=reader.result;};reader.onerror=()=>resolve('');reader.readAsDataURL(file);});}this.callbacks.onAddNexbot?.({name:this.byId('nexbot-name')?.value||'Нексбот',imageData,mode:this.byId('nexbot-mode')?.value||'stand',hp:Number(this.byId('nexbot-hp')?.value||100),maxHp:Number(this.byId('nexbot-hp')?.value||100),size:Number(this.byId('nexbot-size')?.value||1)});}
}
