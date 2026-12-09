const SAVES_KEY='zerobrick.saves.v1';
const SETTINGS_KEY='zerobrick.settings.v1';
const PROFILE_KEY='zerobrick.profile.v1';
const INVENTORY_KEY='zerobrick.inventory.v1';

export class SaveSystem {
  constructor(){this.memory=new Map();this.saves=this.read(SAVES_KEY,[]);}
  read(key,fallback){
    for(const storageName of ['localStorage','sessionStorage']){
      try{const raw=window[storageName].getItem(key);if(raw!==null)return JSON.parse(raw)??fallback;}catch{}
    }
    return this.memory.has(key)?this.memory.get(key):fallback;
  }
  write(key,value){
    this.memory.set(key,value);
    let raw;
    try{raw=JSON.stringify(value);}catch(error){console.warn('Could not serialize storage value:',error);return false;}
    try{window.localStorage.setItem(key,raw);return true;}catch{}
    try{
      window.sessionStorage.setItem(key,raw);
      // A stale local copy would otherwise win on the next read.
      try{window.localStorage.removeItem(key);}catch{}
      return true;
    }catch{}
    return false;
  }
  getSettings(defaults){return {...defaults,...this.read(SETTINGS_KEY,{})};}
  saveSettings(settings){return this.write(SETTINGS_KEY,settings);}
  getInventory(){return this.read(INVENTORY_KEY,{items:{},quickSlots:[null,null,null,null,null]});}
  saveInventory(inventory){return this.write(INVENTORY_KEY,inventory);}
  getProfile(){
    const local=this.readFrom('localStorage',PROFILE_KEY);
    const session=this.readFrom('sessionStorage',PROFILE_KEY);
    let stored=local??session;
    if(session&&typeof session==='object'&&typeof session.updatedAt==='number'&&session.updatedAt>(local?.updatedAt||0))stored=session;
    if(session?.avatar?.startsWith?.('data:image/')&&!local?.avatar?.startsWith?.('data:image/'))stored=session;
    const profile=stored&&typeof stored==='object'?stored:{};
    if(!/^\d{8}$/.test(String(profile.id||'')))profile.id=String(Math.floor(10000000+Math.random()*90000000));
    if(typeof profile.nickname!=='string'||!profile.nickname.trim())profile.nickname='Игрок';
    if(typeof profile.avatar!=='string'||(!profile.avatar.startsWith('data:image/')&&!profile.avatar.startsWith('./icons/')))profile.avatar='./icons/avatar.svg';
    this.saveProfile(profile);
    return profile;
  }
  readFrom(storageName,key){try{const raw=window[storageName].getItem(key);return raw===null?null:JSON.parse(raw);}catch{return null;}}
  saveProfile(profile){
    const next={...profile,updatedAt:Date.now()};
    this.memory.set(PROFILE_KEY,next);
    let raw;try{raw=JSON.stringify(next);}catch{return false;}
    let localSaved=false,sessionSaved=false;
    try{window.localStorage.setItem(PROFILE_KEY,raw);localSaved=true;}catch{}
    try{window.sessionStorage.setItem(PROFILE_KEY,raw);sessionSaved=true;}catch{}
    if(!localSaved&&sessionSaved){try{window.localStorage.removeItem(PROFILE_KEY);}catch{}}
    return localSaved||sessionSaved;
  }
  createSave({mapKey,name,objects,environment,player,spawnPoint,inventory=null,inventoryMode='without'}){
    const save={id:globalThis.crypto?.randomUUID?.()||`${Date.now()}_${Math.random()}`,mapKey,name:name?.trim()||`${mapKey} — ${new Date().toLocaleString('ru-RU')}`,createdAt:new Date().toISOString(),objects,environment,player,spawnPoint,inventory,inventoryMode};
    const list=this.read(SAVES_KEY,[]);list.unshift(save);this.write(SAVES_KEY,list);this.saves=list;return save;
  }
  list(){this.saves=this.read(SAVES_KEY,[]);return this.saves;}
  get(id){return this.list().find(s=>s.id===id)||null;}
  delete(id){const list=this.list().filter(s=>s.id!==id);this.write(SAVES_KEY,list);this.saves=list;}
}
