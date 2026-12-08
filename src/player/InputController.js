export const DEFAULT_BINDINGS = Object.freeze({
  moveForward:'KeyW', moveBackward:'KeyS', moveLeft:'KeyA', moveRight:'KeyD',
  jump:'Space', sprint:'ShiftLeft', crouch:'ControlLeft', interact:'KeyE',
  sit:'KeyF', spawn:'KeyI', pause:'Escape', blueprint:'Digit1', weapon:'Digit2', reload:'KeyR', hands:'Digit3', drop:'KeyQ'
});


export function shouldHandleWorldPointer(event){
  if(!event||(event.pointerType&&event.pointerType!=='mouse')||!Number.isInteger(event.button))return false;
  const blocked='button,input,select,textarea,a,.overlay-panel,.modal-backdrop,.tool-dock,.dup-controls,.weapon-inventory,.weapon-hud,.health-widget,.stamina-widget,.mobile-controls,.mobile-combat,#open-spawn-btn';
  return !event.target?.closest?.(blocked);
}

export class InputController {
  constructor(canvas, ui) {
    this.canvas=canvas; this.ui=ui; this.keys=new Set(); this.bindings={...DEFAULT_BINDINGS};
    this.moveX=0; this.moveZ=0; this.lookDX=0; this.lookDY=0;
    this.jumpQueued=false; this.crouch=false; this.sprint=false;
    this.enabled=false; this.pointerLocked=false;this.pointerLockSuppressed=false; this.joyPointer=null;this.crouchToggle=false;this.crouchToggled=false;
    this.lookPointer=null; this.lookLast=null; this.rebindAction=null;
    this.onMenu=null; this.onPause=null; this.onUse=null; this.onConfirm=null;
    this.onFireStart=null; this.onFireStop=null; this.onAim=null; this.onAimToggle=null; this.onReload=null; this.onEquipWeapon=null; this.onEquipHands=null; this.onBlueprint=null;
    this.onCancel=null; this.onAxis=null; this.onSit=null; this.onDrop=null; this.onBindingsChange=null;
    this.bind();
  }
  setBindings(bindings={}) { this.bindings={...DEFAULT_BINDINGS,...(bindings||{})};if(this.bindings.interact==='Mouse0')this.bindings.interact='KeyE'; }
  getBindings(){ return {...this.bindings}; }
  setCrouchToggle(value){this.crouchToggle=!!value;this.crouchToggled=false;this.byId('mobile-crouch')?.classList.toggle('active',false);}
  startRebind(action){ if(!(action in DEFAULT_BINDINGS))return;this.rebindAction=action;this.ui?.toast?.('Нажми клавишу или кнопку мыши'); }
  finishRebind(code){
    if(!this.rebindAction||!code)return false;
    const action=this.rebindAction;
    const conflict=Object.entries(this.bindings).find(([name,value])=>name!==action&&value===code);
    if(conflict){this.rebindAction=null;this.ui?.toast?.('Эта кнопка уже назначена');return false;}
    this.bindings[action]=code;this.rebindAction=null;
    this.keys.clear();this.onBindingsChange?.(action,code,this.getBindings());return true;
  }
  captureMouseBinding(button){
    if(!this.rebindAction)return false;
    const code=`Mouse${button}`;return this.finishRebind(code);
  }
  matchesMouseBinding(action,button){return this.bindings[action]===`Mouse${button}`;}
  bind(){
    document.addEventListener('keydown',e=>{
      const code=e.code||(e.key?.length===1?`Key${e.key.toUpperCase()}`:e.key===' '? 'Space':'');
      const typing=e.target?.closest?.('input,textarea,select,[contenteditable="true"]');
      if(typing)return;
      if(this.rebindAction){if(code==='Escape'){this.rebindAction=null;this.ui?.toast?.('Изменение отменено');}else{e.preventDefault();this.finishRebind(code);}return;}
      if(!this.enabled)return;
      if(this.ui?.isSpawnOpen?.()&&!['spawn','pause','interact'].some(action=>this.bindings[action]===code))return;
      const actions=['jump','sprint','crouch','moveForward','moveBackward','moveLeft','moveRight','sit','spawn','pause','interact','reload','weapon','blueprint','hands','drop'];
      if(actions.some(a=>this.bindings[a]===code)||['KeyX','KeyY','KeyZ','Enter','Backspace'].includes(code))e.preventDefault();
      if(code===this.bindings.crouch&&this.crouchToggle){if(!e.repeat){this.crouchToggled=!this.crouchToggled;this.byId('mobile-crouch')?.classList.toggle('active',this.crouchToggled);}}
      else this.keys.add(code);
      if(code===this.bindings.jump&&!e.repeat)this.jumpQueued=true;
      if(code===this.bindings.spawn&&!e.repeat)this.onMenu?.();
      if(code===this.bindings.pause&&!e.repeat)this.onPause?.();
      if(code===this.bindings.interact&&!e.repeat)this.onUse?.();
      if(code===this.bindings.sit&&!e.repeat)this.onSit?.();
      if(code===this.bindings.reload&&!e.repeat)this.onReload?.();
      if(code===this.bindings.weapon&&!e.repeat)this.onEquipWeapon?.();
      if(code===this.bindings.hands&&!e.repeat)this.onEquipHands?.();
      if(code===this.bindings.drop&&!e.repeat)this.onDrop?.();
      if(code===this.bindings.blueprint&&!e.repeat)this.onBlueprint?.();
      if(code==='Enter'&&!e.repeat)this.onConfirm?.();
      if(code==='Backspace'&&!e.repeat)this.onCancel?.();
      if(['KeyX','KeyY','KeyZ'].includes(code)&&!e.repeat)this.onAxis?.(code.slice(-1).toLowerCase());
    });
    window.addEventListener('pointerdown',e=>{
      if(!this.rebindAction)return;
      if(e.target?.closest?.('[data-binding],#reset-bindings-btn'))return;
      e.preventDefault();e.stopImmediatePropagation();this.captureMouseBinding(e.button);
    },true);
    document.addEventListener('keyup',e=>{const code=e.code||(e.key?.length===1?`Key${e.key.toUpperCase()}`:e.key===' '? 'Space':'');this.keys.delete(code);});
    window.addEventListener('blur',()=>{this.keys.clear();this.pointerLocked=false;this.crouch=false;this.sprint=false;this.moveX=this.moveZ=0;this.onFireStop?.();this.onAim?.(false);});
    document.addEventListener('pointerlockchange',()=>{this.pointerLocked=document.pointerLockElement===this.canvas;});
    const surface=document.getElementById('game-screen')||this.canvas;
    surface.addEventListener('click',e=>{
      if(!this.enabled||this.isTouchDevice()||this.pointerLocked||this.pointerLockSuppressed||!this.ui?.isGameActive()||this.ui?.isSpawnOpen?.())return;
      if(e.target.closest('button,input,select,.overlay-panel,.modal-backdrop,.tool-dock,.dup-controls'))return;
      this.canvas.requestPointerLock?.();
    });
    window.addEventListener('mousemove',e=>{if(!this.enabled||!this.ui?.isGameActive())return;if(this.pointerLocked){this.lookDX+=e.movementX;this.lookDY+=e.movementY;}});
    this.bindJoystick(); this.bindTouchLook();
    this.bindCrouchButton();
    this.bindHoldButton('mobile-run',v=>{this.sprint=v;});
    this.byId('mobile-jump')?.addEventListener('pointerdown',e=>{e.preventDefault();this.jumpQueued=true;});
    const fire=this.byId('mobile-fire');
    if(fire){fire.addEventListener('pointerdown',e=>{e.preventDefault();fire.setPointerCapture?.(e.pointerId);this.onFireStart?.();fire.classList.add('active');});['pointerup','pointercancel','lostpointercapture'].forEach(t=>fire.addEventListener(t,()=>{this.onFireStop?.();fire.classList.remove('active');}));}
    const aim=this.byId('mobile-aim');
    if(aim){aim.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();aim.setPointerCapture?.(e.pointerId);this.onAimToggle?.();aim.classList.toggle('active',!!this.ui?.isAimActive?.());});['pointerup','pointercancel','lostpointercapture'].forEach(t=>aim.addEventListener(t,()=>aim.classList.remove('pressed')));}
    this.byId('mobile-reload')?.addEventListener('pointerdown',e=>{e.preventDefault();this.onReload?.();});
    this.byId('mobile-interact')?.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();this.onUse?.();});
  }
  byId(id){return document.getElementById(id);}
  bindCrouchButton(){
    const button=this.byId('mobile-crouch');if(!button)return;
    button.addEventListener('pointerdown',e=>{
      e.preventDefault();if(!this.enabled)return;
      if(this.crouchToggle){this.crouchToggled=!this.crouchToggled;button.classList.toggle('active',this.crouchToggled);return;}
      button.setPointerCapture?.(e.pointerId);this.crouch=true;button.classList.add('active');
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(type=>button.addEventListener(type,()=>{
      if(this.crouchToggle)return;this.crouch=false;button.classList.remove('active');
    }));
  }
  bindHoldButton(id,callback){
    const button=this.byId(id);if(!button)return;
    button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture?.(e.pointerId);callback(true);button.classList.add('active');});
    ['pointerup','pointercancel','lostpointercapture'].forEach(type=>button.addEventListener(type,()=>{callback(false);button.classList.remove('active');}));
  }
  bindJoystick(){
    const stick=this.byId('joystick'),knob=this.byId('joy-knob');if(!stick||!knob)return;
    const update=e=>{const r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const max=Math.max(1,r.width*.34),len=Math.hypot(dx,dy);if(len>max){dx=dx/len*max;dy=dy/len*max;}knob.style.transform=`translate(${dx}px,${dy}px)`;this.moveX=Math.max(-1,Math.min(1,dx/max));this.moveZ=Math.max(-1,Math.min(1,dy/max));};
    stick.addEventListener('pointerdown',e=>{e.preventDefault();this.joyPointer=e.pointerId;stick.setPointerCapture(e.pointerId);update(e);});
    stick.addEventListener('pointermove',e=>{if(e.pointerId===this.joyPointer)update(e);});
    const reset=e=>{if(e.pointerId!==this.joyPointer)return;this.joyPointer=null;this.moveX=this.moveZ=0;knob.style.transform='translate(0,0)';};
    stick.addEventListener('pointerup',reset);stick.addEventListener('pointercancel',reset);stick.addEventListener('lostpointercapture',reset);
  }
  bindTouchLook(){
    const zone=this.byId('touch-look');if(!zone)return;
    zone.addEventListener('pointerdown',e=>{if(!this.enabled||!this.ui?.isGameActive()||this.ui?.isSpawnOpen?.()||e.pointerType==='mouse')return;e.preventDefault();this.lookPointer=e.pointerId;this.lookLast={x:e.clientX,y:e.clientY};zone.setPointerCapture(e.pointerId);});
    zone.addEventListener('pointermove',e=>{if(e.pointerId!==this.lookPointer||!this.lookLast)return;e.preventDefault();this.lookDX+=e.clientX-this.lookLast.x;this.lookDY+=e.clientY-this.lookLast.y;this.lookLast={x:e.clientX,y:e.clientY};});
    const end=e=>{if(e.pointerId===this.lookPointer){this.lookPointer=null;this.lookLast=null;}};zone.addEventListener('pointerup',end);zone.addEventListener('pointercancel',end);
  }
  consumeLook(){const out={x:this.lookDX,y:this.lookDY};this.lookDX=this.lookDY=0;return out;}
  consumeJump(){const value=this.jumpQueued&&!this.ui?.isSpawnOpen?.();this.jumpQueued=false;return value;}
  getMovement(){
    if(this.ui?.isSpawnOpen?.())return {x:0,z:0};
    const x=(this.keys.has(this.bindings.moveRight)?1:0)-(this.keys.has(this.bindings.moveLeft)?1:0)+this.moveX;
    const z=(this.keys.has(this.bindings.moveBackward)?1:0)-(this.keys.has(this.bindings.moveForward)?1:0)+this.moveZ;
    const len=Math.hypot(x,z);
    return {x:len>1?x/len:x,z:len>1?z/len:z,sprint:this.sprint||this.keys.has(this.bindings.sprint),crouch:this.crouch||this.crouchToggled||(!this.crouchToggle&&this.keys.has(this.bindings.crouch))};
  }
  setPointerLockSuppressed(value){this.pointerLockSuppressed=!!value;if(value&&document.pointerLockElement)document.exitPointerLock?.();}
  setEnabled(value){this.enabled=!!value;if(!this.enabled){if(document.pointerLockElement)document.exitPointerLock?.();this.clear();return;}try{this.canvas?.focus({preventScroll:true});}catch{try{this.canvas?.focus();}catch{}}}
  isTouchDevice(){return matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0;}
  clear(){this.keys.clear();this.moveX=this.moveZ=0;this.crouch=this.sprint=false;this.crouchToggled=false;this.byId('mobile-crouch')?.classList.toggle('active',false);this.jumpQueued=false;this.onFireStop?.();this.onAim?.(false);}
}
