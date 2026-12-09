import * as THREE from 'three';

export class PlayerAvatar {
  constructor(world,player,ui){
    this.world=world;this.player=player;this.ui=ui;
    this.visible=false;this.blueprintVisible=false;this.weaponVisible=false;this.gravityPistolVisible=false;this.medicineVisible=false;this.medicineAnimationTime=-1;this.activeItem='hands';
    this.root=new THREE.Group();this.root.name='ZeroBrick_Player';
    this.body=new THREE.Group();this.root.add(this.body); // third-person body is intentionally not added to the scene
    this.rightHand=null;this.weaponThird=null;this.blueprintThird=null;this.muzzle=null;
    this.fpRig=new THREE.Group();this.fpRig.name='FirstPersonHands';
    this.fpScene=new THREE.Scene();this.fpScene.name='FirstPersonOverlayScene';this.fpScene.add(new THREE.AmbientLight(0xffffff,1.35));const fpKeyLight=new THREE.DirectionalLight(0xffffff,1.1);fpKeyLight.position.set(-.45,.9,1);this.fpScene.add(fpKeyLight);this.fpAnchor=new THREE.Group();this.fpAnchor.name='FirstPersonCameraAnchor';this.fpScene.add(this.fpAnchor);this.fpAnchor.add(this.fpRig);
    this.world.scene.add(this.player.camera);
    this.buildFirstPersonArms();
    this.fpRig.visible=false;this.root.visible=false;
    this.loadHeldItems();
  }
  material(color,roughness=.82){return new THREE.MeshStandardMaterial({color,roughness,metalness:.04});}
  mesh(geometry,material,parent,position){const o=new THREE.Mesh(geometry,material);o.position.set(...position);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o;}
  buildFirstPersonArms(){
    // Arms are built as continuous sleeves from the lower screen edge to the item grip.
    // The elbow ends remain below the camera frame so no detached sleeve caps are visible.
    const sleeve=this.material(0x66765a),skin=this.material(0xc39a7a);
    for(const mat of [sleeve,skin]){mat.depthTest=true;mat.depthWrite=true;mat.transparent=false;mat.opacity=1;mat.side=THREE.DoubleSide;mat.toneMapped=false;}
    this.fpRig.position.set(0,0,0);this.fpRig.frustumCulled=false;this.fpRig.renderOrder=0;
    const makeArm=(name)=>{
      const group=new THREE.Group();group.name=name;this.fpRig.add(group);
      const forearm=new THREE.Mesh(new THREE.CylinderGeometry(.132,.142,1,16,1,false),sleeve);
      forearm.castShadow=false;forearm.receiveShadow=false;forearm.frustumCulled=false;forearm.renderOrder=3000;group.add(forearm);
      const hand=new THREE.Mesh(new THREE.SphereGeometry(.122,16,12),skin);hand.scale.set(1,.82,1.18);hand.castShadow=false;hand.frustumCulled=false;hand.renderOrder=3000;group.add(hand);
      const thumb=new THREE.Mesh(new THREE.CapsuleGeometry(.031,.075,3,7),skin);thumb.position.set(.038,-.005,-.018);thumb.rotation.z=-.72;thumb.frustumCulled=false;thumb.renderOrder=3000;group.add(thumb);
      group.userData.parts={forearm,hand,thumb};
      return group;
    };
    this.fpLeftArm=makeArm('LeftForearm');
    this.fpRightArm=makeArm('RightForearm');
    this.fpWeaponMount=new THREE.Group();
    this.fpWeaponMount.name='VintarMount';
    this.fpWeaponMount.position.set(.015,-.305,-.80);
    this.reloadBase={position:this.fpWeaponMount.position.clone(),rotation:this.fpWeaponMount.rotation.clone()};
    this.fpRig.add(this.fpWeaponMount);
    this.fpGravityMount=new THREE.Group();this.fpGravityMount.name='GravityPistolMount';this.fpGravityMount.position.set(.205,-.285,-.74);this.fpGravityMount.visible=false;this.fpRig.add(this.fpGravityMount);
    this.fpBlueprint=new THREE.Group();this.fpBlueprint.name='BlueprintMount';
    this.fpBlueprint.position.set(0,-.34,-.82);
    this.fpRig.add(this.fpBlueprint);
    this.fpMedicineMount=new THREE.Group();this.fpMedicineMount.name='MedicineMount';this.fpMedicineMount.position.set(.13,-.34,-.66);this.fpMedicineMount.scale.setScalar(.92);this.fpMedicineMount.visible=false;this.fpRig.add(this.fpMedicineMount);
    this.medicineItem=null;this.medicineCapPivot=null;this.medicineCapBaseQuaternion=new THREE.Quaternion();this.pendingMedicineUse=false;this.onMedicineAnimationComplete=null;
  }
  placeArm(group,elbow,wrist){
    const parts=group?.userData?.parts;if(!parts)return;
    const a=new THREE.Vector3(...elbow),b=new THREE.Vector3(...wrist),delta=b.clone().sub(a),length=delta.length();
    parts.forearm.position.copy(a).add(b).multiplyScalar(.5);
    parts.forearm.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
    parts.forearm.scale.set(1,length,1);
    parts.hand.position.copy(b);
    parts.thumb.position.copy(b).add(new THREE.Vector3(group===this.fpLeftArm ? .035 : -.035,-.005,-.018));
    parts.thumb.quaternion.copy(parts.forearm.quaternion);
  }
  makeBlueprint(){
    const g=new THREE.Group();g.name='HandheldBlueprint';return g;
  }
  addFallbackBlueprint(group){
    const paper=new THREE.Mesh(new THREE.BoxGeometry(.27,.34,.018),new THREE.MeshStandardMaterial({color:0xb8c99a,roughness:.9}));paper.castShadow=true;group.add(paper);
    const lineMat=new THREE.MeshBasicMaterial({color:0x40583d});
    for(let i=0;i<4;i++){const line=new THREE.Mesh(new THREE.BoxGeometry(.17,.006,.003),lineMat);line.position.set(0,.09-i*.055,.012);group.add(line);}
  }
  fitItem(source,maxSize=.72){
    // Scale a wrapper so the model's centring offset is scaled too. Applying the
    // offset directly to the GLTF root leaves large source offsets unscaled and
    // can place a held model below the camera (notably vintar.glb).
    const item=new THREE.Group();item.name='HeldItemFit';
    const model=source.clone(true);model.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(model);
    if(box.isEmpty())return item;
    const size=box.getSize(new THREE.Vector3());const center=box.getCenter(new THREE.Vector3());
    model.position.sub(center);item.add(model);
    const max=Math.max(size.x,size.y,size.z,.001);item.scale.setScalar(maxSize/max);
    item.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;o.frustumCulled=false;o.renderOrder=3000;o.material=Array.isArray(o.material)?o.material.map(m=>m.clone()):o.material.clone();const mats=Array.isArray(o.material)?o.material:[o.material];for(const mat of mats){mat.depthTest=true;mat.depthWrite=true;mat.transparent=false;mat.opacity=1;mat.alphaTest=0;mat.toneMapped=false;if(mat.map)mat.map.colorSpace=THREE.SRGBColorSpace;}}});
    return item;
  }
  async loadHeldItems(){
    if(this.heldItemsLoading)return;this.heldItemsLoading=true;
    try{
      const weaponModel=await this.world.getModel('vintar');
      const first=this.fitItem(weaponModel,.78);
      // In the supplied GLB the barrel/muzzle is on local -Z; keep the model unflipped so it points away from the camera.
      first.rotation.set(0,0,0);first.position.set(0,0,0);
      this.fpWeaponMount.add(first);
      this.reloadBase={position:this.fpWeaponMount.position.clone(),rotation:this.fpWeaponMount.rotation.clone()};
      this.muzzle=new THREE.Object3D();this.muzzle.position.set(0,0,-.17);first.add(this.muzzle);
    }catch(error){console.warn('User Vintar asset unavailable:',error);}
    try{
      const gravityModel=await this.world.getModel('gravipistol');
      const gravityItem=this.fitItem(gravityModel,.56);gravityItem.rotation.set(0,Math.PI,0);gravityItem.position.set(0,-.015,-.025);this.fpGravityMount.add(gravityItem);
    }catch(error){console.warn('Gravity pistol model unavailable:',error);}
    try{
      const blueprintModel=await this.world.getModel('chertesh'); // uses the exact same texture/material path as the spawned prop
      const first=this.fitItem(blueprintModel,.70);
      first.position.set(0,0,0);first.rotation.set(.05,0,0);
      this.fpBlueprint.add(first);
    }catch(error){console.warn('Blueprint model unavailable; using simple in-game blueprint.',error);this.addFallbackBlueprint(this.fpBlueprint);}
    try{
      const medicineModel=await this.world.getModel('Tabletki');
      const medicine=this.fitItem(medicineModel,.34);medicine.rotation.set(0,0,0);medicine.position.set(0,0,0);this.fpMedicineMount.add(medicine);this.medicineItem=medicine;
      this.medicineCapPivot=medicine.getObjectByName('PillCapPivot');
      if(this.medicineCapPivot)this.medicineCapBaseQuaternion.copy(this.medicineCapPivot.quaternion);
    }catch(error){console.warn('Medicine model unavailable:',error);}
    this.syncHeldVisibility();this.heldItemsLoading=false;if(this.pendingMedicineUse){this.pendingMedicineUse=false;this.playMedicineAnimation();}
  }
  syncHeldVisibility(){
    const weapon=this.weaponVisible;
    const gravity=this.gravityPistolVisible&&!weapon;
    const blueprint=this.blueprintVisible&&!weapon&&!gravity;
    const medicine=this.medicineVisible&&!weapon&&!gravity&&!blueprint;
    this.fpWeaponMount.visible=this.visible&&weapon;
    this.fpGravityMount.visible=this.visible&&gravity;
    this.fpBlueprint.visible=this.visible&&blueprint;
    this.fpMedicineMount.visible=this.visible&&medicine;
    if(this.fpLeftArm&&this.fpRightArm){
      // Hide the viewmodel completely while empty-handed. Arms appear only when
      // holding the weapon or blueprint and remain depth-tested against the world.
      const showArms=this.visible&&(weapon||blueprint||gravity||medicine);
      this.fpLeftArm.visible=showArms;this.fpRightArm.visible=showArms;
      if(weapon){
        // Left hand supports the forward handguard; right hand stays at the rear grip.
        this.placeArm(this.fpLeftArm,[-.46,-.93,-.44],[-.16,-.405,-.96]);
        this.placeArm(this.fpRightArm,[.46,-.93,-.44],[.16,-.395,-.68]);
        this.weaponArmAnchors={leftElbow:[-.46,-.93,-.44],leftWrist:[-.16,-.405,-.96],rightElbow:[.46,-.93,-.44],rightWrist:[.16,-.395,-.68]};
      }else if(gravity){
        this.placeArm(this.fpLeftArm,[-.30,-.91,-.43],[.11,-.42,-.91]);
        this.placeArm(this.fpRightArm,[.55,-.91,-.43],[.39,-.37,-.65]);
      }else if(medicine){
        this.placeArm(this.fpLeftArm,[-.44,-.92,-.40],[-.10,-.43,-.69]);
        this.placeArm(this.fpRightArm,[.46,-.92,-.40],[.18,-.39,-.63]);
      }else if(blueprint){
        // Palms touch the two side edges of the blueprint instead of pulling it apart.
        this.placeArm(this.fpLeftArm,[-.46,-.93,-.44],[-.30,-.42,-.94]);
        this.placeArm(this.fpRightArm,[.46,-.93,-.44],[.30,-.42,-.94]);
      }else{
        // No arms are displayed while empty-handed.
      }
    }
  }


  setReloadPose(progress=0){
    if(!this.reloadBase||!this.fpWeaponMount)return;
    const t=THREE.MathUtils.clamp(Number(progress)||0,0,1);
    const phase=Math.sin(Math.PI*t);
    this.fpWeaponMount.position.copy(this.reloadBase.position).add(new THREE.Vector3(.035*phase,-.17*phase,.07*phase));
    this.fpWeaponMount.rotation.copy(this.reloadBase.rotation);
    this.fpWeaponMount.rotation.x+=.36*phase;
    this.fpWeaponMount.rotation.z-=.10*phase;
    const a=this.weaponArmAnchors;
    if(a&&this.weaponVisible){
      const wrist=[a.rightWrist[0]+.10*phase,a.rightWrist[1]-.035*phase,a.rightWrist[2]+.055*phase];
      this.placeArm(this.fpLeftArm,a.leftElbow,a.leftWrist);
      this.placeArm(this.fpRightArm,a.rightElbow,wrist);
    }
  }

  playMedicineAnimation(){
    if(!this.medicineItem){this.pendingMedicineUse=true;return false;}
    this.weaponVisible=false;this.blueprintVisible=false;this.gravityPistolVisible=false;
    this.medicineVisible=true;this.medicineAnimationTime=0;
    this.fpMedicineMount.position.set(.13,-.34,-.66);this.fpMedicineMount.rotation.set(0,0,0);
    if(this.medicineCapPivot)this.medicineCapPivot.quaternion.copy(this.medicineCapBaseQuaternion);
    this.syncHeldVisibility();return true;
  }
  updateMedicineAnimation(dt){
    if(this.medicineAnimationTime<0)return;
    this.medicineAnimationTime+=Math.min(.05,Math.max(0,dt));
    const t=this.medicineAnimationTime,open=THREE.MathUtils.smoothstep(t,.28,.62),tilt=THREE.MathUtils.smoothstep(t,.72,1.02),lower=THREE.MathUtils.smoothstep(t,1.45,1.95);
    this.fpMedicineMount.position.set(.13-.035*tilt,-.34+.16*tilt-.12*lower,-.66+.07*tilt);
    this.fpMedicineMount.rotation.set(-.05-1.04*tilt+.55*lower,0,.10*tilt);
    if(this.medicineCapPivot){this.medicineCapPivot.quaternion.copy(this.medicineCapBaseQuaternion);this.medicineCapPivot.rotateZ(-1.05*open*(1-lower));}
    if(t>=2.15){this.medicineAnimationTime=-1;this.medicineVisible=false;this.fpMedicineMount.visible=false;this.fpMedicineMount.position.set(.13,-.34,-.66);this.fpMedicineMount.rotation.set(0,0,0);if(this.medicineCapPivot)this.medicineCapPivot.quaternion.copy(this.medicineCapBaseQuaternion);this.syncHeldVisibility();const done=this.onMedicineAnimationComplete;this.onMedicineAnimationComplete=null;done?.();}
  }

  setVisible(value){this.visible=!!value;this.root.visible=false;this.syncViewMode();}
  setEmptyHands(){this.activeItem='hands';this.weaponVisible=false;this.blueprintVisible=false;this.gravityPistolVisible=false;this.medicineVisible=false;this.medicineAnimationTime=-1;this.syncHeldVisibility();}
  setBlueprintVisible(value){this.activeItem=value?'blueprint':'hands';this.blueprintVisible=!!value;this.weaponVisible=false;this.gravityPistolVisible=false;this.medicineVisible=false;this.medicineAnimationTime=-1;this.syncHeldVisibility();}
  setWeaponVisible(value){this.activeItem=value?'weapon':'hands';this.weaponVisible=!!value;this.blueprintVisible=false;this.gravityPistolVisible=false;this.medicineVisible=false;this.medicineAnimationTime=-1;this.syncHeldVisibility();}
  setGravityPistolVisible(value){this.activeItem=value?'gravipistol':'hands';this.gravityPistolVisible=!!value;this.weaponVisible=false;this.blueprintVisible=false;this.medicineVisible=false;this.medicineAnimationTime=-1;this.syncHeldVisibility();}
  syncViewMode(){
    this.body.visible=false;
    this.fpRig.visible=this.visible;
    this.syncHeldVisibility();
  }

  getMuzzlePosition(out=new THREE.Vector3()){
    if(this.muzzle){this.player.camera.updateMatrixWorld(true);return this.muzzle.getWorldPosition(out);}
    return out.copy(this.player.position).add(new THREE.Vector3(0,1.35,0));
  }
  syncOverlayCamera(){
    // The overlay camera anchor follows the real camera, but the viewmodel is
    // rendered in a separate scene after the world pass. This lets hands and
    // weapon remain visible when the camera is inside a wall while still using
    // normal depth inside the viewmodel itself. World decals are already drawn.
    const camera=this.player.camera;
    camera.updateMatrixWorld(true);
    camera.getWorldPosition(this.fpAnchor.position);
    camera.getWorldQuaternion(this.fpAnchor.quaternion);
    camera.getWorldScale(this.fpAnchor.scale);
    this.fpAnchor.updateMatrixWorld(true);
  }

  update(dt=0,player=this.player){
    // Medicine use is a gameplay action, not a viewmodel-only effect. Let its
    // timer and completion callback finish even when the player is seated and
    // the first-person rig is hidden.
    this.updateMedicineAnimation(dt);
    // No wall retraction: the overlay pass deliberately draws the hands and
    // held object above the world. Decals and world geometry remain behind them.
    this.fpRig.visible=this.visible&&!player?.sitting;
    if(!this.fpRig.visible)return;
    this.fpRig.position.set(0,0,0);
    this.syncOverlayCamera();
  }
}