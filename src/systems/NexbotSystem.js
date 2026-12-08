import * as THREE from 'three';

export class NexbotSystem {
  constructor(world,player,ui){this.world=world;this.player=player;this.ui=ui;this.items=[];this._delta=new THREE.Vector3();}
  async add({name='Нексбот',imageData='',mode='stand',id=null,hp=100,maxHp=null,size=1,position=null,spawnSourceId=null,groupId=null}={}){
    if(this.items.length>=25){this.ui?.toast('Достигнут лимит персонажей для этой карты');return null;}
    let texture=null;
    // Use only the image supplied for this Nexbot; otherwise use a plain material.
    if(imageData){
      texture=await new Promise((resolve,reject)=>new THREE.TextureLoader().load(imageData,resolve,undefined,reject));
      texture.colorSpace=THREE.SRGBColorSpace;
    }
    const root=new THREE.Group();
    const material=new THREE.MeshBasicMaterial({
      ...(texture?{map:texture,transparent:true}:{color:0x6f8958}),
      side:THREE.DoubleSide,depthTest:true,depthWrite:true,alphaTest:.035
    });
    const sprite=new THREE.Mesh(new THREE.PlaneGeometry(1.2,1.65),material);sprite.position.y=.9;sprite.renderOrder=0;root.add(sprite);
    const botSize=THREE.MathUtils.clamp(Number(size)||1,.5,2.6);root.scale.setScalar(botSize);
    const forward=this.player.getForward(new THREE.Vector3());
    if(position)root.position.set(Number(position.x)||0,Number(position.y)||0,Number(position.z)||0);else root.position.copy(this.player.position).addScaledVector(forward,5);
    root.position.y=this.world.getGroundHeightAt(root.position.x,root.position.z,.45,Infinity);
    const maximum=Math.round(THREE.MathUtils.clamp(Number(maxHp)||Number(hp)||100,10,1000));
    root.userData={id:id||crypto.randomUUID?.()||`${Date.now()}`,kind:'nexbot',name,imageData,mode,hp:THREE.MathUtils.clamp(Number(hp)||maximum,1,maximum),maxHp:maximum,size:botSize,hitFlash:0,disabled:false,basePosition:root.position.clone(),target:root.position.clone(),speed:mode==='follow'?2.25:1.1,tagCooldown:0,spawnSourceId,groupId};
    this.world.scene.add(root);this.world.nexbots.push(root);this.items.push(root);
    this.ui?.toast(`${name} добавлен на карту`);return root;
  }
  applyArcadeDamage(bot,amount=34){
    if(!bot||!this.items.includes(bot)||bot.userData.disabled)return;
    const d=bot.userData;d.hp=Math.max(0,(Number(d.hp)||d.maxHp||100)-Math.max(1,Number(amount)||1));d.hitFlash=.14;
    if(d.hp<=0){d.disabled=true;bot.visible=false;this.ui?.toast(`${d.name}: отключён`);}
    else this.ui?.toast(`${d.name}: ${d.hp} / ${d.maxHp} HP`);
  }
  update(dt){
    for(const bot of this.items){
      const d=bot.userData;if(d.disabled)continue;
      if(d.hitFlash>0){d.hitFlash=Math.max(0,d.hitFlash-dt);const mat=bot.children[0]?.material;if(mat?.color)mat.color.setHex(0xffc76b);}
      else{const mat=bot.children[0]?.material;if(mat?.color)mat.color.setHex(0xffffff);}
      if(d.mode==='wander'){
        if(bot.position.distanceTo(d.target)<.8||!d.targetAt||performance.now()>d.targetAt){d.target=new THREE.Vector3(d.basePosition.x+(Math.random()-.5)*15,0,d.basePosition.z+(Math.random()-.5)*15);d.targetAt=performance.now()+2500+Math.random()*3500;}
      }else if(d.mode==='follow'){
        d.target.set(this.player.position.x,bot.position.y,this.player.position.z);
        const distance=Math.hypot(bot.position.x-this.player.position.x,bot.position.z-this.player.position.z);
        if(distance<1.18&&d.tagCooldown<=0&&!this.player.downed){
          const damage=this.player.applyDamage(12);d.tagCooldown=1.05;
          if(damage)this.ui?.toast(`${d.name} нанёс ${damage} урона`);
        }
      }
      if(d.tagCooldown>0)d.tagCooldown=Math.max(0,d.tagCooldown-dt);
      if(d.mode!=='stand'){
        const delta=this._delta.subVectors(d.target,bot.position);delta.y=0;
        if(delta.length()>.3){delta.normalize();bot.position.addScaledVector(delta,(d.speed||1)*dt);}
      }
      const sprite=bot.children[0];if(sprite)sprite.lookAt(this.player.position.x,bot.position.y+sprite.position.y,this.player.position.z);
    }
  }
  serialize(){return this.items.filter(b=>!b.userData.disabled).map(b=>({kind:'nexbot',id:b.userData.id,name:b.userData.name,imageData:b.userData.imageData,mode:b.userData.mode,hp:b.userData.hp,maxHp:b.userData.maxHp,size:b.userData.size,x:b.position.x,y:b.position.y,z:b.position.z,spawnSourceId:b.userData.spawnSourceId||null,groupId:b.userData.groupId||null}));}
  async restore(items=[]){for(const b of items){try{const root=await this.add({name:b.name,imageData:b.imageData,mode:b.mode,id:b.id,hp:b.hp,maxHp:b.maxHp,size:b.size,position:{x:b.x||0,y:b.y||0,z:b.z||0},spawnSourceId:b.spawnSourceId||null,groupId:b.groupId||null});if(root)root.userData.basePosition=root.position.clone();}catch(e){console.warn('Nexbot restore failed',e);}}}
  removeAll(){for(const b of this.items)this.world.scene.remove(b);this.items=[];this.world.nexbots=[];}
}
