import * as THREE from 'three';
import { constrainDuplicatePosition } from './ToolMath.js';

const BLUEPRINT_ACTIONS=new Set(['move','delete','duplicate','group','ungroup']);

export class ToolSystem {
  constructor(world,camera,player,ui){
    this.world=world;this.camera=camera;this.player=player;this.ui=ui;this.raycaster=new THREE.Raycaster();this.center=new THREE.Vector2(0,0);this.pointerNdc=new THREE.Vector2(0,0);
    this.mode='blueprint';this.activeBlueprintAction='move';this.groupSelection=new Set();this.selectionHelpers=new Map();
    this.held=null;this.heldMembers=[];this.heldPhysicsState=null;this.heldMode=null;this.holdDistance=3.2;this.handMinHoldDistance=1.35;this.handMaxHoldDistance=3.6;this.handMaxGrabDistance=4.0;this.heldRotationOffset=new THREE.Vector3();this.heldVerticalOffset=0;
    this.heldBaseQuaternion=new THREE.Quaternion();this.heldBaseInverseQuaternion=new THREE.Quaternion();this.heldOffsetQuaternion=new THREE.Quaternion();this.heldTargetQuaternion=new THREE.Quaternion();this.heldDeltaQuaternion=new THREE.Quaternion();this.heldRotationEuler=new THREE.Euler(0,0,0,'XYZ');
    this._forward=new THREE.Vector3();this._heldTargetPosition=new THREE.Vector3();this._previousHeldPosition=new THREE.Vector3();this._previousHeldQuaternion=new THREE.Quaternion();this._groupOffsetWorld=new THREE.Vector3();this._duplicateDesired=new THREE.Vector3();this._duplicateDelta=new THREE.Vector3();
    this.ghost=null;this.ghosts=[];this.duplicateSource=null;this.duplicateSources=[];this.duplicateDistance=1.6;this.duplicateAxis='free';this.lastDuplicateOffset=null;this.duplicateRelative=false;
    this.lastTarget=null;this.placementGhost=null;this.placementKey=null;this.placementConfig=null;this.placementDistance=3.6;this.placementYaw=0;this.placementRotation=new THREE.Euler(0,0,0,'XYZ');this.placementMaterials=[];this.placementPhysics=true;this.onPlacementCommit=null;this.placementRepeatSpec=null;this.placementSessionId=0;this.placementRequestId=0;this.canRepeatPlacement=()=>true;this.placementRaycaster=new THREE.Raycaster();this.placementNdc=new THREE.Vector2(0,0);this._placementDirection=new THREE.Vector3();this._placementPoint=new THREE.Vector3();this._placementNormal=new THREE.Vector3();this._placementTarget=new THREE.Vector3();this.maxCarryMass=320;this.handCarryMass=40;this.handMaxDimension=1.35;this.lastHeldPosition=null;this.noclipMode=false;this._heldBox=new THREE.Box3();this._otherBox=new THREE.Box3();
  }
  setMode(){this.mode='blueprint';this.ui?.setToolName('Чертёж');this.ui?.setNoclipState(this.noclipMode);this.ui?.setToolDockVisible(true);this.setBlueprintAction(this.activeBlueprintAction);}
  setBlueprintAction(action='move'){
    if(!BLUEPRINT_ACTIONS.has(action))return false;
    if(this.held)this.release();if(this.ghost)this.cancelDuplicate();
    if(action!=='group'&&this.groupSelection.size)this.clearGroupSelection();
    this.activeBlueprintAction=action;this.ui?.setBlueprintAction?.(action,this.groupSelection.size);
    const labels={move:'Перемещение / заморозка',delete:'Удаление',duplicate:'Дублирование',group:'Группировка',ungroup:'Отделение из группы'};
    this.ui?.setToolName(labels[action]||'Чертёж');
    this.ui?.toast(action==='group'?'Группировка: нажми по объектам, затем нажми ✓ справа':`Инструмент: ${labels[action]}`);return true;
  }
  toggleNoclip(){this.noclipMode=!this.noclipMode;this.ui?.setNoclipState(this.noclipMode);this.ui?.toast(this.noclipMode?'Чертёж: без коллизии':'Чертёж: коллизия включена');return this.noclipMode;}
  async beginPlacement(key,config={},fromRepeat=false){
    if(this.placementGhost)this.cancelPlacement(false);
    if(this.held)this.release();
    if(!fromRepeat){
      this.placementSessionId++;
      const cloneConfig=globalThis.structuredClone?structuredClone(config):JSON.parse(JSON.stringify(config||{}));
      this.placementRepeatSpec={key,config:cloneConfig};
    }
    const sessionId=this.placementSessionId;
    const requestId=++this.placementRequestId;
    try{
      const direction=this.camera.getWorldDirection(this._placementDirection).normalize();
      const start=this.camera.position.clone().addScaledVector(direction,this.placementDistance);
      const object=await this.world.addProp(key,{x:start.x,y:0,z:start.z},{physicsEnabled:false,supportFromProps:false,logicConfig:config.logicConfig||null,scale:config.scale});
      if(requestId!==this.placementRequestId||sessionId!==this.placementSessionId||!this.placementRepeatSpec){this.world.removeProp(object);return null;}
      object.userData.ghost=true;object.userData.placementPreview=true;
      this.placementGhost=object;this.placementKey=key;this.placementConfig=config.logicConfig||{};this.placementPhysics=config.physicsEnabled!==false;this.placementRotation.copy(object.rotation);this.placementYaw=this.placementRotation.y;this.placementMaterials=[];
      object.traverse(node=>{if(!node.isMesh)return;const original=node.material;this.placementMaterials.push([node,original]);const makeGhost=()=>new THREE.MeshStandardMaterial({color:0xb7d5a0,transparent:true,opacity:.48,depthWrite:false,roughness:.78,metalness:.04,side:THREE.DoubleSide});node.material=Array.isArray(original)?original.map(makeGhost):makeGhost(original);node.renderOrder=2;});
      this.ui?.setToolName(`Размещение: ${object.userData.label||key}`);this.ui?.setHeldState(true);this.ui?.toast(fromRepeat?'Можно поставить следующий такой же объект':'ЛКМ / E — поставить · повторное размещение включено');return object;
    }catch(error){console.warn('Placement preview failed',error);this.ui?.toast('Не удалось подготовить модель к размещению');return null;}
  }
  updatePlacement(frameDt){
    const object=this.placementGhost;if(!object)return;
    const forward=this.camera.getWorldDirection(this._placementDirection).normalize();
    this.placementRaycaster.setFromCamera(this.center,this.camera);this.placementRaycaster.far=Math.max(4,this.placementDistance+4);
    const candidates=this.world.props.filter(p=>p!==object&&!p.userData?.ghost&&p.visible!==false&&p.userData?.colliderShape!=='sphere');
    const hits=this.placementRaycaster.intersectObjects(candidates,true);
    let normal=this._placementNormal.set(0,1,0);
    if(hits.length){this._placementPoint.copy(hits[0].point);normal.copy(hits[0].face?.normal||normal);if(hits[0].object.parent)normal.transformDirection(hits[0].object.matrixWorld);}
    else{this._placementPoint.copy(this.camera.position).addScaledVector(forward,this.placementDistance);this._placementPoint.y=this.world.getGroundHeightAt(this._placementPoint.x,this._placementPoint.z,.3,Infinity);}
    this.world.getPropBounds(object,this._heldBox);
    // Compute the exact support radius of the model's local oriented box.
    // World AABB extents overestimate support when a model is rotated, leaving
    // some rotated props visibly hovering above the surface.
    const shape=object.userData;
    if(shape?.colliderHalfExtents?.isVector3&&shape?.colliderCenterLocal?.isVector3){
      const half=shape.colliderHalfExtents,center=this._placementCenter||(this._placementCenter=new THREE.Vector3());
      center.copy(shape.colliderCenterLocal).multiply(object.scale).applyQuaternion(object.quaternion).add(object.position);
      const axisX=this._placementAxisX||(this._placementAxisX=new THREE.Vector3());
      const axisY=this._placementAxisY||(this._placementAxisY=new THREE.Vector3());
      const axisZ=this._placementAxisZ||(this._placementAxisZ=new THREE.Vector3());
      axisX.set(object.scale.x,0,0).applyQuaternion(object.quaternion);
      axisY.set(0,object.scale.y,0).applyQuaternion(object.quaternion);
      axisZ.set(0,0,object.scale.z).applyQuaternion(object.quaternion);
      const supportRadius=Math.abs(normal.dot(axisX))*half.x+Math.abs(normal.dot(axisY))*half.y+Math.abs(normal.dot(axisZ))*half.z;
      const minOffset=center.sub(object.position).dot(normal)-supportRadius;
      this._placementTarget.copy(this._placementPoint).addScaledVector(normal,-minOffset);
    }else{
      const box=this._heldBox,size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
      const supportRadius=Math.abs(normal.x)*size.x*.5+Math.abs(normal.y)*size.y*.5+Math.abs(normal.z)*size.z*.5;
      const minOffset=center.sub(object.position).dot(normal)-supportRadius;
      this._placementTarget.copy(this._placementPoint).addScaledVector(normal,-minOffset);
    }
    object.position.lerp(this._placementTarget,1-Math.exp(-24*frameDt));
    object.rotation.copy(this.placementRotation);object.updateMatrixWorld(true);
  }
  confirmPlacement(){
    const object=this.placementGhost;if(!object)return false;
    for(const [node,material] of this.placementMaterials){node.material=material;node.renderOrder=0;}
    this.placementMaterials.length=0;object.userData.ghost=false;object.userData.placementPreview=false;
    object.userData.logicConfig=this.placementConfig||object.userData.logicConfig||null;
    object.userData.physicsEnabled=!!this.placementPhysics;object.userData.frozen=false;object.userData.sleeping=!this.placementPhysics;
    object.userData.velocity?.set?.(0,0,0);object.userData.angularVelocity?.set?.(0,0,0);
    object.updateMatrixWorld(true);
    const key=this.placementKey,config=this.placementConfig||{};
    const repeatSpec=this.placementRepeatSpec,sessionId=this.placementSessionId;
    this.placementGhost=null;this.placementKey=null;this.placementConfig=null;this.ui?.setHeldState(false);
    this.onPlacementCommit?.(object,key,config);
    this.ui?.setToolName('Чертёж');this.ui?.toast(`${object.userData.label||key} размещён`);
    if(repeatSpec){
      requestAnimationFrame(()=>{
        if(this.placementRepeatSpec!==repeatSpec||this.placementSessionId!==sessionId)return;
        if(!this.canRepeatPlacement()){
          this.placementRepeatSpec=null;this.ui?.toast('Лимит объектов достигнут');return;
        }
        this.beginPlacement(repeatSpec.key,repeatSpec.config,true);
      });
    }
    return object;
  }
  cancelPlacement(stopRepeat=true){
    const object=this.placementGhost;
    this.placementRequestId++;
    if(stopRepeat){this.placementSessionId++;this.placementRepeatSpec=null;}
    if(object){for(const [node,material] of this.placementMaterials){node.material=material;node.renderOrder=0;}this.placementMaterials.length=0;this.world.removeProp(object);}
    this.placementGhost=null;this.placementKey=null;this.placementConfig=null;this.ui?.setHeldState(false);return !!object;
  }
  getTarget(maxDistance=24,pointerEvent=null,viewportElement=null){
    this.camera.updateMatrixWorld(true);for(const prop of this.world.props)prop.updateMatrixWorld(true);
    this.pointerNdc.copy(this.center);
    if(pointerEvent&&Number.isFinite(pointerEvent.clientX)&&Number.isFinite(pointerEvent.clientY)&&!globalThis.document?.pointerLockElement){
      const rect=viewportElement?.getBoundingClientRect?.();
      if(rect&&rect.width>0&&rect.height>0){
        this.pointerNdc.set(((pointerEvent.clientX-rect.left)/rect.width)*2-1,-((pointerEvent.clientY-rect.top)/rect.height)*2+1);
      }
    }
    this.raycaster.near=0;this.raycaster.far=maxDistance;this.raycaster.setFromCamera(this.pointerNdc,this.camera);
    const candidates=this.world.props.filter(p=>p.visible!==false&&p.userData?.kind==='prop'&&!p.userData?.ghost);
    const hits=this.raycaster.intersectObjects(candidates,true);
    for(const hit of hits){if(hit.distance>maxDistance)continue;let node=hit.object;while(node&&node!==this.world.scene&&!node.userData?.kind)node=node.parent;if(node?.userData?.kind==='prop'&&!node.userData.ghost)return {root:node,hit};}
    let best=null;const point=new THREE.Vector3();
    for(const root of candidates){root.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(root);const intersection=this.raycaster.ray.intersectBox(box,point);if(!intersection)continue;const distance=intersection.distanceTo(this.camera.position);if(distance<=maxDistance&&(!best||distance<best.hit.distance))best={root,hit:{distance,point:intersection.clone(),object:root}};}
    return best;
  }
  getGroupMembers(root){const groupId=root?.userData?.groupId;if(!root)return [];if(!groupId)return [root];const rest=this.world.props.filter(p=>p!==root&&p.userData?.groupId===groupId);return [root,...rest];}
  handlePointerAction(pointerEvent=null,viewportElement=null){
    if(this.placementGhost)return this.confirmPlacement();
    const target=this.getTarget(24,pointerEvent,viewportElement);
    if(this.activeBlueprintAction==='group'){
      if(!target){this.ui?.toast('Наведись на объект, чтобы добавить его в группу');return false;}
      const id=target.root.userData.id;if(this.groupSelection.has(id)){this.groupSelection.delete(id);this.removeSelectionHelper(target.root);}else{this.groupSelection.add(id);this.addSelectionHelper(target.root);}
      this.ui?.setBlueprintAction?.(this.activeBlueprintAction,this.groupSelection.size);
      this.ui?.toast(this.groupSelection.size>=2?`Выбрано объектов: ${this.groupSelection.size}. Нажми ✓ справа, чтобы собрать группу`:`Выбрано объектов: ${this.groupSelection.size}. Выбери ещё хотя бы один объект`);return true;
    }
    if(this.activeBlueprintAction==='ungroup'){
      if(!target){this.ui?.toast('Наведись на объект из группы');return false;}
      if(!target.root.userData.groupId){this.ui?.toast('Этот объект не входит в группу');return false;}
      const groupId=target.root.userData.groupId;target.root.userData.groupId=null;const remaining=this.world.props.filter(p=>p.userData?.groupId===groupId);if(remaining.length===1)remaining[0].userData.groupId=null;this.ui?.toast('Объект отделён от группы');return true;
    }
    if(this.activeBlueprintAction==='delete'){
      if(!target){this.ui?.toast('Объект не выбран');return false;}
      this.removeTargetGroup(target.root);return true;
    }
    if(this.activeBlueprintAction==='duplicate'){
      if(this.ghost){this.confirmDuplicate();return true;}
      if(!target){this.ui?.toast('Наведись на объект для копирования');return false;}
      return this.startDuplicate(target.root);
    }
    if(this.activeBlueprintAction==='move'){
      if(this.held){this.release();return true;}
      if(!target){this.ui?.toast('Наведись на объект для перемещения');return false;}
      return this.grab('blueprint',target);
    }
    return false;
  }
  activateAtCrosshair(){return this.handlePointerAction();}
  commitGroup(){
    const selected=this.world.props.filter(p=>this.groupSelection.has(p.userData.id));
    if(selected.length<2){this.ui?.toast('Выбери минимум два объекта');return false;}
    const groupId=globalThis.crypto?.randomUUID?.()||`group_${Date.now()}_${Math.random()}`;
    selected.forEach(p=>{p.userData.groupId=groupId;this.removeSelectionHelper(p);});this.groupSelection.clear();
    this.ui?.setBlueprintAction?.(this.activeBlueprintAction,0);this.ui?.toast(`Группа создана: ${selected.length} объектов. Теперь их можно перемещать вместе.`);return groupId;
  }
  clearGroupSelection(){for(const id of this.groupSelection){const obj=this.world.props.find(p=>p.userData.id===id);if(obj)this.removeSelectionHelper(obj);}this.groupSelection.clear();this.ui?.setBlueprintAction?.(this.activeBlueprintAction,0);}
  addSelectionHelper(root){if(this.selectionHelpers.has(root))return;const helper=new THREE.BoxHelper(root,0xb7df77);helper.material.depthTest=false;helper.renderOrder=20;this.world.scene.add(helper);this.selectionHelpers.set(root,helper);}
  removeSelectionHelper(root){const helper=this.selectionHelpers.get(root);if(helper){this.world.scene.remove(helper);helper.geometry?.dispose?.();helper.material?.dispose?.();this.selectionHelpers.delete(root);}}
  removeTargetGroup(root){const members=this.getGroupMembers(root);if(this.heldMembers.some(m=>members.includes(m.object)))this.release();for(const member of members){this.groupSelection.delete(member.userData.id);this.removeSelectionHelper(member);this.world.removeProp(member);}this.ui?.toast(members.length>1?`Удалена группа (${members.length})`:'Объект удалён');}
  grab(mode='blueprint',knownTarget=null){
    if(this.held){this.release();return true;}
    const handMode=mode==='hands';
    const target=knownTarget||this.getTarget(handMode?this.handMaxGrabDistance:24);
    if(!target){this.ui?.toast(handMode?'Предмет должен быть рядом — не дальше 4 м':'Наведись на предмет');return false;}
    if(handMode&&target.hit.distance>this.handMaxGrabDistance){this.ui?.toast('Подойди ближе к предмету (до 4 м)');return false;}
    const members=mode==='blueprint'?this.getGroupMembers(target.root):[target.root];
    const data=target.root.userData,bounds=this.world.getPropBounds(target.root,new THREE.Box3()),size=bounds.getSize(new THREE.Vector3()),maxDimension=Math.max(size.x,size.y,size.z);
    const massLimit=handMode?this.handCarryMass:this.maxCarryMass;
    const dimensionLimit=handMode?this.handMaxDimension:5.5;
    if((Number(data.mass)||10)>massLimit||maxDimension>dimensionLimit){this.ui?.toast(handMode?'Слишком тяжёлый или крупный предмет: руками до 40 кг':'Этот объект слишком большой для чертежа');return false;}
    this.held=target.root;this.heldMode=handMode?'hands':'blueprint';this.holdDistance=THREE.MathUtils.clamp(target.hit.distance,handMode?this.handMinHoldDistance:2.1,handMode?this.handMaxHoldDistance:7);this.heldRotationOffset.set(0,0,0);this.heldVerticalOffset=0;
    // Preserve the exact pose at pickup. Held objects no longer snap to player yaw.
    this.heldBaseQuaternion.copy(target.root.quaternion).normalize();
    this.heldBaseInverseQuaternion.copy(this.heldBaseQuaternion).invert();
    this.heldTargetQuaternion.copy(this.heldBaseQuaternion);
    this.heldMembers=members.map(object=>({
      object,
      offsetLocal:object.position.clone().sub(target.root.position).applyQuaternion(this.heldBaseInverseQuaternion),
      rotation:object.quaternion.clone(),
      physicsEnabled:!!object.userData.physicsEnabled,
      frozen:!!object.userData.frozen,previousBounds:new THREE.Box3(),currentBounds:new THREE.Box3()
    }));
    this.heldPhysicsState=this.heldMembers[0];this.lastHeldPosition=target.root.position.clone();
    for(const member of members){const d=member.userData;d.held=true;d.sleeping=false;d.velocity||=new THREE.Vector3();d.velocity.set(0,0,0);}
    this.ui?.updateToolDockState(!!data.physicsEnabled);this.ui?.setHeldState(true);this.ui?.toast(members.length>1?`Взята группа · объектов: ${members.length}`:'Объект взят · нажми ещё раз для отпускания');return true;
  }
  updateHeldGroupTransforms(){
    if(!this.held)return;
    this.held.updateMatrixWorld(true);
    this.heldDeltaQuaternion.copy(this.held.quaternion).multiply(this.heldBaseInverseQuaternion);
    for(const item of this.heldMembers){
      if(item.object===this.held)continue;
      this._groupOffsetWorld.copy(item.offsetLocal).applyQuaternion(this.held.quaternion);
      item.object.position.copy(this.held.position).add(this._groupOffsetWorld);
      item.object.quaternion.copy(this.heldDeltaQuaternion).multiply(item.rotation);
      item.object.updateMatrixWorld(true);
    }
  }
  release(){
    if(!this.held)return;
    for(const item of this.heldMembers){const d=item.object.userData;d.held=false;const bounds=this.world.getPropBounds(item.object,new THREE.Box3());const buried=bounds.max.y<-.02;d.allowUnderGround=buried;d.physicsEnabled=buried?false:!!item.physicsEnabled;d.frozen=buried?true:!!item.frozen;d.velocity||=new THREE.Vector3();d.angularVelocity||=new THREE.Vector3();if(!d.physicsEnabled||d.frozen){d.velocity.set(0,0,0);d.angularVelocity.set(0,0,0);d.sleeping=true;}else{d.sleeping=false;d._stableTimer=0;}}
    this.held=null;this.heldMembers=[];this.heldPhysicsState=null;this.heldMode=null;this.lastHeldPosition=null;this.heldRotationOffset.set(0,0,0);this.heldVerticalOffset=0;this.heldTargetQuaternion.set(0,0,0,1);this.ui?.setHeldState(false);this.ui?.toast('Объект отпущен');
  }
  throwHeld(){
    if(!this.held){this.ui?.toast('Сначала возьми предмет');return false;}
    const direction=this.camera.getWorldDirection(new THREE.Vector3()).normalize();
    for(const item of this.heldMembers){const data=item.object.userData;data.held=false;data.physicsEnabled=true;data.frozen=false;data.sleeping=false;data.velocity||=new THREE.Vector3();data.angularVelocity||=new THREE.Vector3();data.velocity.copy(direction).multiplyScalar(2.25);data.velocity.y+=.12;data.velocity.clampLength(0,3.6);data.angularVelocity.set((Math.random()-.5)*.16,0,(Math.random()-.5)*.16);data.angularVelocity.clampLength(0,.16);}
    this.held=null;this.heldMembers=[];this.heldPhysicsState=null;this.heldMode=null;this.lastHeldPosition=null;this.heldRotationOffset.set(0,0,0);this.heldVerticalOffset=0;this.heldTargetQuaternion.set(0,0,0,1);this.ui?.setHeldState(false);this.ui?.updateToolDockState(true);return true;
  }
  togglePhysics(){
    const target=this.held||this.getTarget()?.root;if(!target){this.ui?.toast('Сначала наведи чертёж на объект');return;}
    const members=this.getGroupMembers(target),enable=!target.userData.physicsEnabled;
    for(const object of members){const d=object.userData;d.velocity||=new THREE.Vector3();d.angularVelocity||=new THREE.Vector3();d.physicsEnabled=enable;d.frozen=!enable;if(!enable){d.velocity.set(0,0,0);d.angularVelocity.set(0,0,0);d.sleeping=true;}else d.sleeping=false;const item=this.heldMembers.find(m=>m.object===object);if(item){item.physicsEnabled=enable;item.frozen=!enable;}}
    this.ui?.toast(enable?'Физика включена':'Объект заморожен');this.ui?.updateToolDockState(enable);
  }
  remove(){const target=this.getTarget();if(!target){this.ui?.toast('Объект не выбран');return;}this.removeTargetGroup(target.root);}
  startDuplicate(source=null,automatic=false){
    if(this.ghost)this.cancelDuplicate();const target=source||this.getTarget()?.root;if(!target){this.ui?.toast('Наведись на объект для копирования');return false;}
    this.duplicateSources=this.getGroupMembers(target);this.duplicateSource=target;this.duplicateDistance=this.duplicateDistance||1.6;this.duplicateAxis='free';this.duplicateRelative=!!(automatic&&this.lastDuplicateOffset);this.ghosts=[];
    const anchor=target.position;
    for(const original of this.duplicateSources){const ghost=this.makeGhost(original);ghost.position.copy(anchor).add(original.position.clone().sub(anchor));if(this.duplicateRelative&&this.lastDuplicateOffset)ghost.position.add(this.lastDuplicateOffset);this.world.scene.add(ghost);this.ghosts.push(ghost);}
    this.ghost=this.ghosts[0]||null;this.ui?.setDuplicateControls(true);this.ui?.setDuplicateDistance(this.duplicateDistance);this.ui?.toast(automatic?'Копия создана. Можно ставить следующую':'Выбери положение копии');return true;
  }
  makeGhost(target){
    const ghost=target.clone(true);ghost.userData={...target.userData,ghost:true,kind:'ghost'};
    ghost.traverse(node=>{if(!node.isMesh)return;const ghostMat=()=>new THREE.MeshStandardMaterial({color:0x9bd65e,emissive:0x365b19,emissiveIntensity:.22,transparent:true,opacity:.34,depthWrite:false,roughness:.65,metalness:.05,side:THREE.DoubleSide});node.material=Array.isArray(node.material)?node.material.map(ghostMat):ghostMat();node.castShadow=false;node.receiveShadow=false;});return ghost;
  }
  setDuplicateAxis(axis){if(!['free','x','y','z','xy','xz','yz'].includes(axis))return false;this.duplicateAxis=axis;this.ui?.setDuplicateAxis(axis);return true;}
  setDuplicateDistance(value){this.duplicateDistance=THREE.MathUtils.clamp(Number(value)||1.6,.4,10);if(this.duplicateRelative&&this.lastDuplicateOffset)this.lastDuplicateOffset.normalize().multiplyScalar(this.duplicateDistance);this.ui?.setDuplicateDistance(this.duplicateDistance);}
  updateDuplicateDistance(delta){this.duplicateDistance=THREE.MathUtils.clamp(this.duplicateDistance+delta,.4,10);}
  confirmDuplicate(){
    if(!this.ghosts.length||!this.duplicateSources.length)return false;
    const source=this.duplicateSource,anchorPos=source.position.clone(),position=this.ghost.position.clone();this.lastDuplicateOffset=position.clone().sub(anchorPos);this.duplicateDistance=THREE.MathUtils.clamp(this.lastDuplicateOffset.length(),.4,10);
    const groupId=this.duplicateSources.length>1?(globalThis.crypto?.randomUUID?.()||`group_${Date.now()}`):null;const created=[];
    this.duplicateSources.forEach((original,index)=>{
      const offset=original.position.clone().sub(anchorPos),clone=original.clone(true),newPos=position.clone().add(offset);clone.position.copy(newPos);clone.rotation.copy(original.rotation);
      const data={...original.userData};delete data.ghost;delete data.held;delete data.velocity;delete data.angularVelocity;data.groupId=groupId;
      created.push(this.world.registerClone(clone,original.userData.modelKey,{...data,groupId,halfX:original.userData.halfX,halfZ:original.userData.halfZ,height:original.userData.height,label:original.userData.label}));
    });
    for(const ghost of this.ghosts)this.world.scene.remove(ghost);this.ghost=null;this.ghosts=[];
    this.startDuplicate(created[0],true);return created[0];
  }
  cancelDuplicate(){for(const ghost of this.ghosts.length?this.ghosts:[this.ghost])if(ghost)ghost.parent?.remove(ghost);this.ghost=null;this.ghosts=[];this.duplicateSource=null;this.duplicateSources=[];this.duplicateRelative=false;this.ui?.setDuplicateControls(false);}
  rotateHeld(axis='y',amount=Math.PI/12){
    if(this.placementGhost){if(!['x','y','z'].includes(axis))return false;this.placementRotation[axis]=THREE.MathUtils.euclideanModulo(this.placementRotation[axis]+amount+Math.PI,Math.PI*2)-Math.PI;this.placementYaw=this.placementRotation.y;this.placementGhost.rotation.copy(this.placementRotation);return true;}
    if(!this.held){this.ui?.toast('Сначала возьми объект чертежом');return false;}
    if(!['x','y','z'].includes(axis))return false;
    this.heldRotationOffset[axis]=THREE.MathUtils.clamp(this.heldRotationOffset[axis]+amount,-Math.PI*4,Math.PI*4);
    this.ui?.toast('Плавный поворот объекта');return true;
  }
  moveHeldVertically(amount=0.25){
    if(this.placementGhost){this.placementGhost.position.y=THREE.MathUtils.clamp(this.placementGhost.position.y+amount,-24,80);return true;}
    if(!this.held){this.ui?.toast('Сначала возьми объект чертежом');return false;}
    this.heldVerticalOffset=THREE.MathUtils.clamp(this.heldVerticalOffset+amount,-24,24);
    return true;
  }
  update(dt=1/60){
    if(!this.held&&!this.ghosts.length&&!this.placementGhost)return;
    const frameDt=THREE.MathUtils.clamp(Number(dt)||1/60,0,.05);
    const positionAlpha=1-Math.exp(-11*frameDt);
    const rotationAlpha=1-Math.exp(-15*frameDt);
    const forward=this.camera.getWorldDirection(this._forward).normalize();
    if(this.placementGhost)this.updatePlacement(frameDt);
    if(this.held){
      const holdMin=this.heldMode==='hands'?this.handMinHoldDistance:1.3,holdMax=this.heldMode==='hands'?this.handMaxHoldDistance:9;
      this.holdDistance=THREE.MathUtils.clamp(this.holdDistance,holdMin,holdMax);
      const target=this._heldTargetPosition.copy(this.camera.position).addScaledVector(forward,this.holdDistance),data=this.held.userData;
      target.y=target.y-(data.height||1)*.45+this.heldVerticalOffset;
      target.x=THREE.MathUtils.clamp(target.x,-this.world.worldHalf+(data.halfX||.5),this.world.worldHalf-(data.halfX||.5));
      target.z=THREE.MathUtils.clamp(target.z,-this.world.worldHalf+(data.halfZ||.5),this.world.worldHalf-(data.halfZ||.5));
      const carryFactor=THREE.MathUtils.clamp(30/Math.max(12,data.mass||10),.55,1);
      this._previousHeldPosition.copy(this.held.position);
      this._previousHeldQuaternion.copy(this.held.quaternion);
      for(const item of this.heldMembers)this.world.getPropBounds(item.object,item.previousBounds);
      this.held.position.lerp(target,1-Math.pow(1-positionAlpha,carryFactor));
      // Rotate only when the user requests it; interpolate orientation in quaternion space.
      this.heldRotationEuler.set(this.heldRotationOffset.x,this.heldRotationOffset.y,this.heldRotationOffset.z,'XYZ');
      this.heldOffsetQuaternion.setFromEuler(this.heldRotationEuler);
      this.heldTargetQuaternion.copy(this.heldBaseQuaternion).multiply(this.heldOffsetQuaternion).normalize();
      this.held.quaternion.slerp(this.heldTargetQuaternion,rotationAlpha);
      this.updateHeldGroupTransforms();

      if(!this.noclipMode){
        const heldSet=this._heldObjectSet||(this._heldObjectSet=new Set());heldSet.clear();
        for(const member of this.heldMembers)heldSet.add(member.object);
        let blocked=false;
        for(const item of this.heldMembers){
          const heldBox=this.world.getPropBounds(item.object,item.currentBounds);
          for(const other of this.world.props){
            if(heldSet.has(other)||other.userData?.ghost||other.userData?.held)continue;
            const otherBox=this.world.getPropBounds(other,this._otherBox);
            if(!heldBox.intersectsBox(otherBox))continue;
            const old=item.previousBounds;
            const overlapX=Math.max(0,Math.min(heldBox.max.x,otherBox.max.x)-Math.max(heldBox.min.x,otherBox.min.x));
            const overlapY=Math.max(0,Math.min(heldBox.max.y,otherBox.max.y)-Math.max(heldBox.min.y,otherBox.min.y));
            const overlapZ=Math.max(0,Math.min(heldBox.max.z,otherBox.max.z)-Math.max(heldBox.min.z,otherBox.min.z));
            const nowOverlap=overlapX*overlapY*overlapZ;
            const oldX=Math.max(0,Math.min(old.max.x,otherBox.max.x)-Math.max(old.min.x,otherBox.min.x));
            const oldY=Math.max(0,Math.min(old.max.y,otherBox.max.y)-Math.max(old.min.y,otherBox.min.y));
            const oldZ=Math.max(0,Math.min(old.max.z,otherBox.max.z)-Math.max(old.min.z,otherBox.min.z));
            const oldOverlap=oldX*oldY*oldZ;
            // Allow pulling a prop out of a pre-existing overlap. Only block a
            // move that materially increases penetration into another prop.
            if(nowOverlap>Math.max(.0005,oldOverlap+.0015)){blocked=true;break;}
          }
          if(blocked)break;
        }
        if(blocked){
          this.held.position.copy(this._previousHeldPosition);
          this.held.quaternion.copy(this._previousHeldQuaternion);
          this.updateHeldGroupTransforms();
        }
      }
      this.lastHeldPosition?.copy(this.held.position);
    }
    if(this.ghosts.length&&this.duplicateSource){
      const sourcePos=this.duplicateSource.position;
      const desired=this._duplicateDesired;
      if(this.duplicateRelative&&this.lastDuplicateOffset)desired.copy(sourcePos).add(this.lastDuplicateOffset);
      else{
        desired.copy(this.camera.position).addScaledVector(forward,this.duplicateDistance);
        desired.y=Math.max(0,desired.y-(this.ghost.userData.height||1)*.5);
      }
      // XYZ means free placement; X/Y/Z constrain one axis; XY/XZ/YZ constrain a plane.
      constrainDuplicatePosition(desired,sourcePos,this.duplicateAxis);
      desired.y=Math.max(0,desired.y);
      const follow=1-Math.exp(-13*frameDt);
      this._duplicateDelta.copy(desired).sub(this.ghost.position);
      this.ghost.position.lerp(desired,follow);
      for(let i=1;i<this.ghosts.length;i++){
        this._duplicateDesired.copy(this.ghost.position).add(this.duplicateSources[i].position).sub(sourcePos);
        this.ghosts[i].position.lerp(this._duplicateDesired,follow);
      }
    }
    for(const [root,helper] of this.selectionHelpers)if(root.parent)helper.update();
  }
  handleWheel(delta){if(this.placementGhost)this.placementDistance=THREE.MathUtils.clamp(this.placementDistance-delta*.003,1.1,12);else if(this.held){const min=this.heldMode==='hands'?this.handMinHoldDistance:1.3,max=this.heldMode==='hands'?this.handMaxHoldDistance:9;this.holdDistance=THREE.MathUtils.clamp(this.holdDistance-delta*.002,min,max);}else if(this.ghosts.length){if(this.duplicateRelative&&this.lastDuplicateOffset){const length=THREE.MathUtils.clamp(this.lastDuplicateOffset.length()-delta*.004,.4,10);this.lastDuplicateOffset.normalize().multiplyScalar(length);this.duplicateDistance=length;}else this.updateDuplicateDistance(-delta*.004);}}
  getTargetInfo(){const t=this.getTarget();return t?{label:t.root.userData.label,key:t.root.userData.modelKey,physicsEnabled:t.root.userData.physicsEnabled}:null;}
}
