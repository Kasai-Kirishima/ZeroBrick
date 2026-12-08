import * as THREE from 'three';

const clamp=(value,min,max)=>THREE.MathUtils.clamp(Number(value)||0,min,max);
const KEY_AXIS=new THREE.Vector3(0,1,0);
const TRIGGER_TARGETS=new Set(['player','nexbots','props','all']);
const DEVICE_SIGNAL_SOURCES=new Set(['button','trigger','timer']);
const DEVICE_SIGNAL_TARGETS=new Set(['engine','rotator','timer','spawner']);

/** Trigger volumes, signal routing and compact prop/Nexbot spawners. */
export class WorldLogicSystem {
  constructor(world,player,nexbots,ui,getSettings=()=>({})){
    this.world=world;this.player=player;this.nexbots=nexbots;this.ui=ui;this.getSettings=getSettings;
    this.zones=[];this.wires=[];this.devices=new Map();this.wireMode=false;this.wireSelection=null;this.blueprintVisible=false;this.deviceClock=0;this._deviceTargets=[];this._deviceRaycaster=new THREE.Raycaster();this._deviceNdc=new THREE.Vector2(0,0);this._deviceBox=new THREE.Box3();this._deviceDirection=new THREE.Vector3();
    this._playerBox=new THREE.Box3();this._entityBox=new THREE.Box3();this._otherBox=new THREE.Box3();
    this._spawnCounts=new Map();this._spawners=[];this._triggerClock=0;this._spawnerClock=0;this._wireClock=0;this._cleanupClock=0;
    this._wireRaycaster=new THREE.Raycaster();this._wireNdc=new THREE.Vector2();this._wireTargets=[];
    this._wireBounds=new THREE.Box3();this._wireStart=new THREE.Vector3();this._wireEnd=new THREE.Vector3();
  }

  createTrigger(config={},quiet=false){
    const size={x:clamp(config.size?.x??config.width??4,.5,60),y:clamp(config.size?.y??config.height??3,.5,40),z:clamp(config.size?.z??config.depth??4,.5,60)};
    const forward=this.player.getForward(new THREE.Vector3());
    const position=config.position?new THREE.Vector3(config.position.x,config.position.y,config.position.z):this.player.position.clone().addScaledVector(forward,5).add(new THREE.Vector3(0,size.y*.5,0));
    const geometry=new THREE.BoxGeometry(size.x,size.y,size.z);
    const zoneEffect=config.effect==='signal'?'signal':config.effect==='kill'?'kill':'damage';
    const signalOnly=zoneEffect==='signal';
    const material=new THREE.MeshBasicMaterial({color:signalOnly?0x35cbe9:zoneEffect==='kill'?0xff4545:0xffb347,transparent:true,opacity:.13,depthWrite:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geometry,material);mesh.position.copy(position);mesh.name='TriggerZone';mesh.renderOrder=3;
    const id=config.id||globalThis.crypto?.randomUUID?.()||`${Date.now()}_${Math.random()}`;
    mesh.userData={kind:'logic-trigger',id,anchorPropId:config.anchorPropId||null};
    const edges=new THREE.LineSegments(new THREE.EdgesGeometry(geometry),new THREE.LineBasicMaterial({color:signalOnly?0x48d9ff:zoneEffect==='kill'?0xff5555:0xffca70,transparent:true,opacity:.9,depthWrite:false}));mesh.add(edges);
    this.world.scene.add(mesh);
    const zone={
      id,mesh,size,sizeVector:new THREE.Vector3(size.x,size.y,size.z),box:new THREE.Box3(),
      reactTo:TRIGGER_TARGETS.has(config.reactTo)?config.reactTo:'player',
      effect:zoneEffect,
      damagePerSecond:clamp(config.damagePerSecond??12,1,250),
      signalEnabled:signalOnly||config.signalEnabled!==false,signalFlash:0,baseColor:signalOnly?0x35cbe9:zoneEffect==='kill'?0xff4545:0xffb347,
      signalMode:config.signalMode==='whileInside'?'whileInside':'onEnter',
      signalInterval:clamp(config.signalInterval??1,.25,10),signalCooldown:0,
      anchorPropId:config.anchorPropId||null,localOffset:new THREE.Vector3(0,size.y*.5,0),inside:new Set(),accumulators:new Map()
    };
    zone.box.setFromCenterAndSize(mesh.position,zone.sizeVector);this.zones.push(zone);
    if(!quiet)this.ui?.toast(zone.signalEnabled?'Триггер создан · выход сигнала включён':'Триггерная зона создана');
    return zone;
  }

  removeTrigger(zone){
    if(!zone)return;
    for(const wire of [...this.wires])if(wire.triggerId===zone.id)this.removeWire(wire);
    this.world.scene.remove(zone.mesh);zone.mesh.geometry?.dispose?.();zone.mesh.material?.dispose?.();
    for(const child of zone.mesh.children){child.geometry?.dispose?.();child.material?.dispose?.();}
    zone.accumulators.clear();zone.inside.clear();this.zones=this.zones.filter(z=>z!==zone);
  }

  beginWireMode(){
    if(!this.world.props.some(p=>p.userData?.logicDeviceType||p.userData?.isSpawner)&&!this.zones.length){this.ui?.toast('Сначала размести электрическое устройство');return false;}
    this.wireMode=true;this.wireSelection=null;this.setBlueprintVisible(true);
    this.ui?.toast('Провод: нажми источник сигнала, затем устройство; для двигателя/ротатора — сначала устройство, затем двигаемый объект');
    return true;
  }

  cancelWireMode(message='Соединение отменено'){
    this.wireMode=false;this.wireSelection=null;if(message)this.ui?.toast(message);
  }

  setBlueprintVisible(value){
    this.blueprintVisible=!!value;
    for(const wire of this.wires){if(wire.line)wire.line.visible=this.blueprintVisible||this.wireMode;if(wire.pulse)wire.pulse.visible=(this.blueprintVisible||this.wireMode)&&!!wire.pulseActive;}
  }

  resolveWireTarget(node){
    let root=node;while(root&&root!==this.world.scene&&!root.userData?.kind&&!root.userData?.logicDeviceType&&!root.userData?.isSpawner)root=root.parent;
    if(root?.userData?.kind==='logic-trigger')return {type:'trigger',id:root.userData.anchorPropId||root.userData.id,zoneId:root.userData.id,root};
    if(root?.userData?.logicDeviceType)return {type:'device',id:root.userData.id,deviceType:root.userData.logicDeviceType,root};
    if(root?.userData?.isSpawner)return {type:'spawner',id:root.userData.id,root};
    if(root?.userData?.kind==='prop')return {type:'prop',id:root.userData.id,root};
    return null;
  }

  handleWirePointer(event,camera,canvas){
    if(!this.wireMode||event?.button!==0)return false;
    const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return true;
    this._wireNdc.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
    this._wireRaycaster.setFromCamera(this._wireNdc,camera);this._wireTargets.length=0;
    for(const zone of this.zones)this._wireTargets.push(zone.mesh);
    for(const prop of this.world.props)if(!prop.userData?.ghost)this._wireTargets.push(prop);
    const hits=this._wireRaycaster.intersectObjects(this._wireTargets,true);let target=null;
    for(const hit of hits){target=this.resolveWireTarget(hit.object);if(target)break;}
    if(!target){this.ui?.toast('Нажми на устройство или объект');return true;}
    if(!this.wireSelection){
      const isActuator=target.type==='device'&&['engine','rotator'].includes(target.deviceType);
      const isSource=target.type==='trigger'||(target.type==='device'&&['button','timer','trigger'].includes(target.deviceType));
      if(!isActuator&&!isSource){this.ui?.toast('Начни с кнопки, нижнего разъёма триггера, таймера, двигателя или ротатора');return true;}
      this.wireSelection=target;
      this.ui?.toast(isActuator?'Устройство выбрано · теперь нажми объект, который оно будет двигать':'Источник выбран · теперь нажми двигатель, таймер, ротатор или спавнер');
      return true;
    }
    const first=this.wireSelection;let ok=false;
    if(first.type==='device'&&['engine','rotator'].includes(first.deviceType)){
      if(target.type!=='prop'&&!(target.type==='device'&&target.id!==first.id)){this.ui?.toast('Для двигателя или ротатора выбери целевой объект');return true;}
      ok=this.connectDeviceTarget(first.id,target.id);
    }else{
      const targetCanReceive=target.type==='spawner'||(target.type==='device'&&['engine','rotator','timer'].includes(target.deviceType));
      if(!targetCanReceive){this.ui?.toast('Источник сигнала подключается к двигателю, таймеру, ротатору или спавнеру');return true;}
      ok=this.connectDeviceSignal(first.id,target.id);
    }
    if(ok){this.wireMode=false;this.wireSelection=null;this.setBlueprintVisible(true);}
    return true;
  }

  makeDeviceWire(fromId,toId,wireType='signal'){
    const duplicate=this.wires.some(w=>w.deviceWire&&w.fromId===fromId&&w.toId===toId&&w.wireType===wireType);
    if(duplicate){this.ui?.toast('Такая связь уже существует');return false;}
    const geometry=new THREE.BufferGeometry();const segments=20;
    geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array((segments+1)*3),3));
    const material=new THREE.LineBasicMaterial({color:wireType==='target'?0xf3bd61:0x54d8f4,transparent:true,opacity:.96,depthTest:false,depthWrite:false});
    const line=new THREE.Line(geometry,material);line.name='LogicDeviceWire';line.frustumCulled=false;line.renderOrder=4;line.visible=this.blueprintVisible||this.wireMode;line.userData={kind:'logic-wire'};this.world.scene.add(line);
    const pulse=new THREE.Mesh(new THREE.SphereGeometry(.055,7,6),new THREE.MeshBasicMaterial({color:0xd9fbff,depthTest:true,depthWrite:false}));pulse.visible=false;pulse.renderOrder=5;this.world.scene.add(pulse);
    const wire={id:globalThis.crypto?.randomUUID?.()||`devicewire_${Date.now()}_${Math.random()}`,deviceWire:true,fromId,toId,wireType,line,pulse,segments,pulseActive:false,pulseProgress:0,pulseQueue:0,startPoint:new THREE.Vector3(),endPoint:new THREE.Vector3()};
    this.wires.push(wire);this.updateWire(wire);return true;
  }

  wouldCreateSignalCycle(fromId,toId){
    if(fromId===toId)return true;
    const stack=[toId],seen=new Set();
    while(stack.length){
      const id=stack.pop();if(id===fromId)return true;if(seen.has(id))continue;seen.add(id);
      for(const wire of this.wires)if(wire.deviceWire&&wire.wireType==='signal'&&wire.fromId===id)stack.push(wire.toId);
    }
    return false;
  }

  connectDeviceSignal(fromId,toId){
    const source=this.devices.get(fromId)||this.world.props.find(p=>p.userData?.id===fromId)||this.zones.find(z=>z.id===fromId);
    const target=this.devices.get(toId)||this.world.props.find(p=>p.userData?.id===toId);
    const sourceType=source?.userData?.logicDeviceType|| (this.zones.some(z=>z.id===fromId)?'trigger':null);
    const targetType=target?.userData?.logicDeviceType||(target?.userData?.isSpawner?'spawner':null);
    if(!source||!target||!DEVICE_SIGNAL_SOURCES.has(sourceType)||!DEVICE_SIGNAL_TARGETS.has(targetType)){this.ui?.toast('Неподходящие разъёмы для сигнального провода');return false;}
    if(this.wouldCreateSignalCycle(fromId,toId)){this.ui?.toast('Такое соединение создаст бесконечный цикл сигнала');return false;}
    const ok=this.makeDeviceWire(fromId,toId,'signal');if(ok)this.ui?.toast('Сигнальный провод подключён');return ok;
  }

  connectDeviceTarget(deviceId,targetId){
    const device=this.devices.get(deviceId)||this.world.props.find(p=>p.userData?.id===deviceId);
    const target=this.devices.get(targetId)||this.world.props.find(p=>p.userData?.id===targetId);
    const type=device?.userData?.logicDeviceType;
    if(!device||!target||!['engine','rotator'].includes(type)||device===target){this.ui?.toast('Неверное подключение объекта');return false;}
    const existing=this.wires.filter(w=>w.deviceWire&&w.wireType==='target'&&w.fromId===deviceId&&w.toId!==targetId);
    for(const wire of existing)this.removeWire(wire);
    if(existing.length)device.userData.logicTargetId=null;
    const ok=this.makeDeviceWire(deviceId,targetId,'target');
    if(ok){device.userData.logicTargetId=targetId;this.ui?.toast('Объект подключён к устройству');}
    return ok;
  }

  registerDevice(prop,config={}){
    const type=prop?.userData?.logicDeviceType;if(!type)return null;
    const d=prop.userData;const defaults={engine:{speed:3,axis:'z',direction:1},button:{},timer:{delay:2},trigger:{size:{x:4,y:3,z:4},reactTo:'player',effect:'signal',damagePerSecond:12,signalEnabled:true,signalMode:'onEnter',signalInterval:1},rotator:{axis:'y',angle:90},sign:{text:''}};
    const prior=d.logicConfig||{};
    d.logicConfig={...(defaults[type]||{}),...prior,...(config||{})};
    if(type==='trigger'){d.logicConfig.size={...(defaults.trigger.size),...(prior.size||{}),...(config.size||{})};}
    this.devices.set(d.id,prop);
    if(type==='button'){
      prop.userData.buttonCap=prop.getObjectByName('LogicButtonCap')||null;
      prop.userData.buttonRestY=prop.userData.buttonCap?.position.y??0;
    }
    if(type==='trigger'&&!prop.getObjectByName('LogicTriggerSocket')){
      const socket=new THREE.Mesh(new THREE.SphereGeometry(.045,10,8),new THREE.MeshBasicMaterial({color:0x55dff5,emissive:0x167b92,emissiveIntensity:.8,depthTest:false}));socket.name='LogicTriggerSocket';socket.position.set(0,-.09,0);socket.renderOrder=6;prop.add(socket);
    }
    if(type==='trigger'&&!this.zones.some(z=>z.anchorPropId===d.id)){
      const cfg=d.logicConfig;this.createTrigger({...cfg,size:cfg.size||{x:4,y:3,z:4},effect:cfg.effect||'signal',reactTo:cfg.reactTo||'player',position:{x:prop.position.x,y:prop.position.y+(Number(cfg.size?.y)||3)*.5,z:prop.position.z},anchorPropId:d.id},true);
    }
    if(type==='sign')this.renderSign(prop,d.signText||d.logicConfig.text||'');
    return prop;
  }

  registerExistingDevices(){
    for(const prop of this.world.props){if(prop.userData?.logicDeviceType)this.registerDevice(prop,prop.userData.logicConfig||{});}
  }

  emitDeviceSignal(fromId,sourceKey='signal'){
    let delivered=0;
    for(const wire of this.wires){if(!wire.deviceWire||wire.wireType!=='signal'||wire.fromId!==fromId)continue;
      const target=this.devices.get(wire.toId)||this.world.props.find(p=>p.userData?.id===wire.toId);if(!target)continue;
      const type=target.userData?.logicDeviceType;
      wire.pulseQueue=Math.min(12,(wire.pulseQueue||0)+1);delivered++;
      if(type==='timer'){
        target.userData.timerQueue||=[];if(target.userData.timerQueue.length<32){target.userData.timerQueue.push(this.deviceClock+clamp(target.userData.logicConfig?.delay??2,.05,600));target.userData.timerQueue.sort((a,b)=>a-b);}
        target.userData.signalFlash=.25;
      }else if(type==='engine'||type==='rotator')this.activateDevice(target,sourceKey);
      else if(target.userData?.isSpawner){target.userData.signalPending=Math.min(12,(target.userData.signalPending||0)+1);target.userData.lastSignalSource=sourceKey;}
    }
    return delivered;
  }

  activateDevice(prop,sourceKey='interact'){
    const d=prop?.userData||{},type=d.logicDeviceType;if(!type)return false;
    if(type==='button'){
      d.buttonPressedUntil=this.deviceClock+.18;this.emitDeviceSignal(d.id,sourceKey);return true;
    }
    if(type==='engine'){
      d.motorRunning=!d.motorRunning;d.signalFlash=.25;
      const target=this.world.props.find(p=>p.userData?.id===d.logicTargetId);
      if(target){target.userData.physicsEnabled=true;target.userData.frozen=false;target.userData.sleeping=false;target.userData._stableTimer=0;target.userData.velocity||=new THREE.Vector3();}
      return true;
    }
    if(type==='rotator'){
      const target=this.world.props.find(p=>p.userData?.id===d.logicTargetId);if(!target)return false;
      const config=d.logicConfig||{},axis=['x','y','z'].includes(config.axis)?config.axis:'y';
      const start=target.quaternion.clone(),delta=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(axis==='x'?1:0,axis==='y'?1:0,axis==='z'?1:0),THREE.MathUtils.degToRad(clamp(config.angle??90,-360,360)));
      target.userData.angularVelocity?.set?.(0,0,0);target.userData.sleeping=false;target.userData._stableTimer=0;
      d.rotationTask={targetId:target.userData.id,start,target:start.clone().multiply(delta),elapsed:0,duration:Math.max(.18,Math.abs(THREE.MathUtils.degToRad(clamp(config.angle??90,-360,360)))/2.6)};d.signalFlash=.25;return true;
    }
    return false;
  }

  interact(camera,event=null,canvas=null){
    if(event&&canvas&&document.pointerLockElement!==canvas){const rect=canvas.getBoundingClientRect();if(rect.width&&rect.height)this._deviceNdc.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);else this._deviceNdc.set(0,0);}else this._deviceNdc.set(0,0);
    this._deviceRaycaster.setFromCamera(this._deviceNdc,camera);this._deviceRaycaster.far=2.8;this._deviceTargets.length=0;
    for(const prop of this.world.props){
      if(!prop.userData?.logicDeviceType||prop.userData?.ghost)continue;
      // A button is activated only through its raised cap, never by clicking the surrounding panel.
      if(prop.userData.logicDeviceType==='button'&&prop.userData.buttonCap)this._deviceTargets.push(prop.userData.buttonCap);
      else this._deviceTargets.push(prop);
    }
    const hits=this._deviceRaycaster.intersectObjects(this._deviceTargets,true);if(!hits.length)return false;
    let prop=hits[0].object;while(prop&&prop!==this.world.scene&&!prop.userData?.logicDeviceType)prop=prop.parent;
    if(!prop)return false;
    const type=prop.userData.logicDeviceType;
    if(type==='button'){this.activateDevice(prop,'button');this.ui?.toast('Кнопка нажата · сигнал отправлен');return true;}
    if(type==='sign'){
      const value=window.prompt('Текст таблички (можно использовать эмодзи):',prop.userData.signText||'');
      if(value!==null){prop.userData.signText=String(value).slice(0,160);this.renderSign(prop,prop.userData.signText);this.ui?.toast('Табличка обновлена');}return true;
    }
    return false;
  }

  renderSign(prop,text=''){
    prop.userData.signCanvasTexture?.dispose?.();prop.userData.signCanvasTexture=null;
    const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=512;const ctx=canvas.getContext('2d');
    if(!ctx)return;ctx.clearRect(0,0,1024,512);ctx.fillStyle='rgb(165,170,171)';ctx.fillRect(8,8,1008,496);ctx.strokeStyle='#343b3f';ctx.lineWidth=14;ctx.strokeRect(8,8,1008,496);
    ctx.fillStyle='#1d2428';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 58px system-ui, sans-serif';
    const words=String(text||'').split(/\s+/).filter(Boolean),lines=[];let line='';
    for(const word of words){const candidate=line?`${line} ${word}`:word;if(ctx.measureText(candidate).width>900&&line){lines.push(line);line=word;}else line=candidate;}
    if(line)lines.push(line);const visible=lines.slice(0,5);visible.forEach((value,i)=>ctx.fillText(value,512,256+(i-(visible.length-1)/2)*82,900));
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=Math.min(8,this.world.renderer.capabilities.getMaxAnisotropy());
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:false,side:THREE.DoubleSide,depthWrite:true,toneMapped:false});
    // The GLB plaque is about 1.8 m wide after normalization. This plane is placed directly on its +Z face.
    let face=prop.getObjectByName('UserTextFace');if(!face){face=new THREE.Mesh(new THREE.PlaneGeometry(1.72,.84),material);face.name='UserTextFace';face.position.set(0,.44,.0385);face.renderOrder=2;prop.add(face);}else{face.material.dispose();face.material=material;}
    prop.userData.signCanvasTexture=texture;prop.userData.signFace=face;
  }

  updateDevices(dt){
    this.deviceClock+=dt;
    for(const prop of this.devices.values()){
      if(!prop.parent)continue;const d=prop.userData,type=d.logicDeviceType,config=d.logicConfig||{};
      if(type==='button'&&d.buttonCap){const pressed=this.deviceClock<(d.buttonPressedUntil||0);const targetY=(d.buttonRestY??d.buttonCap.position.y)-(pressed?.008:0);d.buttonCap.position.y=THREE.MathUtils.lerp(d.buttonCap.position.y,targetY,1-Math.exp(-30*dt));}
      if(type==='timer'&&d.timerQueue?.length){while(d.timerQueue.length&&d.timerQueue[0]<=this.deviceClock){d.timerQueue.shift();this.emitDeviceSignal(d.id,'timer');}d.signalFlash=d.timerQueue.length?.15:0;}
      if(type==='engine'&&d.logicTargetId){const target=this.world.props.find(p=>p.userData?.id===d.logicTargetId);if(target){const axis=['x','y','z'].includes(config.axis)?config.axis:'z',v=target.userData.velocity||(target.userData.velocity=new THREE.Vector3());if(d.motorRunning){const dir=Number(config.direction)<0?-1:1,speed=clamp(config.speed??3,.1,12)*dir;target.userData.physicsEnabled=true;target.userData.frozen=false;target.userData.sleeping=false;v[axis]+=(speed-v[axis])*(1-Math.exp(-5.5*dt));target.userData._stableTimer=0;}else if(Math.abs(v[axis])>.015){v[axis]*=Math.exp(-4.8*dt);target.userData.sleeping=false;}if(v.length()>14)v.setLength(14);}}
      if(type==='rotator'&&d.rotationTask){const task=d.rotationTask;task.elapsed+=dt;const target=this.world.props.find(p=>p.userData?.id===task.targetId);if(!target){d.rotationTask=null;continue;}target.quaternion.copy(task.start).slerp(task.target,THREE.MathUtils.smoothstep(task.elapsed/task.duration,0,1));if(task.elapsed>=task.duration){target.quaternion.copy(task.target);target.userData.angularVelocity?.set?.(0,0,0);d.rotationTask=null;}}
    }
  }

  connectWire(triggerId,spawnerId,quiet=false){
    const zone=this.zones.find(z=>z.id===triggerId);
    const spawner=this.world.props.find(p=>p.userData?.id===spawnerId&&p.userData?.isSpawner);
    if(!zone||!spawner){if(!quiet)this.ui?.toast('Не найдена зона или спавнер');return false;}
    if(this.wires.some(w=>w.triggerId===triggerId&&w.spawnerId===spawnerId)){if(!quiet)this.ui?.toast('Эти устройства уже соединены');return false;}
    const geometry=new THREE.BufferGeometry();
    const segments=16;geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array((segments+1)*3),3));
    const material=new THREE.LineBasicMaterial({color:0x54d8f4,transparent:true,opacity:.96,depthTest:false,depthWrite:false});
    const line=new THREE.Line(geometry,material);line.name='TriggerSignalWire';line.frustumCulled=false;line.renderOrder=8;line.visible=this.blueprintVisible||this.wireMode;line.userData={kind:'logic-wire'};this.world.scene.add(line);
    const pulse=new THREE.Mesh(new THREE.SphereGeometry(.085,8,6),new THREE.MeshBasicMaterial({color:0xaaf5ff,transparent:true,opacity:1,depthTest:false,depthWrite:false}));pulse.name='SignalPulse';pulse.renderOrder=9;pulse.visible=false;this.world.scene.add(pulse);
    const wire={id:globalThis.crypto?.randomUUID?.()||`wire_${Date.now()}_${Math.random()}`,triggerId,spawnerId,line,pulse,segments,pulseActive:false,pulseProgress:0,pulseQueue:0};
    this.wires.push(wire);
    // A physical connection is itself an explicit request for a signal output.
    // Keep damage/kill effects intact: signal routing is an additional channel.
    zone.signalEnabled=true;
    const config=spawner.userData.spawnConfig||{};
    if(config.activation!=='both')config.activation='signal';
    spawner.userData.spawnConfig=config;
    spawner.userData.signalPending=spawner.userData.signalPending||0;
    this.updateWire(wire);
    if(!quiet)this.ui?.toast('Провод подключён · триггер передаёт сигнал спавнеру');
    return true;
  }

  updateWire(wire){
    if(wire.deviceWire){
      const find=id=>this.devices.get(id)||this.world.props.find(p=>p.userData?.id===id)||this.zones.find(z=>z.id===id)||null;
      const a=find(wire.fromId),b=find(wire.toId);if(!a||!b)return false;
      if(a.mesh){wire.startPoint.copy(a.mesh.position);wire.startPoint.y+=a.size.y*.5+.02;}else{this.world.getPropBounds(a,this._wireBounds);this._wireBounds.getCenter(wire.startPoint);wire.startPoint.y=a.userData?.logicDeviceType==='trigger'?this._wireBounds.min.y+.025:this._wireBounds.max.y+.02;}
      if(b.mesh){wire.endPoint.copy(b.mesh.position);wire.endPoint.y+=b.size.y*.5+.02;}else{this.world.getPropBounds(b,this._otherBox);this._otherBox.getCenter(wire.endPoint);wire.endPoint.y=this._otherBox.max.y+.02;}
      const distance=wire.startPoint.distanceTo(wire.endPoint),sag=Math.min(.75,distance*.05),attr=wire.line.geometry.attributes.position;
      for(let i=0;i<=wire.segments;i++){const t=i/wire.segments;attr.setXYZ(i,THREE.MathUtils.lerp(wire.startPoint.x,wire.endPoint.x,t),THREE.MathUtils.lerp(wire.startPoint.y,wire.endPoint.y,t)-Math.sin(Math.PI*t)*sag,THREE.MathUtils.lerp(wire.startPoint.z,wire.endPoint.z,t));}
      attr.needsUpdate=true;wire.line.geometry.computeBoundingSphere();wire.line.visible=this.blueprintVisible||this.wireMode;return true;
    }
    const zone=this.zones.find(z=>z.id===wire.triggerId);
    const spawner=this.world.props.find(p=>p.userData?.id===wire.spawnerId&&p.userData?.isSpawner);
    if(!zone||!spawner)return false;
    // Anchor the cable to the visible top of the spawner model, not a fixed
    // world-space height (the housing is intentionally smaller in this build).
    const start=wire.startPoint||new THREE.Vector3();
    const end=wire.endPoint||new THREE.Vector3();
    start.copy(zone.mesh.position);start.y+=zone.size.y*.5;
    this.world.getPropBounds(spawner,this._wireBounds);
    this._wireBounds.getCenter(end);end.y=this._wireBounds.max.y+.025;
    wire.startPoint=start;wire.endPoint=end;
    const distance=start.distanceTo(end),sag=Math.min(1.35,distance*.075);
    const attr=wire.line.geometry.attributes.position;
    for(let i=0;i<=wire.segments;i++){
      const t=i/wire.segments;
      attr.setXYZ(i,
        THREE.MathUtils.lerp(start.x,end.x,t),
        THREE.MathUtils.lerp(start.y,end.y,t)-Math.sin(Math.PI*t)*sag,
        THREE.MathUtils.lerp(start.z,end.z,t));
    }
    attr.needsUpdate=true;wire.line.geometry.computeBoundingSphere();return true;
  }

  removeWire(wire){
    if(!wire)return;
    this.world.scene.remove(wire.line,wire.pulse);
    wire.line.geometry?.dispose?.();wire.line.material?.dispose?.();
    wire.pulse?.geometry?.dispose?.();wire.pulse?.material?.dispose?.();
    this.wires=this.wires.filter(w=>w!==wire);
    const stillConnected=wire.spawnerId?this.wires.some(item=>item.spawnerId===wire.spawnerId):false;
    if(wire.spawnerId&&!stillConnected){
      const spawner=this.world.props.find(p=>p.userData?.id===wire.spawnerId&&p.userData?.isSpawner);
      const config=spawner?.userData?.spawnConfig;
      // Do not leave an orphaned signal-only spawner permanently disabled.
      if(config?.activation==='signal')config.activation='timer';
    }
  }

  emitSignal(zone,sourceKey='trigger'){
    if(!zone.signalEnabled)return 0;
    zone.signalFlash=Math.max(zone.signalFlash||0,.28);
    let delivered=0;
    for(const wire of this.wires){
      if(wire.triggerId!==zone.id)continue;
      const spawner=this.world.props.find(p=>p.userData?.id===wire.spawnerId&&p.userData?.isSpawner);
      if(!spawner)continue;
      const d=spawner.userData;d.signalPending=Math.min(12,(d.signalPending||0)+1);d.lastSignalSource=sourceKey;d.signalFlash=.22;wire.pulseQueue=Math.min(12,(wire.pulseQueue||0)+1);delivered++;
    }
    delivered+=this.emitDeviceSignal(zone.anchorPropId||zone.id,sourceKey);
    return delivered;
  }

  update(dt){
    const step=Math.min(Math.max(Number(dt)||0,0),.1);if(!step)return;this.updateDevices(step);
    this._triggerClock+=step;
    if(this._triggerClock>=.1){const elapsed=this._triggerClock;this._triggerClock=0;this.updateTriggers(elapsed);}
    this._spawnerClock+=step;
    if(this._spawnerClock>=.25){const elapsed=this._spawnerClock;this._spawnerClock=0;this.updateSpawners(elapsed);}
    this._wireClock+=step;
    for(const zone of this.zones){if(zone.anchorPropId){const anchor=this.world.props.find(p=>p.userData?.id===zone.anchorPropId);if(anchor){zone.mesh.position.copy(anchor.position).add(zone.localOffset);zone.box.setFromCenterAndSize(zone.mesh.position,zone.sizeVector);}}if(zone.signalFlash>0){zone.signalFlash=Math.max(0,zone.signalFlash-step);const strength=zone.signalFlash>0?0.52:0.13;zone.mesh.material.opacity=strength;}}
    if(this._wireClock>=.05){const elapsed=this._wireClock;this._wireClock=0;for(const wire of [...this.wires]){if(!this.updateWire(wire)){this.removeWire(wire);continue;}if(!wire.pulseActive&&(wire.pulseQueue||0)>0){wire.pulseActive=true;wire.pulseProgress=0;wire.pulseQueue--;}if(wire.pulseActive){wire.pulseProgress+=elapsed*2.2;if(wire.pulseProgress>=1){wire.pulseActive=false;wire.pulse.visible=false;}else{wire.pulse.visible=true;wire.pulse.position.lerpVectors(wire.startPoint,wire.endPoint,wire.pulseProgress);wire.pulse.material.opacity=.75+Math.sin(wire.pulseProgress*Math.PI)*.25;}}}}
  }

  updateTriggers(dt){
    if(!this.zones.length)return;
    this._cleanupClock+=dt;
    for(const zone of this.zones){
      zone.box.setFromCenterAndSize(zone.mesh.position,zone.sizeVector);
      zone.signalCooldown=Math.max(0,zone.signalCooldown-dt);
      let activeCount=0;const currentlyInside=new Set();
      const visit=(entity,kind,key,box)=>{
        if(!zone.box.intersectsBox(box))return;
        activeCount++;currentlyInside.add(key);
        if(zone.signalEnabled&&zone.signalMode==='onEnter'&&!zone.inside.has(key))this.emitSignal(zone,key);
        this.applyZoneEffect(zone,entity,kind,key,dt);
      };
      if(zone.reactTo==='player'||zone.reactTo==='all'){
        const feet=this.player.position,r=this.player.radius;
        this._playerBox.min.set(feet.x-r,feet.y,feet.z-r);this._playerBox.max.set(feet.x+r,feet.y+this.player.height,feet.z+r);
        visit(this.player,'player','player',this._playerBox);
      }
      if(zone.reactTo==='nexbots'||zone.reactTo==='all'){
        for(const bot of this.nexbots.items){const d=bot.userData;if(d.disabled||!bot.visible)continue;this._entityBox.setFromObject(bot);visit(bot,'nexbot',`n:${d.id}`,this._entityBox);}
      }
      if(zone.reactTo==='props'||zone.reactTo==='all'){
        for(let i=this.world.props.length-1;i>=0;i--){const prop=this.world.props[i],d=prop.userData;if(d?.isSpawner||d?.kind!=='prop')continue;const box=this.world.getPropBounds(prop,this._entityBox);visit(prop,'prop',`p:${d.id}`,box);}
      }
      if(zone.signalEnabled&&zone.signalMode==='whileInside'&&activeCount>0&&zone.signalCooldown<=0){this.emitSignal(zone,'active');zone.signalCooldown=zone.signalInterval;}
      zone.inside=currentlyInside;
      if(this._cleanupClock>=10&&zone.accumulators.size>256)zone.accumulators.clear();
      if(activeCount===0&&zone.accumulators.size>128)zone.accumulators.clear();
    }
    if(this._cleanupClock>=10)this._cleanupClock=0;
  }

  applyZoneEffect(zone,entity,kind,key,dt){
    if(zone.effect==='signal')return;
    if(zone.effect==='kill'){
      if(kind==='player'){if(!entity.downed)entity.applyDamage(entity.maxHealth+1);}
      else if(kind==='nexbot')this.nexbots.applyArcadeDamage(entity,entity.userData.hp||entity.userData.maxHp||100);
      else this.world.removeProp(entity);
      return;
    }
    const amount=zone.damagePerSecond*dt+(zone.accumulators.get(key)||0);
    if(amount<1){zone.accumulators.set(key,amount);return;}
    const applied=Math.floor(amount);zone.accumulators.set(key,amount-applied);
    if(kind==='player')entity.applyDamage(applied);
    else if(kind==='nexbot')this.nexbots.applyArcadeDamage(entity,applied);
    else{const d=entity.userData;d.logicHealth=(d.logicHealth??100)-applied;if(d.logicHealth<=0)this.world.removeProp(entity);}
  }

  updateSpawners(dt){
    if(!this.world.props.length)return;
    this._spawnCounts.clear();this._spawners.length=0;
    const settings=this.getSettings?.()||{};const objectLimitEnabled=settings.limitObjects!==false;const objectLimit=clamp(settings.objectLimit??300,1,2000);
    for(const prop of this.world.props){const d=prop.userData||{};if(d.spawnConfig)this._spawners.push(prop);const source=d.spawnSourceId;if(source)this._spawnCounts.set(source,(this._spawnCounts.get(source)||0)+1);}
    if(!this._spawners.length)return;
    for(const bot of this.nexbots.items){const source=bot.userData?.spawnSourceId;if(source&&!bot.userData.disabled)this._spawnCounts.set(source,(this._spawnCounts.get(source)||0)+1);}
    for(const spawner of this._spawners){
      const d=spawner.userData,config=d?.spawnConfig;if(!config||d.spawnPending||!spawner.visible)continue;
      d.spawnTimer=(d.spawnTimer||0)+dt;
      if(d.signalFlash>0)d.signalFlash=Math.max(0,d.signalFlash-dt);
      const interval=clamp(config.interval,1,120),limit=clamp(config.maxAlive??5,1,50),activation=config.activation==='signal'?'signal':config.activation==='both'?'both':'timer';
      const timerReady=d.spawnTimer>=interval,signalReady=(d.signalPending||0)>0;
      const ready=activation==='signal'?signalReady:activation==='both'?(timerReady&&signalReady):timerReady;
      if((this._spawnCounts.get(d.id)||0)>=limit||!ready)continue;
      if(config.type!=='nexbot'&&objectLimitEnabled&&this.world.props.length>=objectLimit){if(!d.limitNotified){this.ui?.toast(`Спавнер остановлен: лимит объектов ${objectLimit}`);d.limitNotified=true;}d.spawnTimer=interval;continue;}
      d.limitNotified=false;d.spawnTimer=0;if(activation!=='timer')d.signalPending=Math.max(0,(d.signalPending||0)-1);d.spawnPending=true;
      this.spawnFrom(spawner,config).catch(error=>{console.warn('Spawner failed:',error);this.ui?.toast('Спавнер не смог создать объект');}).finally(()=>{d.spawnPending=false;});
    }
  }

  async spawnFrom(spawner,config){
    const direction=new THREE.Vector3(0,0,1).applyAxisAngle(KEY_AXIS,spawner.rotation.y).normalize();
    const position=spawner.position.clone().addScaledVector(direction,clamp(config.offset??2.5,1,10));
    position.y=this.world.getGroundHeightAt(position.x,position.z,.35,Infinity);
    if(config.type==='nexbot'){
      await this.nexbots.add({name:config.name||'Нексбот',mode:config.mode||'stand',hp:config.hp||100,maxHp:config.hp||100,size:config.size||1,position:{x:position.x,y:position.y,z:position.z},spawnSourceId:spawner.userData.id});
    }else{
      await this.world.addProp(config.modelKey||'kirpich',{x:position.x,y:position.y,z:position.z},{physicsEnabled:!!config.physicsEnabled,spawnSourceId:spawner.userData.id});
    }
  }

  serialize(){
    const zones=this.zones.map(z=>({kind:'trigger',id:z.id,position:{x:z.mesh.position.x,y:z.mesh.position.y,z:z.mesh.position.z},size:{...z.size},reactTo:z.reactTo,effect:z.effect,damagePerSecond:z.damagePerSecond,signalEnabled:z.signalEnabled,signalMode:z.signalMode,signalInterval:z.signalInterval,anchorPropId:z.anchorPropId||null}));
    const wires=this.wires.map(w=>w.deviceWire?({kind:'logic-device-wire',id:w.id,fromId:w.fromId,toId:w.toId,wireType:w.wireType}):({kind:'logic-wire',id:w.id,triggerId:w.triggerId,spawnerId:w.spawnerId}));
    return [...zones,...wires];
  }

  restore(items=[]){
    this.clear();
    this.registerExistingDevices();
    for(const item of items)if(item?.kind==='trigger'&&!item.anchorPropId)this.createTrigger(item,true);
    for(const item of items)if(item?.kind==='logic-wire')this.connectWire(item.triggerId,item.spawnerId,true);
    for(const item of items)if(item?.kind==='logic-device-wire')this.makeDeviceWire(item.fromId,item.toId,item.wireType||'signal');
  }

  clear(){
    this.cancelWireMode(null);
    for(const wire of [...this.wires])this.removeWire(wire);
    for(const zone of [...this.zones])this.removeTrigger(zone);
    this._triggerClock=0;this._spawnerClock=0;this._wireClock=0;this._cleanupClock=0;this._spawnCounts.clear();this._spawners.length=0;this.devices.clear();this.deviceClock=0;
  }
}
