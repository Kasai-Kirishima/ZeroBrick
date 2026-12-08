import * as THREE from 'three';

// Полностью аркадная система выстрела: виртуальная энергия, попадания по игровым
// объектам и персонажам. Не моделирует реальные характеристики огнестрельного оружия.
export class WeaponSystem {
  constructor(world,camera,player,avatar,nexbots,ui,audio){
    this.world=world;this.camera=camera;this.player=player;this.avatar=avatar;
    this.nexbots=nexbots;this.ui=ui;this.audio=audio;
    this.raycaster=new THREE.Raycaster();this.center=new THREE.Vector2(0,0);
    this.capacity=8;this.ammo=this.capacity;this.range=90;this.damage=34;
    this.cooldown=0;this.fireInterval=.085;this.reloadDuration=1.35;this.reloadLeft=0;
    this.equipped=false;this.aiming=false;this.triggerHeld=false;this.effects=[];this.decals=[];
    this.updateHud();
  }

  setEquipped(value){
    this.equipped=!!value;this.triggerHeld=false;
    if(!this.equipped)this.setAiming(false);
    this.avatar?.setWeaponVisible(this.equipped);
    this.avatar?.setBlueprintVisible(!this.equipped);
    this.ui?.setWeaponEquipped(this.equipped);
    this.updateHud();
  }

  setAiming(value){
    const next=!!value&&this.equipped&&!this.isReloading();
    this.aiming=next;this.player?.setAiming(next);this.ui?.setAimVisible(next);this.updateHud();
  }

  setTrigger(value){
    const next=!!value&&this.equipped&&!this.isReloading();
    if(!next){this.triggerHeld=false;return;}
    // Semi-automatic arcade input: one pointer press equals exactly one shot.
    // Holding a touch or mouse button never repeats shots.
    if(this.triggerHeld)return;
    this.triggerHeld=true;
    this.shoot();
  }

  isReloading(){return this.reloadLeft>0;}

  reload(){
    if(!this.equipped||this.isReloading()||this.ammo>=this.capacity)return;
    this.triggerHeld=false;this.setAiming(false);this.reloadLeft=this.reloadDuration;this.avatar?.setReloadPose?.(0.001);
    this.audio?.play('reload');this.updateHud();
  }

  update(dt){
    this.cooldown=Math.max(0,this.cooldown-dt);
    if(this.reloadLeft>0){
      this.reloadLeft=Math.max(0,this.reloadLeft-dt);
      const progress=1-(this.reloadLeft/this.reloadDuration);
      this.avatar?.setReloadPose?.(progress);
      if(this.reloadLeft===0){this.ammo=this.capacity;this.avatar?.setReloadPose?.(0);this.audio?.play('success');}
      this.updateHud();
    }
    for(let i=this.effects.length-1;i>=0;i--){
      const effect=this.effects[i];effect.life-=dt;
      const t=Math.max(0,effect.life/effect.duration);
      effect.material.opacity=t;
      if(effect.object.isMesh)effect.object.scale.setScalar(.55+(1-t)*1.4);
      if(effect.life<=0){
        this.world.scene.remove(effect.object);effect.object.geometry?.dispose();effect.material.dispose();
        this.effects.splice(i,1);
      }
    }
    for(let i=this.decals.length-1;i>=0;i--){
      const decal=this.decals[i];decal.life-=dt;
      decal.material.opacity=decal.life<12?Math.max(0,decal.life/12)*decal.baseOpacity:decal.baseOpacity;
      if(decal.life<=0 || !decal.root || decal.root.parent!==this.world.scene){this.disposeDecal(decal);this.decals.splice(i,1);}
    }
  }

  shoot(){
    if(!this.equipped||this.isReloading()||this.cooldown>0)return false;
    if(this.ammo<=0){this.triggerHeld=false;this.audio?.play('empty');return false;}
    this.ammo--;this.cooldown=this.fireInterval;this.player?.applyArcadeRecoil?.(this.aiming ? .026 : .032);
    this.raycaster.setFromCamera(this.center,this.camera);this.raycaster.far=this.range;
    const targets=[...this.world.props,...this.nexbots.items].filter(o=>o?.visible!==false);
    const hit=this.raycaster.intersectObjects(targets,true).find(h=>h.distance<=this.range);
    const end=hit?.point.clone();
    // Raycast сам по себе не отображается: визуальный лазер намеренно выключен.
    // Показываем только короткую отметку в точке попадания.
    if(hit){
      const root=this.findRoot(hit.object);
      if(root?.userData?.kind==='nexbot'){
        this.nexbots?.applyArcadeDamage(root,this.damage);
        this.createImpact(hit.point,hit.face?.normal,hit.object);
        this.ui?.showHitMarker?.();
      }else if(root?.userData?.kind==='prop'){
        this.createImpact(hit.point,hit.face?.normal,hit.object);
        this.ui?.showHitMarker?.();
      }
    }
    this.audio?.play('shoot');this.updateHud();return true;
  }

  findRoot(object){
    let node=object;
    while(node&&node!==this.world.scene){if(node.userData?.kind)return node;node=node.parent;}
    return null;
  }

  createImpact(position,localNormal,hitObject){
    if(!hitObject?.isObject3D)return;
    const normal=(localNormal?.clone()||new THREE.Vector3(0,1,0)).normalize();
    const group=new THREE.Group();group.name='ArcadeImpactDecal';
    const discMat=new THREE.MeshBasicMaterial({color:0x171a14,transparent:true,opacity:.78,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2});
    const disc=new THREE.Mesh(new THREE.CircleGeometry(.105,18),discMat);
    const rimMat=new THREE.MeshBasicMaterial({color:0x555c4b,transparent:true,opacity:.42,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-3});
    const rim=new THREE.Mesh(new THREE.RingGeometry(.082,.112,18),rimMat);
    group.add(disc,rim);
    const normalAxis=new THREE.Vector3(0,0,1);
    group.quaternion.setFromUnitVectors(normalAxis,normal);
    const localPosition=hitObject.worldToLocal(position.clone());
    group.position.copy(localPosition).addScaledVector(normal,.004);
    // A tiny deterministic rotation avoids repeated identical marks while staying lightweight.
    group.rotateZ(Math.random()*Math.PI*2);
    // Parent to the exact hit mesh so the mark follows the prop when it moves.
    hitObject.add(group);
    // A single shared material keeps each decal inexpensive.
    const material={
      get opacity(){return discMat.opacity;},
      set opacity(v){discMat.opacity=v;rimMat.opacity=v*.54;},
      dispose(){discMat.dispose();rimMat.dispose();}
    };
    this.decals.push({object:group,material,root:this.findRoot(hitObject),life:75,baseOpacity:.78});
    while(this.decals.length>70){const old=this.decals.shift();this.disposeDecal(old);}
  }

  disposeDecal(decal){
    decal.object.parent?.remove(decal.object);
    decal.object.children.forEach(c=>c.geometry?.dispose());
    decal.material.dispose();
  }

  updateHud(){
    const state=this.isReloading()?'ЗАРЯДКА':this.ammo===0?'НЕТ ЭНЕРГИИ':this.aiming?'ПРИЦЕЛ': 'ГОТОВ';
    this.ui?.setWeaponState({equipped:this.equipped,ammo:this.ammo,maxAmmo:this.capacity,state});
  }

  reset(){
    this.triggerHeld=false;this.setAiming(false);this.setEquipped(false);
    for(const e of this.effects){this.world.scene.remove(e.object);e.object.geometry?.dispose();e.material.dispose();}
    this.effects=[];
    for(const d of this.decals)this.disposeDecal(d);
    this.decals=[];this.ammo=this.capacity;this.reloadLeft=0;this.cooldown=0;this.avatar?.setReloadPose?.(0);this.updateHud();
  }

  dispose(){
    this.triggerHeld=false;this.setAiming(false);
    for(const e of this.effects){this.world.scene.remove(e.object);e.object.geometry?.dispose();e.material.dispose();}
    this.effects=[];
    for(const d of this.decals)this.disposeDecal(d);
    this.decals=[];
  }
}
