import * as THREE from 'three';

const VALID_MODES=new Set(['pull','push','rotate','impulse']);
const clamp=(n,a,b)=>THREE.MathUtils.clamp(Number(n)||0,a,b);

/** First-person gravity tool: ray beam, held rigid groups and directional impulses. */
export class GravityToolSystem {
  constructor(world,camera,player,avatar,ui){
    this.world=world;this.camera=camera;this.player=player;this.avatar=avatar;this.ui=ui;
    this.equipped=false;this.primaryHeld=false;this.mode='pull';this.directionAxis='camera';this.rotationAxis='y';this.rotationAngle=45;
    this.holdDistance=4.2;this.maxDistance=24;this.pushPower=8;this.impulsePower=28;
    this.heldRoot=null;this.heldMembers=[];this.baseQuaternion=new THREE.Quaternion();
    this.raycaster=new THREE.Raycaster();this.ndc=new THREE.Vector2(0,0);
    this.direction=new THREE.Vector3();this.origin=new THREE.Vector3();this.end=new THREE.Vector3();this.targetPosition=new THREE.Vector3();
    this.inverseQuaternion=new THREE.Quaternion();this.deltaQuaternion=new THREE.Quaternion();this.axisVector=new THREE.Vector3();
    this.lineGeometry=new THREE.BufferGeometry();this.lineGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(6),3));
    this.lineMaterial=new THREE.LineBasicMaterial({color:0x64e8ff,transparent:true,opacity:.72,depthTest:true,depthWrite:false});
    this.beam=new THREE.Line(this.lineGeometry,this.lineMaterial);this.beam.name='GravityPistolBeam';this.beam.frustumCulled=false;this.beam.renderOrder=12;this.beam.visible=false;
    this.hitDot=new THREE.Mesh(new THREE.SphereGeometry(.055,10,8),new THREE.MeshBasicMaterial({color:0x9af2ff,transparent:true,opacity:.95,depthTest:true,depthWrite:false}));
    this.hitDot.name='GravityPistolHitPoint';this.hitDot.renderOrder=13;this.hitDot.visible=false;
    this.world.scene.add(this.beam,this.hitDot);
    this.lastHit=null;this.cooldown=0;
  }
  equip(value=true){
    this.equipped=!!value;
    if(!this.equipped)this.release();
    this.primaryHeld=false;this.beam.visible=false;this.hitDot.visible=false;
    this.avatar?.setGravityPistolVisible?.(this.equipped);
    this.ui?.setGravityEquipped?.(this.equipped);
  }
  setPrimaryHeld(value){this.primaryHeld=!!value&&this.equipped;if(!this.primaryHeld){this.beam.visible=false;this.hitDot.visible=false;}return this.primaryHeld;}
  setMode(mode){
    if(!VALID_MODES.has(mode))return false;
    if(mode!==this.mode&&this.heldRoot)this.release();
    this.mode=mode;this.ui?.setGravityMode?.(mode);return true;
  }
  setDirectionAxis(axis){this.directionAxis=['camera','x','-x','y','-y','z','-z'].includes(axis)?axis:'camera';return this.directionAxis;}
  setRotation(axis,angle){this.rotationAxis=['x','y','z'].includes(axis)?axis:'y';this.rotationAngle=clamp(angle,1,180);}
  setPowers(push,impulse){this.pushPower=clamp(push,1,24);this.impulsePower=clamp(impulse,4,60);}
  adjustDistance(amount){if(this.heldRoot)this.holdDistance=clamp(this.holdDistance+Number(amount||0),1.2,12);return this.holdDistance;}
  getDirection(out=this.direction){
    if(this.directionAxis==='x')return out.set(1,0,0);
    if(this.directionAxis==='-x')return out.set(-1,0,0);
    if(this.directionAxis==='y')return out.set(0,1,0);
    if(this.directionAxis==='-y')return out.set(0,-1,0);
    if(this.directionAxis==='z')return out.set(0,0,1);
    if(this.directionAxis==='-z')return out.set(0,0,-1);
    return this.camera.getWorldDirection(out).normalize();
  }
  pickTarget(){
    this.camera.updateMatrixWorld(true);this.raycaster.setFromCamera(this.ndc,this.camera);this.raycaster.near=.1;this.raycaster.far=this.maxDistance;
    const candidates=this.world.props.filter(p=>p.visible!==false&&!p.userData?.ghost&&!p.userData?.placementPreview&&p.userData?.kind==='prop'&&!p.userData?.held);
    const hits=this.raycaster.intersectObjects(candidates,true);
    for(const hit of hits){let root=hit.object;while(root&&root!==this.world.scene&&root.userData?.kind!=='prop')root=root.parent;if(root?.userData?.kind==='prop')return {root,hit};}
    return null;
  }
  getGroup(root){
    const groupId=root?.userData?.groupId;
    return groupId?this.world.props.filter(p=>p===root||p.userData?.groupId===groupId):[root];
  }
  primaryAction(){
    if(!this.equipped)return false;
    if(this.mode==='pull'){
      if(this.heldRoot){this.release();return true;}
      const picked=this.pickTarget();if(!picked){this.ui?.toast('Наведи луч на предмет');return false;}
      const root=picked.root,box=this.world.getPropBounds(root,new THREE.Box3()),size=box.getSize(new THREE.Vector3());
      if((root.userData.mass||10)>500||Math.max(size.x,size.y,size.z)>12){this.ui?.toast('Предмет слишком тяжёлый или крупный');return false;}
      this.heldRoot=root;this.holdDistance=THREE.MathUtils.clamp(picked.hit.distance,2.1,9);this.baseQuaternion.copy(root.quaternion).normalize();this.inverseQuaternion.copy(this.baseQuaternion).invert();
      this.heldMembers=this.getGroup(root).map(object=>({object,offset:object.position.clone().sub(root.position).applyQuaternion(this.inverseQuaternion),quaternion:object.quaternion.clone(),physicsEnabled:!!object.userData.physicsEnabled,frozen:!!object.userData.frozen}));
      for(const item of this.heldMembers){const d=item.object.userData;d.held=true;d.physicsEnabled=false;d.frozen=true;d.sleeping=true;d.velocity?.set?.(0,0,0);d.angularVelocity?.set?.(0,0,0);}
      this.ui?.toast('Объект захвачен · колесо меняет дистанцию');return true;
    }
    const picked=this.pickTarget();if(!picked){this.ui?.toast('Луч не коснулся объекта');return false;}
    const root=picked.root;const dir=this.getDirection(new THREE.Vector3());
    if(this.mode==='rotate'){
      const axis=this.axisVector.set(this.rotationAxis==='x'?1:0,this.rotationAxis==='y'?1:0,this.rotationAxis==='z'?1:0);
      const delta=new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(this.rotationAngle));
      root.quaternion.multiply(delta).normalize();root.userData.sleeping=false;root.userData._stableTimer=0;
      this.ui?.toast(`Поворот ${this.rotationAngle}° по оси ${this.rotationAxis.toUpperCase()}`);return true;
    }
    const velocity=root.userData.velocity||(root.userData.velocity=new THREE.Vector3());
    const amount=this.mode==='impulse'?this.impulsePower:this.pushPower;
    velocity.addScaledVector(dir,amount).clampLength(0,this.mode==='impulse'?36:12);
    root.userData.physicsEnabled=true;root.userData.frozen=false;root.userData.sleeping=false;root.userData._stableTimer=0;
    root.userData.angularVelocity||(root.userData.angularVelocity=new THREE.Vector3());
    const radial=new THREE.Vector3().subVectors(picked.hit.point,root.position);
    root.userData.angularVelocity.add(new THREE.Vector3().crossVectors(radial,dir).multiplyScalar(this.mode==='impulse'?.55:.18)).clampLength(0,2.4);
    this.ui?.toast(this.mode==='impulse'?'Импульс передан объекту':'Объект оттолкнут');return true;
  }
  secondaryAction(){
    if(!this.equipped)return false;
    if(this.heldRoot){
      const direction=this.getDirection(new THREE.Vector3());
      for(const item of this.heldMembers){const d=item.object.userData;d.held=false;d.physicsEnabled=true;d.frozen=false;d.sleeping=false;d.velocity||(d.velocity=new THREE.Vector3());d.velocity.copy(direction).multiplyScalar(9);d.angularVelocity||(d.angularVelocity=new THREE.Vector3());d.angularVelocity.set(0,0,0);}
      this.heldRoot=null;this.heldMembers=[];this.ui?.toast('Предмет отпущен с импульсом');return true;
    }
    return this.primaryAction();
  }
  release(){
    if(!this.heldRoot)return;
    for(const item of this.heldMembers){const d=item.object.userData;d.held=false;d.physicsEnabled=item.physicsEnabled;d.frozen=item.frozen;d.sleeping=!item.physicsEnabled||item.frozen;d.velocity||(d.velocity=new THREE.Vector3());d.angularVelocity||(d.angularVelocity=new THREE.Vector3());d.velocity.set(0,0,0);d.angularVelocity.set(0,0,0);}
    this.heldRoot=null;this.heldMembers=[];
  }
  handleWheel(delta){if(this.heldRoot)this.holdDistance=clamp(this.holdDistance-delta*.003,1.2,12);}
  update(dt){
    if(!this.equipped){this.beam.visible=false;this.hitDot.visible=false;return;}
    this.cooldown=Math.max(0,this.cooldown-dt);
    this.camera.updateMatrixWorld(true);this.origin.copy(this.camera.position);const direction=this.camera.getWorldDirection(this.direction).normalize();
    if(this.primaryHeld){
      const picked=this.pickTarget();
      this.end.copy(this.origin).addScaledVector(direction,picked?.hit.distance??this.maxDistance);
      if(picked){this.hitDot.position.copy(picked.hit.point);this.hitDot.visible=true;this.lastHit=picked.root;}else{this.hitDot.visible=false;this.lastHit=null;}
      const attr=this.lineGeometry.attributes.position;attr.setXYZ(0,this.origin.x,this.origin.y,this.origin.z);attr.setXYZ(1,this.end.x,this.end.y,this.end.z);attr.needsUpdate=true;this.lineGeometry.computeBoundingSphere();
      this.beam.visible=true;
    }else{this.beam.visible=false;this.hitDot.visible=false;this.lastHit=null;}
    if(this.heldRoot){
      const desired=this.targetPosition.copy(this.origin).addScaledVector(direction,this.holdDistance);
      this.heldRoot.position.lerp(desired,1-Math.exp(-18*Math.min(dt,.05)));this.heldRoot.quaternion.slerp(this.baseQuaternion,1-Math.exp(-12*Math.min(dt,.05)));this.heldRoot.updateMatrixWorld(true);
      for(const item of this.heldMembers){if(item.object===this.heldRoot)continue;item.object.position.copy(this.heldRoot.position).add(this.axisVector.copy(item.offset).applyQuaternion(this.heldRoot.quaternion));item.object.quaternion.copy(item.quaternion);item.object.updateMatrixWorld(true);}
      if(this.primaryHeld){this.end.copy(this.heldRoot.position);this.hitDot.position.copy(this.end);this.hitDot.visible=true;}
    }
  }
  dispose(){this.release();this.world.scene.remove(this.beam,this.hitDot);this.lineGeometry.dispose();this.lineMaterial.dispose();this.hitDot.geometry.dispose();this.hitDot.material.dispose();}
}
