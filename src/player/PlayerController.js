import * as THREE from 'three';
import { resolveMovementState, advanceStamina } from './MovementRules.js';

export class PlayerController {
  constructor(camera,world,input){
    this.camera=camera;this.world=world;this.input=input;
    this.position=new THREE.Vector3(0,0,0);this.velocityY=0;this.yaw=0;this.pitch=0;
    this.radius=.34;this.height=1.72;this.grounded=true;this.mass=78; // kg: player mass participates in pushing props
    this.walkSpeed=5.2;this.runSpeed=8.1;this.crouchSpeed=2.5;this.jumpPower=6.45;this.gravity=9.81;
    this.active=false;this.cameraDistance=5.2;this.cameraMode='first';this.lookSensitivity=1.15;
    this.sitting=false;this.currentSeat=null;this.sitUp=new THREE.Vector3(0,1,0);this.sitForward=new THREE.Vector3(0,0,-1);this.seatBaseYaw=0;this.seatYawOffset=0;this.seatPitch=0;this.aiming=false;this.defaultFov=camera.fov||75;this.recoilKick=0;
    this.maxHealth=100;this.health=this.maxHealth;this.maxStamina=100;this.stamina=this.maxStamina;this.staminaDrain=30;this.staminaRegen=22;this.isSprinting=false;this.onStaminaChange=null;this._lastStaminaBucket=100;this.downed=false;this.fallPeakY=0;this.fallStartY=0;this.onHealthChange=null;this.onVoidRecovery=null;this.voidRecoveryCooldown=0;
    this.cameraTarget=new THREE.Vector3();this.cameraDirection=new THREE.Vector3();this.updateCamera();
  }
  reset(spawn={x:0,y:0,z:12}){
    const sx=Number.isFinite(Number(spawn.x))?Number(spawn.x):0,sz=Number.isFinite(Number(spawn.z))?Number(spawn.z):12;
    const supportY=this.world.getGroundHeightAt(sx,sz,this.radius,Infinity);
    this.position.set(sx,Math.max(0,supportY)+.015,sz);
    this.velocityY=0;this.yaw=0;this.pitch=0;this.grounded=true;this.height=1.72;this.voidRecoveryCooldown=0;
    this.health=this.maxHealth;this.stamina=this.maxStamina;this.isSprinting=false;this._lastStaminaBucket=100;this.onStaminaChange?.(this.stamina,this.maxStamina);this.downed=false;this.fallPeakY=this.position.y;this.fallStartY=this.position.y;this.onHealthChange?.(this.health,this.maxHealth);
    this.sitting=false;this.currentSeat=null;this.aiming=false;this.recoilKick=0;
    this.camera.fov=this.defaultFov;this.camera.updateProjectionMatrix();this.updateCamera();
  }
  setCameraDistance(distance){this.cameraDistance=THREE.MathUtils.clamp(Number(distance)||5.2,2.5,9);this.updateCamera();}
  setLookSensitivity(value){this.lookSensitivity=THREE.MathUtils.clamp(Number(value)||1,0.5,2.2);}
  setFov(value){this.defaultFov=THREE.MathUtils.clamp(Number(value)||78,60,100);if(!this.aiming){this.camera.fov=this.defaultFov;this.camera.updateProjectionMatrix();}return this.defaultFov;}
  setCameraMode(){this.cameraMode='first';this.updateCamera();return 'first';}
  toggleCameraMode(){this.cameraMode='first';this.updateCamera();return 'first';}
  setAiming(value){this.aiming=!!value;this.camera.fov=this.aiming?Math.max(38,this.defaultFov*.68):this.defaultFov;this.camera.updateProjectionMatrix();this.updateCamera();}
  applyArcadeRecoil(amount=.018){this.recoilKick=Math.min(.09,this.recoilKick+Math.max(0,amount));}
  restoreHealth(){this.health=this.maxHealth;this.downed=false;this.fallPeakY=this.position.y;this.fallStartY=this.position.y;this.onHealthChange?.(this.health,this.maxHealth);}
  heal(amount=25){if(this.downed)return 0;const before=this.health;const healing=Math.max(0,Number(amount)||0);this.health=THREE.MathUtils.clamp(this.health+healing,0,this.maxHealth);const restored=this.health-before;if(restored>0)this.onHealthChange?.(this.health,this.maxHealth);return restored;}
  applyDamage(amount=10){if(this.downed)return 0;const damage=Math.max(1,Number(amount)||1);this.health=THREE.MathUtils.clamp(this.health-damage,0,this.maxHealth);this.onHealthChange?.(this.health,this.maxHealth);if(this.health<=0){this.downed=true;this.active=false;}return damage;}
  applyFallDamage(distance){
    if(this.downed)return 0;
    const fallDistance=Number(distance);
    if(!Number.isFinite(fallDistance))return 0;

    // Gentle fall-damage curve: ordinary jumps and short drops are safe.
    // Damage grows progressively with the extra drop height instead of
    // applying the old steep, almost linear penalty from 1.35 metres.
    const safeDropHeight=3.5;
    const excessHeight=Math.max(0,fallDistance-safeDropHeight);
    if(excessHeight<=0)return 0;

    const damage=Math.min(
      this.maxHealth,
      Math.max(1,Math.round(excessHeight*2.2+excessHeight*excessHeight*.35))
    );
    this.health=THREE.MathUtils.clamp(this.health-damage,0,this.maxHealth);
    this.onHealthChange?.(this.health,this.maxHealth);
    if(this.health<=0){this.downed=true;this.active=false;}
    return damage;
  }
  getForward(out=new THREE.Vector3()){return out.set(-Math.sin(this.yaw),0,-Math.cos(this.yaw)).normalize();}
  getViewDirection(out=new THREE.Vector3()){
    const cp=Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw)*cp,Math.sin(this.pitch),-Math.cos(this.yaw)*cp).normalize();
  }
  update(dt){
    if(!this.active)return;
    if(this.voidRecoveryCooldown>0)this.voidRecoveryCooldown=Math.max(0,this.voidRecoveryCooldown-dt);
    const move=this.input.getMovement();
    if(!this.sitting)this.height=move.crouch?1.12:1.72;
    if(this.sitting&&(Math.abs(move.x)+Math.abs(move.z)>.1||this.input.consumeJump()))this.stand();
    const look=this.input.consumeLook();
    if(!this.sitting){
      const sensitivity=(this.input.isTouchDevice()?.0047:.00255)*this.lookSensitivity;
      this.yaw-=look.x*sensitivity;
      this.pitch-=look.y*sensitivity;
      // Positive pitch points upward in this controller; recoil lifts the view.
      if(this.recoilKick>0){this.pitch+=this.recoilKick;this.recoilKick*=Math.exp(-dt*15);if(this.recoilKick<.0005)this.recoilKick=0;}
      this.pitch=THREE.MathUtils.clamp(this.pitch,-1.22,1.22);
    }else{
      this.recoilKick=0;
      const seatSensitivity=(this.input.isTouchDevice()?.0042:.00235)*this.lookSensitivity;
      this.seatYawOffset=THREE.MathUtils.euclideanModulo(this.seatYawOffset-look.x*seatSensitivity+Math.PI,Math.PI*2)-Math.PI;
      this.seatPitch=THREE.MathUtils.clamp(this.seatPitch-look.y*seatSensitivity,-.58,.58);
      this.yaw=this.seatBaseYaw+this.seatYawOffset;
    }

    if(!this.sitting){
      const movement=resolveMovementState(move,this.stamina,{walk:this.walkSpeed,run:this.runSpeed,crouch:this.crouchSpeed});
      this.isSprinting=movement.sprinting;
      const previousBucket=Math.ceil(this.stamina/5);
      this.stamina=advanceStamina(this.stamina,this.maxStamina,this.isSprinting,dt,this.staminaDrain,this.staminaRegen);
      const staminaBucket=Math.ceil(this.stamina/5);
      if(staminaBucket!==previousBucket){this._lastStaminaBucket=staminaBucket;this.onStaminaChange?.(this.stamina,this.maxStamina);}
      const speed=movement.speed;
      const forward=this.getForward(),right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
      const delta=new THREE.Vector3().addScaledVector(right,move.x).addScaledVector(forward,-move.z).multiplyScalar(speed*dt);
      this.tryHorizontal(delta);

      const support=this.world.getGroundHeightAt(this.position.x,this.position.z,this.radius,this.position.y+.72);
      const supportObject=this.world.getGroundSupportAt?.(this.position.x,this.position.z,this.radius,this.position.y+.72);
      if(this.grounded){
        if(support>=this.position.y-.56){
          this.position.y=support;
          if(supportObject)this.applyStandingLoad(supportObject,dt);
          if(this.input.consumeJump()&&!move.crouch){this.velocityY=this.jumpPower;this.grounded=false;this.fallStartY=this.position.y;this.fallPeakY=this.position.y;}
        }else{
          this.grounded=false;this.fallStartY=this.position.y;this.fallPeakY=this.position.y;this.velocityY=0;
        }
      }
      if(!this.grounded){
        this.velocityY-=this.gravity*dt;
        let nextY=this.position.y+this.velocityY*dt;
        if(this.velocityY>0){
          const ceiling=this.world.getCeilingHeightAt(this.position.x,this.position.z,this.radius,this.position.y+this.height,nextY+this.height);
          if(Number.isFinite(ceiling)){nextY=ceiling-this.height;this.velocityY=0;}
        }
        const landing=this.world.getGroundHeightAt(this.position.x,this.position.z,this.radius,this.position.y+.04);
        this.fallPeakY=Math.max(this.fallPeakY,this.position.y);
        if(this.velocityY<=0 && nextY<=landing){
          const drop=Math.max(0,this.fallStartY-landing);
          this.position.y=landing;this.velocityY=0;this.grounded=true;
          this.applyFallDamage(drop);this.fallPeakY=landing;this.fallStartY=landing;
        }else this.position.y=nextY;
      }
    }else if(this.sitting&&this.currentSeat){
      if(!this.world.props.includes(this.currentSeat)||!this.applySeatedPose())this.stand();
    }
    if(!Number.isFinite(this.position.x+this.position.y+this.position.z)||this.position.y < -1.15){
      if(this.voidRecoveryCooldown<=0){const spawn=this.world.getSpawnPoint();const floor=this.world.getGroundHeightAt(spawn.x,spawn.z,this.radius,Infinity);this.position.set(spawn.x,Math.max(0,floor)+.02,spawn.z);this.velocityY=0;this.grounded=true;this.fallStartY=this.position.y;this.fallPeakY=this.position.y;this.voidRecoveryCooldown=1.2;this.onVoidRecovery?.();}
    }
    const max=this.world.worldHalf-this.radius-.1;
    this.position.x=THREE.MathUtils.clamp(this.position.x,-max,max);this.position.z=THREE.MathUtils.clamp(this.position.z,-max,max);
    this.updateCamera();
  }
  tryHorizontal(delta){
    if(!delta.lengthSq())return;
    const tryAxis=(axis,amount)=>{
      if(!amount)return;
      const candidate=this.position.clone();candidate[axis]+=amount;
      const oldY=this.position.y;
      const stepTop=this.world.getGroundHeightAt(candidate.x,candidate.z,this.radius,oldY+.40);
      const stepped=stepTop>oldY+.025 && stepTop<=oldY+.40;
      if(stepped)candidate.y=stepTop;
      const blocker=this.world.getBlockingProp(candidate,this.radius,this.height);
      if(!blocker){this.position.copy(candidate);if(stepped){this.grounded=true;this.velocityY=0;this.fallStartY=candidate.y;this.fallPeakY=candidate.y;}return;}
      const data=blocker.userData;
      // Player contact applies a bounded linear impulse and a small torque around
      // the model's computed centre of mass. No arbitrary spin impulse is added.
      if(!data.frozen&&!data.held){
        data.physicsEnabled=true;data.velocity ||= new THREE.Vector3();data.angularVelocity ||= new THREE.Vector3();
        const mass=Math.max(.1,data.mass||10),playerMass=this.mass||78;
        const isBall=data.colliderShape==='sphere';
        const impulse=Math.min(isBall?2.25:1.15,Math.abs(amount)*(isBall?10.5:7.0)*(playerMass/(playerMass+mass)));
        data.velocity[axis]+=Math.sign(amount)*impulse;data.velocity.clampLength?.(0,isBall?12:18);data.sleeping=false;data._stableTimer=0;
        const comLocal=data.centerOfMassLocal?.clone?.()||new THREE.Vector3(0,(data.height||1)*.5,0);
        const comWorld=blocker.localToWorld(comLocal);
        const contact=new THREE.Vector3(this.position.x,this.position.y+(isBall ? .12 : .78),this.position.z);
        const lever=contact.sub(comWorld);
        const pushVector=new THREE.Vector3(axis==='x'?Math.sign(amount)*impulse*mass:0,0,axis==='z'?Math.sign(amount)*impulse*mass:0);
        const torque=lever.cross(pushVector);
        const inertia=data.inertiaLocal||new THREE.Vector3(mass,mass,mass);
        const localTorque=torque.clone().applyQuaternion(blocker.quaternion.clone().invert());
        const minimumInertia=isBall ? .0001 : .12;
        const localDelta=new THREE.Vector3(localTorque.x/Math.max(minimumInertia,inertia.x),localTorque.y/Math.max(minimumInertia,inertia.y),localTorque.z/Math.max(minimumInertia,inertia.z)).multiplyScalar(isBall?1:.035).applyQuaternion(blocker.quaternion);
        data.angularVelocity.add(localDelta).clampLength?.(0,isBall?12:2.4);
      }
    };
    tryAxis('x',delta.x);
    tryAxis('z',delta.z);
  }
  applyStandingLoad(object,dt){
    const d=object?.userData;
    if(!d?.physicsEnabled||d.frozen||d.held||d.sleeping===undefined)return;
    const local=d.centerOfMassLocal?.clone?.()||new THREE.Vector3(0,(d.height||1)*.5,0);
    const center=object.localToWorld(local);
    const bounds=this.world.getPropBounds(object,new THREE.Box3());
    const contact=new THREE.Vector3(this.position.x,bounds.max.y,this.position.z);
    const lever=contact.sub(center);
    const force=new THREE.Vector3(0,-this.mass*this.gravity*.82,0);
    const torque=lever.cross(force);
    const inertia=d.inertiaLocal||new THREE.Vector3(d.mass||10,d.mass||10,d.mass||10);
    const localTorque=torque.applyQuaternion(object.quaternion.clone().invert());
    const delta=new THREE.Vector3(localTorque.x/Math.max(.12,inertia.x),localTorque.y/Math.max(.12,inertia.y),localTorque.z/Math.max(.12,inertia.z)).multiplyScalar(dt).applyQuaternion(object.quaternion);
    d.angularVelocity ||= new THREE.Vector3();
    d.angularVelocity.add(delta).clampLength?.(0,2.4);
    d.sleeping=false;d._stableTimer=0;
  }

  updateCamera(){
    if(this.sitting&&this.currentSeat){
      this.applySeatedPose();
      const eye=this.cameraTarget.copy(this.position).addScaledVector(this.sitUp,1.08);
      this.camera.position.copy(eye);
      this.camera.up.copy(this.sitUp);
      const seatedDirection=this.sitForward.clone().applyAxisAngle(this.sitUp,this.seatYawOffset);
      const seatedRight=new THREE.Vector3().crossVectors(seatedDirection,this.sitUp).normalize();
      seatedDirection.applyAxisAngle(seatedRight,this.seatPitch).normalize();
      this.camera.lookAt(eye.clone().addScaledVector(seatedDirection,12));
    }else{
      const eyeHeight=this.height<1.3?1.08:1.58;
      const eye=this.cameraTarget.set(this.position.x,this.position.y+eyeHeight,this.position.z);
      const dir=this.getViewDirection(this.cameraDirection);
      this.camera.position.copy(eye);
      this.camera.up.set(0,1,0);
      this.camera.lookAt(eye.clone().addScaledVector(dir,12));
    }
    this.camera.updateMatrixWorld();
  }

  applySeatedPose(){
    const frame=this.world.getSeatFrame?.(this.currentSeat);
    if(!frame)return false;
    this.sitUp.copy(frame.normal);
    this.sitForward.copy(frame.forward);
    // Player origin is below the pelvis; the pelvis itself rests directly on
    // the transformed seat plane. Re-evaluated every frame, so tipped/fallen
    // furniture carries the player instead of leaving them standing inside it.
    this.position.copy(frame.point).addScaledVector(frame.normal,-.34);
    this.velocityY=0;this.grounded=true;
    return true;
  }

  sitOn(seat){
    if(!seat?.userData?.seat)return false;
    this.currentSeat=seat;this.sitting=true;
    const frame=this.world.getSeatFrame?.(seat);
    if(!frame){this.sitting=false;this.currentSeat=null;return false;}
    this.sitUp.copy(frame.normal);this.sitForward.copy(frame.forward);
    this.position.copy(frame.point).addScaledVector(frame.normal,-.34);
    this.yaw=Math.atan2(-frame.forward.x,-frame.forward.z);this.seatBaseYaw=this.yaw;this.seatYawOffset=0;this.seatPitch=0;this.pitch=0;this.recoilKick=0;this.aiming=false;
    this.velocityY=0;this.grounded=true;this.updateCamera();return true;
  }
  stand(){
    if(!this.sitting)return;
    const seat=this.currentSeat;this.sitting=false;this.currentSeat=null;
    const forward=this.getForward(new THREE.Vector3());
    const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const offsets=[forward.clone().multiplyScalar(-.78),forward.clone().multiplyScalar(.78),right.clone().multiplyScalar(.78),right.clone().multiplyScalar(-.78)];
    let chosen=null;
    for(const offset of offsets){
      const candidate=this.position.clone().add(offset);
      candidate.y=this.world.getGroundHeightAt(candidate.x,candidate.z,this.radius,Infinity);
      if(!this.world.playerCollides(candidate,this.radius,this.height)){chosen=candidate;break;}
    }
    if(chosen)this.position.copy(chosen);
    else if(seat){this.position.x=seat.position.x;this.position.z=seat.position.z+.9;this.position.y=this.world.getGroundHeightAt(this.position.x,this.position.z,this.radius,Infinity);}
    this.velocityY=0;this.grounded=true;this.camera.up.set(0,1,0);this.updateCamera();
  }

  toggleSit(){
    if(this.sitting){this.stand();return true;}
    const seat=this.world.findNearbySeat(this.position,3.0);return seat?this.sitOn(seat):false;
  }
}
