import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { APP, PROP_LIBRARY, WEAPON_LIBRARY } from '../config.js';

export class WorldManager {
  constructor(renderer, camera, sceneRoot) {
    this.renderer=renderer; this.camera=camera; this.sceneRoot=sceneRoot;
    this.scene=new THREE.Scene(); this.worldHalf=APP.worldSize/2;
    this.loader=new GLTFLoader(); this.fbxLoader=new FBXLoader();
    this.modelCache=new Map(); this.modelPromises=new Map(); this.sourceModelCache=new Map(); this.sourceModelPromises=new Map(); this.textureCache=new Map();
    this.props=[]; this.nexbots=[]; this.mapKey='FlatGrass'; this.startRequest=0;this._queryBox=new THREE.Box3();
    this.spawnPosition=new THREE.Vector3(0,0,12); this.spawnMarker=null;
    this.environment={dayCycle:true,time:.35,dayLengthMinutes:25,sunIntensity:1,sunVisible:true,fog:true,fogDensity:.55,gravity:9.81,pointLights:0,clouds:true,weatherMode:'auto'};
    this.cloudGroup=null;this.weatherGroup=null;this.weatherGeometry=null;this.weatherPositions=null;this.weatherModeApplied='clear';this.weatherCount=260;this.qualityHideClouds=false;
    this.textureLoader=new THREE.TextureLoader(); this.skyMaterial=null; this.sunLight=null; this.sunDisc=null; this.hemiLight=null; this.ground=null; this.pointLightNodes=[];
    this.scene.fog=new THREE.Fog(0x9ab19a,95,235);
    this.buildSky(); this.buildLights(); this.buildClouds();
  }

  buildSky() {
    const coarse=matchMedia('(pointer: coarse)').matches;const geo=new THREE.SphereGeometry(650,coarse?16:28,coarse?10:18);
    this.skyMaterial=new THREE.ShaderMaterial({
      side:THREE.BackSide,depthWrite:false,
      uniforms:{topColor:{value:new THREE.Color(0x5f8fc5)},horizonColor:{value:new THREE.Color(0xd8c1a5)},bottomColor:{value:new THREE.Color(0x65717d)},dayMix:{value:1}},
      vertexShader:`varying vec3 vWorld; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWorld=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader:`uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor; uniform float dayMix; varying vec3 vWorld; void main(){ float h=normalize(vWorld).y; float upper=smoothstep(-0.08,0.72,h); float lower=smoothstep(-0.55,0.02,h); vec3 base=mix(bottomColor,horizonColor,lower); base=mix(base,topColor,upper); vec3 night=mix(vec3(0.008,0.014,0.035),vec3(0.025,0.045,0.085),smoothstep(-0.2,0.8,h)); gl_FragColor=vec4(mix(night,base,dayMix),1.0); }`
    });
    const sky=new THREE.Mesh(geo,this.skyMaterial); sky.name='SmoothGradientSky'; this.scene.add(sky); this.sky=sky;
  }

  buildClouds(){
    // One InstancedMesh replaces ~50 individual cloud meshes/draw calls.
    const coarse=matchMedia('(pointer: coarse)').matches;const count=coarse?14:36;
    const geometry=new THREE.SphereGeometry(1,coarse?5:7,coarse?4:5);
    const material=new THREE.MeshLambertMaterial({color:0xf0f4ee,transparent:true,opacity:.42,depthWrite:false});
    const clouds=new THREE.InstancedMesh(geometry,material,count);
    clouds.name='InstancedSoftClouds';clouds.frustumCulled=false;
    const dummy=new THREE.Object3D();
    for(let i=0;i<count;i++){
      const cluster=i%4;const radius=2.0+Math.random()*2.4;
      dummy.position.set((Math.random()-.5)*130,(Math.random()-.5)*1.2,(Math.random()-.5)*130);
      dummy.rotation.set((Math.random()-.5)*.12,Math.random()*Math.PI,(Math.random()-.5)*.12);
      dummy.scale.set(radius,.45+Math.random()*.45,.85+Math.random()*1.25);
      dummy.updateMatrix();clouds.setMatrixAt(i,dummy.matrix);
    }
    clouds.instanceMatrix.needsUpdate=true;
    const group=new THREE.Group();group.name='SoftProceduralClouds';group.add(clouds);
    group.position.y=38;this.scene.add(group);this.cloudGroup=group;
  }

  setWeather(mode='auto'){
    const resolved=mode==='auto'?(this.mapKey==='FlatSnow'?'snow':'clear'):mode;
    const allowed=['clear','rain','snow'];const next=allowed.includes(resolved)?resolved:'clear';
    if(next===this.weatherModeApplied&&(this.weatherGroup||next==='clear'))return;
    if(this.weatherGroup){this.scene.remove(this.weatherGroup);this.weatherGeometry?.dispose();this.weatherGroup.traverse(o=>o.material?.dispose?.());this.weatherGroup=null;this.weatherGeometry=null;}
    this.weatherModeApplied=next;
    if(next==='clear')return;
    const coarse=matchMedia('(pointer: coarse)').matches;const count=coarse?(next==='rain'?30:22):(next==='rain'?180:140);this.weatherCount=count;
    const positions=new Float32Array(count*(next==='rain'?6:3));
    for(let i=0;i<count;i++){
      const x=(Math.random()-.5)*42,y=Math.random()*30-5,z=(Math.random()-.5)*42;
      if(next==='rain'){
        positions[i*6]=x;positions[i*6+1]=y;positions[i*6+2]=z;
        positions[i*6+3]=x-.10;positions[i*6+4]=y-.48;positions[i*6+5]=z;
      }else{positions[i*3]=x;positions[i*3+1]=y;positions[i*3+2]=z;}
    }
    this.weatherPositions=positions;this.weatherTick=0;this.weatherGeometry=new THREE.BufferGeometry();this.weatherGeometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    const material=next==='rain'
      ?new THREE.LineBasicMaterial({color:0xb6c8c8,transparent:true,opacity:.38,depthWrite:false})
      :new THREE.PointsMaterial({color:0xf2f5ef,size:.075,transparent:true,opacity:.76,depthWrite:false,sizeAttenuation:true});
    this.weatherGroup=next==='rain'?new THREE.LineSegments(this.weatherGeometry,material):new THREE.Points(this.weatherGeometry,material);
    this.weatherGroup.frustumCulled=false;this.scene.add(this.weatherGroup);
  }

  buildLights() {
    this.hemiLight=new THREE.HemisphereLight(0xddebd4,0x53644a,1.05); this.scene.add(this.hemiLight);
    this.sunLight=new THREE.DirectionalLight(0xfff0d6,1.35); this.sunLight.position.set(-55,90,35); this.sunLight.castShadow=false;
    this.sunLight.shadow.mapSize.set(768,768); this.sunLight.shadow.camera.left=-80; this.sunLight.shadow.camera.right=80;
    this.sunLight.shadow.camera.top=80; this.sunLight.shadow.camera.bottom=-80; this.sunLight.shadow.camera.near=1; this.sunLight.shadow.camera.far=220;
    this.sunLight.shadow.bias=-0.00012; this.sunLight.shadow.normalBias=.035; this.sunLight.shadow.radius=2; this.sunLight.shadow.autoUpdate=true; this.sunLight.shadow.camera.updateProjectionMatrix(); this.scene.add(this.sunLight); this.scene.add(this.sunLight.target);
    const sunMaterial=new THREE.MeshBasicMaterial({color:0xffe4b0,toneMapped:false});
    this.sunDisc=new THREE.Mesh(new THREE.SphereGeometry(8,16,12),sunMaterial);this.sunDisc.name='VisibleSunDisc';this.sunDisc.visible=false;this.scene.add(this.sunDisc);
    this.scene.add(new THREE.AmbientLight(0xffffff,.22));
  }

  async start(mapKey='FlatGrass') {
    const requestId=++this.startRequest;
    this.mapKey=APP.maps[mapKey]?mapKey:'FlatGrass'; this.clearWorldObjects();
    if(this.ground){this.scene.remove(this.ground);this.ground.geometry.dispose();this.ground.material.dispose();this.ground=null;}
    const config=APP.maps[this.mapKey]; let mapTexture=null;
    try {
      if(config.texture){
        mapTexture=await new Promise((resolve,reject)=>this.textureLoader.load(`${APP.assetRoot}textures/${config.texture}`,resolve,undefined,reject));
        mapTexture.wrapS=mapTexture.wrapT=THREE.RepeatWrapping; mapTexture.repeat.set(config.textureRepeat||32,config.textureRepeat||32);
        mapTexture.colorSpace=THREE.SRGBColorSpace; mapTexture.generateMipmaps=true; mapTexture.minFilter=THREE.LinearMipmapLinearFilter; mapTexture.magFilter=THREE.LinearFilter; mapTexture.anisotropy=Math.min(matchMedia('(pointer: coarse)').matches?4:8,this.renderer.capabilities.getMaxAnisotropy()); mapTexture.needsUpdate=true;
      }
    } catch(e){console.warn('Ground texture fallback:',config.texture,e);}
    if(requestId!==this.startRequest){mapTexture?.dispose?.();return false;}
    const groundMat=mapTexture?new THREE.MeshLambertMaterial({map:mapTexture}):new THREE.MeshLambertMaterial({color:config.fallback});
    const floorGeometry=new THREE.PlaneGeometry(APP.worldSize,APP.worldSize,1,1); floorGeometry.rotateX(-Math.PI/2); floorGeometry.setAttribute('uv',new THREE.BufferAttribute(new Float32Array([0,0,1,0,0,1,1,1]),2));
    this.ground=new THREE.Mesh(floorGeometry,groundMat); this.ground.receiveShadow=true; this.ground.name='TiledGround'; this.scene.add(this.ground);
    this.fogColor=config.sky;
    this.scene.fog.color.setHex(config.sky); this.skyMaterial.uniforms.topColor.value.setHex(config.sky);
    const skyPalette={FlatGrass:{top:0x628bb8,horizon:0xe2b794,bottom:0x65717d},FlatSand:{top:0x8299b4,horizon:0xe6c49c,bottom:0x777d83},FlatSnow:{top:0x7294ae,horizon:0xd4d9d4,bottom:0x75838d},Moon:{top:0x3c4654,horizon:0x626b73,bottom:0x343b43}}[this.mapKey]||{top:config.sky,horizon:0xd9d0bd,bottom:0x65717d};
    this.skyMaterial.uniforms.topColor.value.setHex(skyPalette.top);
    this.skyMaterial.uniforms.horizonColor.value.setHex(skyPalette.horizon);
    this.skyMaterial.uniforms.bottomColor.value.setHex(skyPalette.bottom);
    this.setEnvironment(this.environment); this.setWeather(this.environment.weatherMode||'auto'); return true;
  }

  buildBoundaries() {
    const wallMat=new THREE.MeshBasicMaterial({color:0x00ff00,transparent:true,opacity:0,depthWrite:false});
    const thick=3,height=18,size=APP.worldSize+thick*2;
    const walls=[[size,height,thick,0,height/2,-this.worldHalf-thick/2],[size,height,thick,0,height/2,this.worldHalf+thick/2],[thick,height,size,-this.worldHalf-thick/2,height/2,0],[thick,height,size,this.worldHalf+thick/2,height/2,0]];
    for(const [w,h,d,x,y,z] of walls){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wallMat);m.position.set(x,y,z);m.userData.boundary=true;this.scene.add(m);}
  }

  clearWorldObjects() {
    for(const item of [...this.props,...this.nexbots]) this.scene.remove(item);
    this.props=[]; this.nexbots=[];
    if(this.spawnMarker){this.scene.remove(this.spawnMarker);this.spawnMarker.traverse(o=>{o.geometry?.dispose?.();if(o.material&&!Array.isArray(o.material))o.material.dispose?.();});this.spawnMarker=null;}
    // Invisible boundary meshes are unnecessary: the player and prop physics clamp world bounds.
  }

  setSpawnPoint(position={x:0,y:0,z:12}) {
    this.spawnPosition.set(Number(position.x)||0,Math.max(0,Number(position.y)||0),Number(position.z)||0);
    if(this.spawnMarker){this.scene.remove(this.spawnMarker);this.spawnMarker.traverse(o=>{o.geometry?.dispose?.();if(o.material&&!Array.isArray(o.material))o.material.dispose?.();});}
    const marker=new THREE.Group();marker.name='PlayerSpawnMarker';marker.userData={kind:'spawnpoint',label:'Место появления'};
    const disc=new THREE.Mesh(new THREE.CircleGeometry(.48,40),new THREE.MeshBasicMaterial({color:0x9bc85a,transparent:true,opacity:.12,depthWrite:false,side:THREE.DoubleSide}));
    const ring=new THREE.Mesh(new THREE.RingGeometry(.49,.64,48),new THREE.MeshBasicMaterial({color:0xb7df77,transparent:true,opacity:.9,depthWrite:false,side:THREE.DoubleSide}));
    const inner=new THREE.Mesh(new THREE.RingGeometry(.12,.16,32),new THREE.MeshBasicMaterial({color:0xe1f4bf,transparent:true,opacity:.9,depthWrite:false,side:THREE.DoubleSide}));
    for(const mesh of [disc,ring,inner]){mesh.rotation.x=-Math.PI/2;mesh.position.y=.018;marker.add(mesh);}
    marker.position.set(this.spawnPosition.x,this.spawnPosition.y+.018,this.spawnPosition.z);this.scene.add(marker);this.spawnMarker=marker;
    return this.spawnPosition.clone();
  }

  getSpawnPoint(){return this.spawnPosition.clone();}

  async getTexture(file,repeat=2) {
    if(!file)return null;
    const cacheKey=`${file}:${repeat}`;
    if(this.textureCache.has(cacheKey))return this.textureCache.get(cacheKey);
    const texture=await new Promise((resolve,reject)=>this.textureLoader.load(`${APP.assetRoot}textures/${file}`,resolve,undefined,reject));
    texture.wrapS=texture.wrapT=THREE.ClampToEdgeWrapping; texture.repeat.set(1,1);
    texture.colorSpace=THREE.SRGBColorSpace; texture.generateMipmaps=true; texture.minFilter=THREE.LinearMipmapLinearFilter; texture.magFilter=THREE.LinearFilter; texture.anisotropy=Math.min(matchMedia('(pointer: coarse)').matches?4:8,this.renderer.capabilities.getMaxAnisotropy()); texture.needsUpdate=true;
    this.textureCache.set(cacheKey,texture); return texture;
  }

  createBoxProjectedUV(geometry,tileDensity=1) {
    const pos=geometry.attributes.position;if(!pos)return;
    if(!geometry.attributes.normal)geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const box=geometry.boundingBox,size=box.getSize(new THREE.Vector3());
    const normals=geometry.attributes.normal,uv=new Float32Array(pos.count*2);
    // Project every face into one normalized 0..1 atlas per model. This avoids
    // repeated texture tiles on walls, boards, slabs, sacks, bricks and furniture.
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const nx=Math.abs(normals.getX(i)),ny=Math.abs(normals.getY(i)),nz=Math.abs(normals.getZ(i));
      let u,v,du,dv;
      if(ny>=nx&&ny>=nz){u=x;v=z;du=size.x;dv=size.z;u-=box.min.x;v-=box.min.z;}
      else if(nx>=ny&&nx>=nz){u=z;v=y;du=size.z;dv=size.y;u-=box.min.z;v-=box.min.y;}
      else{u=x;v=y;du=size.x;dv=size.y;u-=box.min.x;v-=box.min.y;}
      uv[i*2]=(u/Math.max(du,1e-5))*Math.max(.35,Number(tileDensity)||1);
      uv[i*2+1]=(v/Math.max(dv,1e-5))*Math.max(.35,Number(tileDensity)||1);
    }
    geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  }

  async applyUserTexture(object,key,meta) {
    if(!meta.texture)return;
    const density=THREE.MathUtils.clamp(Number(meta.textureRepeat)||1.35,.35,4);
    let texture;
    try{texture=await this.getTexture(meta.texture,1);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(1,1);}catch(e){console.warn('Prop texture fallback',key,e);return;}
    object.traverse(node=>{
      if(!node.isMesh)return;
      const source=Array.isArray(node.material)?node.material:[node.material];
      const mapFlags=m=>!!(m?.map||m?.normalMap||m?.roughnessMap||m?.metalnessMap||m?.bumpMap||m?.aoMap||m?.envMap);
      const meshHasOwnTexture=source.some(mapFlags);
      const shouldProject=meta.boxProjectUV!==false&&(!!meta.texture||meta.forceTexture||meta.forcePlanarUV);
      if(shouldProject&&node.geometry){
        if(!node.geometry.userData?.zbProjectedUV){
          node.geometry=node.geometry.clone();
          node.geometry.userData={...(node.geometry.userData||{}),zbProjectedUV:true};
        }
        this.createBoxProjectedUV(node.geometry,density);
      }
      const next=source.map(old=>{
        const material=(old?.clone?.()||new THREE.MeshStandardMaterial());
        if(key.startsWith('Kamen')||key==='Doska')material.side=THREE.DoubleSide;
        const materialHasTexture=mapFlags(old);
        if(!materialHasTexture||meta.forceTexture){
          material.map=texture;material.color?.set(0xffffff);
          material.roughness=Math.max(material.roughness??.7,.82);
          material.metalness=Math.min(material.metalness??0,.18);
          material.needsUpdate=true;
        }
        return material;
      });
      node.material=Array.isArray(node.material)?next:next[0];
    });
  }

  async loadSourceModel(meta,key){
    const sourcePath=meta.format==='fbx'?`fbx:${meta.path}`:`gltf:${meta.modelFile||`${key}.glb`}`;
    if(this.sourceModelCache.has(sourcePath))return this.sourceModelCache.get(sourcePath);
    if(this.sourceModelPromises.has(sourcePath))return this.sourceModelPromises.get(sourcePath);
    const promise=(async()=>{
      let model;
      if(meta.format==='fbx')model=await this.fbxLoader.loadAsync(`${APP.assetRoot}${meta.path}`);
      else {const gltf=await this.loader.loadAsync(`${APP.assetRoot}models/${meta.modelFile||`${key}.glb`}`);model=gltf.scene;}
      this.sourceModelCache.set(sourcePath,model);
      return model;
    })();
    this.sourceModelPromises.set(sourcePath,promise);
    try{return await promise;}finally{this.sourceModelPromises.delete(sourcePath);}
  }

  async getModel(key) {
    const meta=PROP_LIBRARY.find(p=>p.key===key)||WEAPON_LIBRARY.find(p=>p.key===key);
    if(meta?.special==='spawnpoint'){
      const group=new THREE.Group();group.name='SpawnPointPreview';
      const disc=new THREE.Mesh(new THREE.CircleGeometry(.58,48),new THREE.MeshStandardMaterial({color:0x8dbb4f,transparent:true,opacity:.22,side:THREE.DoubleSide,roughness:.8}));
      const ring=new THREE.Mesh(new THREE.RingGeometry(.62,.78,48),new THREE.MeshStandardMaterial({color:0xc6ed8c,emissive:0x314e1d,emissiveIntensity:.3,side:THREE.DoubleSide,roughness:.55}));
      disc.rotation.x=-Math.PI/2;ring.rotation.x=-Math.PI/2;ring.position.y=.025;group.add(disc,ring);return group;
    }
    if(meta?.special==='stool'){
      const group=new THREE.Group();group.name='WoodStool';
      const wood=new THREE.MeshStandardMaterial({color:0x765033,roughness:.9});
      const top=new THREE.Mesh(new THREE.BoxGeometry(.72,.09,.72),wood);top.position.y=.745;top.castShadow=true;top.receiveShadow=true;group.add(top);
      const legGeo=new THREE.BoxGeometry(.085,.70,.085);
      for(const x of [-.285,.285])for(const z of [-.285,.285]){const leg=new THREE.Mesh(legGeo,wood);leg.position.set(x,.35,z);leg.castShadow=true;leg.receiveShadow=true;group.add(leg);}
      const braceGeo=new THREE.BoxGeometry(.56,.055,.055);
      for(const y of [.29,.42]){
        for(const z of [-.255,.255]){const brace=new THREE.Mesh(braceGeo,wood);brace.position.set(0,y,z);group.add(brace);}
        for(const x of [-.255,.255]){const brace=new THREE.Mesh(braceGeo,wood);brace.rotation.y=Math.PI/2;brace.position.set(x,y,0);group.add(brace);}
      }
      return group;
    }
    if(meta?.special==='logicButton'){
      const group=new THREE.Group();group.name='LogicButtonAssembly';
      const panelSource=await this.loadSourceModel({format:'gltf',modelFile:'panelka.glb'},'LogicButtonPanel');
      const capSource=await this.loadSourceModel({format:'gltf',modelFile:'nazalka.glb'},'LogicButtonCap');
      const panel=panelSource.clone(true),cap=capSource.clone(true);
      panel.name='LogicButtonPanel';panel.scale.set(.58,.105,.42);panel.position.set(0,0,0);
      panel.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.material=Array.isArray(o.material)?o.material.map(m=>m.clone()):o.material.clone();for(const m of (Array.isArray(o.material)?o.material:[o.material])){m.color?.setHex(0x4b5962);m.metalness=.68;m.roughness=.58;}}});
      cap.name='LogicButtonCap';cap.scale.set(.55,.45,.55);cap.position.set(0,.002,0);
      cap.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.material=Array.isArray(o.material)?o.material.map(m=>m.clone()):o.material.clone();for(const m of (Array.isArray(o.material)?o.material:[o.material])){m.color?.setHex(0xc84f42);m.metalness=.22;m.roughness=.5;}}});
      group.add(panel,cap);group.userData.buttonCapName='LogicButtonCap';return group;
    }
    if(!meta)throw new Error(`Unknown model: ${key}`);
    if(this.modelCache.has(key))return this.modelCache.get(key).clone(true);
    if(this.modelPromises.has(key)){const base=await this.modelPromises.get(key);return base.clone(true);}
    const promise=(async()=>{
      const source=await this.loadSourceModel(meta,key);
      const model=source.clone(true);
      // Geometry is shared by visual variants unless UV generation must mutate it.
      // Clone only those geometries before writing planar UVs; this keeps the base GLB
      // cached once while preventing one variant from changing another variant's UVs.
      if(meta.forcePlanarUV||meta.forceTexture){model.traverse(node=>{if(node.isMesh&&node.geometry)node.geometry=node.geometry.clone();});}
      else if(meta.texture){model.traverse(node=>{if(node.isMesh&&node.geometry&&!node.geometry.attributes.uv)node.geometry=node.geometry.clone();});}
      if(key==='Tabletki'){
        const cap=model.getObjectByName('Cylinder.001')||model.getObjectByName('Cylinder_001')||model.getObjectByName('Lid');
        if(cap?.parent&&!cap.parent.userData?.medicineCapPivot){
          const parent=cap.parent;const hinge= new THREE.Group();hinge.name='PillCapPivot';
          const offsetX=Math.max(.015,Math.abs(cap.scale.x)*.78),offsetY=Math.max(.004,Math.abs(cap.scale.y)*.34);
          hinge.position.copy(cap.position).add(new THREE.Vector3(offsetX,-offsetY,0));
          parent.add(hinge);hinge.add(cap);cap.position.set(-offsetX,offsetY,0);
          parent.userData.medicineCapPivot=true;model.userData.medicineCapPivotName='PillCapPivot';
        }
      }
      await this.applyUserTexture(model,key,meta);
      const coarse=matchMedia('(pointer: coarse)').matches;
      const maxAnisotropy=Math.min(coarse?8:12,this.renderer.capabilities.getMaxAnisotropy());
      model.traverse(node=>{
        if(!node.isMesh)return;
        node.castShadow=true;node.receiveShadow=true;node.frustumCulled=true;
        const materials=Array.isArray(node.material)?node.material:[node.material];
        for(const material of materials){
          if(!material)continue;
          for(const slot of ['map','normalMap','roughnessMap','metalnessMap','aoMap','bumpMap','emissiveMap']){
            const texture=material[slot];if(!texture)continue;
            texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;
            texture.magFilter=THREE.LinearFilter;texture.anisotropy=Math.max(texture.anisotropy||1,maxAnisotropy);
            texture.needsUpdate=true;
          }
        }
      });
      this.modelCache.set(key,model);return model;
    })();
    this.modelPromises.set(key,promise);
    try{return (await promise).clone(true);}finally{this.modelPromises.delete(key);}
  }

  computeMassProperties(root,fallbackBox=null) {
    root.updateMatrixWorld(true);
    const inverseRoot=root.matrixWorld.clone().invert();
    const localMatrix=new THREE.Matrix4();
    const localBox=new THREE.Box3();
    const center=new THREE.Vector3();
    const size=new THREE.Vector3();
    const weightedCenter=new THREE.Vector3();
    let totalVolume=0,massParts=0;
    const parts=[];
    const compoundLocalBox=new THREE.Box3().makeEmpty();
    root.traverse(node=>{
      if(!node.isMesh||!node.geometry||node.visible===false)return;
      const geometry=node.geometry;
      if(!geometry.boundingBox)geometry.computeBoundingBox();
      if(!geometry.boundingBox||geometry.boundingBox.isEmpty())return;
      localMatrix.copy(inverseRoot).multiply(node.matrixWorld);
      localBox.copy(geometry.boundingBox).applyMatrix4(localMatrix);
      compoundLocalBox.union(localBox);
      localBox.getSize(size);localBox.getCenter(center);
      const volume=Math.max(1e-5,size.x*size.y*size.z);
      parts.push({center:center.clone(),size:size.clone(),volume});
      weightedCenter.addScaledVector(center,volume);
      totalVolume+=volume;massParts++;
    });
    if(totalVolume>0)weightedCenter.multiplyScalar(1/totalVolume);
    else if(fallbackBox&&!fallbackBox.isEmpty())weightedCenter.copy(root.worldToLocal(fallbackBox.getCenter(new THREE.Vector3())));
    let ix=0,iy=0,iz=0;
    for(const part of parts){
      const w=part.volume/Math.max(totalVolume,1e-6),dx=part.center.x-weightedCenter.x,dy=part.center.y-weightedCenter.y,dz=part.center.z-weightedCenter.z;
      ix+=w*((part.size.y**2+part.size.z**2)/12+dy*dy+dz*dz);
      iy+=w*((part.size.x**2+part.size.z**2)/12+dx*dx+dz*dz);
      iz+=w*((part.size.x**2+part.size.y**2)/12+dx*dx+dy*dy);
    }
    const colliderCenterLocal=compoundLocalBox.isEmpty()?weightedCenter.clone():compoundLocalBox.getCenter(new THREE.Vector3());
    const colliderHalfExtents=compoundLocalBox.isEmpty()?new THREE.Vector3(.25,.25,.25):compoundLocalBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
    colliderHalfExtents.set(Math.max(.035,colliderHalfExtents.x),Math.max(.035,colliderHalfExtents.y),Math.max(.035,colliderHalfExtents.z));
    return {centerOfMassLocal:weightedCenter,inertiaLocal:new THREE.Vector3(Math.max(.12,ix),Math.max(.12,iy),Math.max(.12,iz)),colliderCenterLocal,colliderHalfExtents,massParts,massDistribution:parts.map(part=>({center:part.center.clone(),massShare:part.volume/Math.max(totalVolume,1e-6)})),supportHalfX:parts.reduce((v,a)=>Math.max(v,Math.abs(a.center.x)+a.size.x*.5),.08),supportHalfZ:parts.reduce((v,a)=>Math.max(v,Math.abs(a.center.z)+a.size.z*.5),.08)};
  }

  async addProp(key,position,options={}) {
    const meta=PROP_LIBRARY.find(p=>p.key===key);
    if(!meta)throw new Error(`Unknown model: ${key}`);
    if(meta.special==='spawnpoint')throw new Error('Место спавна размещается как специальный маркер');
    const allowUnderGround=!!options.allowUnderGround;
    const safePosition={x:Number.isFinite(Number(position?.x))?Number(position.x):0,y:Number.isFinite(Number(position?.y))?(allowUnderGround?Number(position.y):Math.max(0,Number(position.y))):0,z:Number.isFinite(Number(position?.z))?Number(position.z):0};
    const model=await this.getModel(key);
    const root=new THREE.Group();root.add(model);root.name=meta.label;root.updateMatrixWorld(true);
    const rawBox=new THREE.Box3().setFromObject(model);const rawSize=rawBox.getSize(new THREE.Vector3());
    if(rawBox.isEmpty()||!Number.isFinite(rawSize.x+rawSize.y+rawSize.z)||Math.max(rawSize.x,rawSize.y,rawSize.z)<.001)throw new Error(`Модель ${key} не содержит видимой геометрии`);
    const target=THREE.MathUtils.clamp(Number(options.scale??meta.scale??1.1)||1.1,.05,8);
    const factor=target/Math.max(rawSize.x,rawSize.y,rawSize.z,1e-5);
    model.scale.multiplyScalar(factor);model.updateMatrixWorld(true);
    const scaledBox=new THREE.Box3().setFromObject(model);const center=scaledBox.getCenter(new THREE.Vector3());
    model.position.x-=center.x;model.position.y-=scaledBox.min.y;model.position.z-=center.z;
    root.position.set(safePosition.x,safePosition.y,safePosition.z);
    root.rotation.set(Number(options.rx)||0,Number(options.ry)||0,Number(options.rz)||0);root.updateMatrixWorld(true);
    let finalBox=new THREE.Box3().setFromObject(root);
    if(finalBox.min.y<0&&!allowUnderGround){root.position.y-=finalBox.min.y;root.updateMatrixWorld(true);finalBox.setFromObject(root);}
    let finalSize=finalBox.getSize(new THREE.Vector3());
    if(!Number.isFinite(finalSize.x+finalSize.y+finalSize.z)||Math.max(finalSize.x,finalSize.y,finalSize.z)>18)throw new Error(`Модель ${key} слишком большая или имеет некорректные размеры`);
    const physicsEnabled=options.physicsEnabled??false;
    const halfX=Math.max(.08,finalSize.x*.5),halfZ=Math.max(.08,finalSize.z*.5);
    root.position.x=THREE.MathUtils.clamp(root.position.x,-this.worldHalf+halfX+.2,this.worldHalf-halfX-.2);
    root.position.z=THREE.MathUtils.clamp(root.position.z,-this.worldHalf+halfZ+.2,this.worldHalf-halfZ-.2);
    root.updateMatrixWorld(true);finalBox.setFromObject(root);finalSize=finalBox.getSize(new THREE.Vector3());
    const properties=this.computeMassProperties(root,finalBox);
    const mass=THREE.MathUtils.clamp(Number(options.mass??meta.mass)||Math.max(.1,finalSize.x*finalSize.y*finalSize.z*12),.1,500);
    const colliderShape=options.colliderShape||meta.colliderShape||'box';
    const colliderRadius=colliderShape==='sphere'?Math.max(.025,Math.min(properties.colliderHalfExtents.x,properties.colliderHalfExtents.y,properties.colliderHalfExtents.z)):0;
    const inertiaLocal=properties.inertiaLocal.multiplyScalar(mass);
    if(colliderShape==='sphere')inertiaLocal.setScalar(Math.max(.0001,.4*mass*colliderRadius*colliderRadius));
    const initialAngular=new THREE.Vector3();
    root.userData={
      id:options.id||crypto.randomUUID?.()||`${Date.now()}_${Math.random()}`,kind:'prop',modelKey:key,label:meta.label,
      physicsEnabled,frozen:options.frozen??false,velocity:new THREE.Vector3(),angularVelocity:initialAngular,sleeping:false,
      halfX,halfZ,height:Math.max(.12,finalSize.y),bottomOffset:finalBox.min.y-root.position.y,
      mass,friction:THREE.MathUtils.clamp(Number(options.friction??meta.friction??.68),0,.92),restitution:THREE.MathUtils.clamp(Number(options.restitution??meta.restitution??0),0,.72),colliderShape,colliderRadius,centerOfMassLocal:properties.centerOfMassLocal,inertiaLocal,colliderCenterLocal:properties.colliderCenterLocal,colliderHalfExtents:properties.colliderHalfExtents,massParts:properties.massParts,massDistribution:properties.massDistribution,
      supportHalfX:properties.supportHalfX,supportHalfZ:properties.supportHalfZ,unstableStanding:false,
      seat:!!meta.seat,seatType:meta.seatType||null,seatTopY:meta.seat?THREE.MathUtils.clamp(finalSize.y*(meta.seatTopRatio||.72),.35,1.25):null,
      groupId:options.groupId||null,spawnConfig:options.spawnConfig||null,spawnSourceId:options.spawnSourceId||null,isSpawner:!!options.spawnConfig,spawnTimer:0,
      targetScale:target,allowUnderGround,logicDeviceType:options.logicDeviceType||meta.logicDeviceType||null,logicConfig:options.logicConfig||null,signText:String(options.signText||'').slice(0,160),logicTargetId:options.logicTargetId||null,inventoryItemKey:options.inventoryItemKey||meta.inventoryItemKey||null
    };
    // Preserve the saved bottom/contact height, not the root pivot height.
    // Tilted models can have a negative bottomOffset; treating root.y itself as
    // the support height a second time made some props respawn above the floor.
    const bottomOffset=Number(root.userData.bottomOffset)||0;
    const requestedBottomY=Math.max(0,safePosition.y+bottomOffset);
    const supportY=allowUnderGround?safePosition.y:(options.supportFromProps===false?requestedBottomY:Math.max(requestedBottomY,this.getSupportHeightForBox(root.position.x,root.position.z,halfX,halfZ,root,requestedBottomY+.55)));
    root.position.y=supportY-bottomOffset;
    root.updateMatrixWorld(true);
    this.scene.add(root);this.props.push(root);return root;
  }

  registerClone(clone,key,options={}) {
    const id=crypto.randomUUID?.()||`${Date.now()}_${Math.random()}`;
    clone.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(clone);const size=box.getSize(new THREE.Vector3());
    const properties=this.computeMassProperties(clone,box);
    const cloneMass=THREE.MathUtils.clamp(Number(options.mass)||10,.1,500);
    const cloneShape=options.colliderShape||'box';
    const cloneRadius=cloneShape==='sphere'?(Number(options.colliderRadius)||Math.min(properties.colliderHalfExtents.x,properties.colliderHalfExtents.y,properties.colliderHalfExtents.z)):0;
    const cloneInertia=options.inertiaLocal??properties.inertiaLocal.multiplyScalar(cloneMass);
    if(cloneShape==='sphere'&&!options.inertiaLocal)cloneInertia.setScalar(Math.max(.0001,.4*cloneMass*cloneRadius*cloneRadius));
    clone.userData={...options,id,kind:'prop',modelKey:key,label:options.label||key,colliderShape:cloneShape,colliderRadius:cloneRadius,velocity:new THREE.Vector3(),angularVelocity:new THREE.Vector3(),sleeping:false,
      physicsEnabled:!!options.physicsEnabled,frozen:!!options.frozen,
      halfX:options.halfX??Math.max(.08,size.x*.5),halfZ:options.halfZ??Math.max(.08,size.z*.5),height:options.height??Math.max(.12,size.y),
      centerOfMassLocal:options.centerOfMassLocal??properties.centerOfMassLocal,inertiaLocal:cloneInertia,colliderCenterLocal:options.colliderCenterLocal??properties.colliderCenterLocal,colliderHalfExtents:options.colliderHalfExtents??properties.colliderHalfExtents,mass:cloneMass,friction:THREE.MathUtils.clamp(Number(options.friction??.68),0,.92),restitution:THREE.MathUtils.clamp(Number(options.restitution??0),0,.72),massParts:options.massParts??properties.massParts,massDistribution:options.massDistribution??properties.massDistribution,
      supportHalfX:options.supportHalfX??properties.supportHalfX,supportHalfZ:options.supportHalfZ??properties.supportHalfZ,unstableStanding:false,bottomOffset:options.bottomOffset??(box.min.y-clone.position.y)};
    this.scene.add(clone);this.props.push(clone);return clone;
  }

  removeProp(root){const i=this.props.indexOf(root);if(i>=0)this.props.splice(i,1);this.scene.remove(root);}
  getProp(id){return this.props.find(p=>p.userData.id===id);}

  getPropBounds(obj,target=new THREE.Box3()) {
    obj.updateMatrixWorld(true);
    const data=obj.userData||{},elements=obj.matrixWorld.elements;
    let previous=data._boundsMatrix,changed=!previous;
    if(!previous){previous=data._boundsMatrix=new Float64Array(16);}
    else {for(let i=0;i<16;i++){if(Math.abs(elements[i]-previous[i])>1e-6){changed=true;break;}}}
    if(changed||!data._boundsBox){
      data._boundsBox||(data._boundsBox=new THREE.Box3());
      data._boundsBox.setFromObject(obj);
      for(let i=0;i<16;i++)previous[i]=elements[i];
    }
    return target.copy(data._boundsBox);
  }

  getBlockingProp(pos,radius,height) {
    const playerMin=pos.y+.06,playerMax=pos.y+height-.04;
    for(const obj of this.props){
      const d=obj.userData;if(!d||d.kind!=='prop'||d.held||d.ghost)continue;
      const box=this.getPropBounds(obj,this._queryBox);
      if(d.colliderShape==='sphere'){
        const centerLocal=d.colliderCenterLocal?.clone?.()||new THREE.Vector3();
        const center=obj.localToWorld(centerLocal);
        const colliderRadius=Math.max(.025,Number(d.colliderRadius)||Math.min(box.getSize(new THREE.Vector3()).x,box.getSize(new THREE.Vector3()).y,box.getSize(new THREE.Vector3()).z)*.5);
        if(playerMin<center.y+colliderRadius-.02&&playerMax>center.y-colliderRadius+.02){
          const dx=pos.x-center.x,dz=pos.z-center.z;
          if(dx*dx+dz*dz<(radius+colliderRadius*.96)**2)return obj;
        }
        continue;
      }
      if(playerMin>=box.max.y-.025||playerMax<=box.min.y+.015)continue;
      const closestX=THREE.MathUtils.clamp(pos.x,box.min.x,box.max.x);
      const closestZ=THREE.MathUtils.clamp(pos.z,box.min.z,box.max.z);
      const dx=pos.x-closestX,dz=pos.z-closestZ;
      if(dx*dx+dz*dz<radius*radius)return obj;
    }
    return null;
  }

  playerCollides(pos,radius,height) { return !!this.getBlockingProp(pos,radius,height); }

  getGroundHeightAt(x,z,radius=.34,maxTop=Infinity) {
    let support=0;
    for(const obj of this.props){
      const d=obj.userData;if(!d||d.kind!=='prop'||d.held||d.ghost||d.colliderShape==='sphere')continue;
      const box=this.getPropBounds(obj,this._queryBox);
      const closestX=THREE.MathUtils.clamp(x,box.min.x,box.max.x);
      const closestZ=THREE.MathUtils.clamp(z,box.min.z,box.max.z);
      const dx=x-closestX,dz=z-closestZ;
      if(dx*dx+dz*dz>radius*radius*1.8)continue;
      if(box.max.y<=maxTop+.08&&box.max.y>support)support=box.max.y;
    }
    return Math.max(0,support);
  }

  getGroundSupportAt(x,z,radius=.34,maxTop=Infinity) {
    let best=null,bestY=0;
    for(const obj of this.props){
      const d=obj.userData;if(!d||d.kind!=='prop'||d.held||d.ghost||d.colliderShape==='sphere')continue;
      const box=this.getPropBounds(obj,this._queryBox);
      const cx=THREE.MathUtils.clamp(x,box.min.x,box.max.x),cz=THREE.MathUtils.clamp(z,box.min.z,box.max.z);
      const dx=x-cx,dz=z-cz;
      if(dx*dx+dz*dz>radius*radius*1.8)continue;
      if(box.max.y<=maxTop+.08&&box.max.y>bestY){best=obj;bestY=box.max.y;}
    }
    return best;
  }

  getCeilingHeightAt(x,z,radius,headMin,headMax) {
    let ceiling=Infinity;
    for(const obj of this.props){
      const d=obj.userData;if(!d||d.kind!=='prop'||d.held||d.ghost)continue;
      const box=this.getPropBounds(obj,this._queryBox);
      const closestX=THREE.MathUtils.clamp(x,box.min.x,box.max.x);
      const closestZ=THREE.MathUtils.clamp(z,box.min.z,box.max.z);
      const dx=x-closestX,dz=z-closestZ;
      if(dx*dx+dz*dz>radius*radius*1.8)continue;
      if(box.min.y>=headMin-.035&&box.min.y<=headMax+.025)ceiling=Math.min(ceiling,box.min.y);
    }
    return ceiling;
  }

  getSupportHeightForBox(x,z,halfX,halfZ,exclude=null,maxSupportY=Infinity) {
    let support=0;
    for(const obj of this.props){
      if(obj===exclude)continue;
      const d=obj.userData;if(!d||d.kind!=='prop'||d.held||d.ghost||d.colliderShape==='sphere')continue;
      const box=this.getPropBounds(obj,this._queryBox);
      const overlapX=Math.max(0,Math.min(x+halfX,box.max.x)-Math.max(x-halfX,box.min.x));
      const overlapZ=Math.max(0,Math.min(z+halfZ,box.max.z)-Math.max(z-halfZ,box.min.z));
      const footprint=Math.max(.001,4*halfX*halfZ);
      const coverage=(overlapX*overlapZ)/footprint;
      // Ignore point/corner support: a prop needs a broad enough support patch.
      // A plank on two separated supports still passes because each support is tested.
      if(coverage<.24)continue;
      const centerSupported=(x>=box.min.x-halfX*.12&&x<=box.max.x+halfX*.12&&z>=box.min.z-halfZ*.12&&z<=box.max.z+halfZ*.12);
      if(!centerSupported)continue;
      if(box.max.y<=maxSupportY+.18&&box.max.y>support)support=box.max.y;
    }
    return support;
  }

  getSeatFrame(seat){
    if(!seat?.userData?.seat)return null;
    seat.updateMatrixWorld(true);
    const localTop=Number.isFinite(Number(seat.userData.seatTopY))&&Number(seat.userData.seatTopY)>0
      ? Number(seat.userData.seatTopY)
      : Math.max(.25,(seat.userData.height||1)*.52);
    const point=seat.localToWorld(new THREE.Vector3(0,localTop,0));
    const normal=new THREE.Vector3(0,1,0).transformDirection(seat.matrixWorld).normalize();
    const forward=new THREE.Vector3(0,0,-1).transformDirection(seat.matrixWorld);
    forward.addScaledVector(normal,-forward.dot(normal));
    if(forward.lengthSq()<1e-5)forward.set(0,0,-1);
    forward.normalize();
    return {point,normal,forward,localTop};
  }

  getSeatSurfaceY(seat,box=null){
    const frame=this.getSeatFrame(seat);
    if(frame)return frame.point.y;
    if(!seat?.userData?.seat)return null;
    const bounds=box||this.getPropBounds(seat,new THREE.Box3());
    return bounds.min.y+(bounds.max.y-bounds.min.y)*.52;
  }

  findNearbySeat(pos,maxDistance=3.0) {
    let best=null,bestD=maxDistance;
    const torso=pos.clone().add(new THREE.Vector3(0,.72,0));
    for(const obj of this.props){
      if(!obj.userData?.seat||obj.userData.held||obj.userData.ghost)continue;
      const frame=this.getSeatFrame(obj);if(!frame)continue;
      // Measure relative to the seat's own axes. This continues to work when a
      // chair or stool has fallen over or is resting at an angle.
      const local=obj.worldToLocal(torso.clone());
      const horizontal=Math.hypot(local.x,local.z);
      const vertical=Math.abs(local.y-frame.localTop);
      const distance=Math.hypot(horizontal,vertical*.72);
      if(horizontal<maxDistance&&vertical<1.55&&distance<bestD){best=obj;bestD=distance;}
    }
    return best;
  }

  setEnvironment(values={}) {
    this.environment={...this.environment,...values,pointLights:0,gravity:THREE.MathUtils.clamp(Number(values.gravity??this.environment.gravity??9.81),0,30)};
    const t=THREE.MathUtils.clamp(Number(this.environment.time??.35),0,1);
    const angle=t*Math.PI*2-Math.PI/2;
    const daylight=THREE.MathUtils.clamp(Math.sin(angle)*.85+.15,0,1);
    this.sunLight.position.set(Math.cos(angle)*90,Math.sin(angle)*100,35);
    this.sunLight.intensity=.08+daylight*1.58;
    this.hemiLight.intensity=.30+daylight*.92;
    this.skyMaterial.uniforms.dayMix.value=THREE.MathUtils.clamp(daylight*1.25,0,1);
    this.skyMaterial.uniforms.bottomColor.value.setHex(this.mapKey==='Moon'?0x343b43:0x65717d);
    this.sunLight.castShadow=false;
    if(this.sunDisc){this.sunDisc.visible=!!this.environment.sunVisible&&this.mapKey!=='Moon';this.sunDisc.position.copy(this.sunLight.position).normalize().multiplyScalar(470);this.sunDisc.lookAt(this.camera.position);}
    if(this.environment.fog===false)this.scene.fog=null;else {const density=THREE.MathUtils.clamp(Number(this.environment.fogDensity??.55),0,1);const rain=this.weatherModeApplied==='rain';const near=Math.max(8,18+density*(rain?26:104));const far=Math.max(near+28,(rain?390:640)-density*(rain?230:420));if(!this.scene.fog)this.scene.fog=new THREE.Fog(this.fogColor,near,far);else{this.scene.fog.color.setHex(this.fogColor);this.scene.fog.near=near;this.scene.fog.far=far;}}
    this.setPointLightCount(0);
    if(this.cloudGroup)this.cloudGroup.visible=this.mapKey!=='Moon'&&this.environment.clouds!==false&&!this.qualityHideClouds;
    this.setWeather(this.environment.weatherMode||'auto');
  }

  setPointLightCount(){
    // Point fixtures/bulbs were removed: only the sun disc is visible in the sky.
    while(this.pointLightNodes.length){const node=this.pointLightNodes.pop();this.scene.remove(node.light,node.bulb);node.bulb.geometry?.dispose?.();node.bulb.material?.dispose?.();node.light.dispose?.();}
    this.environment.pointLights=0;
  }

  update(dt) {
    this.environmentTick=(this.environmentTick||0)+dt;
    if(this.environmentTick>=.2){
      const tick=this.environmentTick;this.environmentTick=0;
      if(this.environment.dayCycle){const daySeconds=THREE.MathUtils.clamp(Number(this.environment.dayLengthMinutes)||25,5,120)*60;this.environment.time=(this.environment.time+tick/daySeconds)%1;this.setEnvironment({time:this.environment.time});}
      if(this.cloudGroup&&this.mapKey!=='Moon')this.cloudGroup.rotation.y+=tick*.004;
    }
    if(this.weatherGroup&&this.weatherPositions){
      this.weatherTick=(this.weatherTick||0)+dt;
      if(this.weatherTick>=1/24){
        const weatherDt=this.weatherTick;this.weatherTick=0;this.weatherGroup.position.copy(this.camera.position);
        const rain=this.weatherModeApplied==='rain';
        for(let i=0;i<this.weatherCount;i++){
          const stride=rain?6:3;let y=this.weatherPositions[i*stride+1]-weatherDt*(rain?23:2.2);let x=this.weatherPositions[i*stride]+weatherDt*(rain?-.8:.45);const z=this.weatherPositions[i*stride+2]+weatherDt*(rain?.08:.15);
          if(y<-6){y=22+Math.random()*11;x=(Math.random()-.5)*42;this.weatherPositions[i*stride+2]=(Math.random()-.5)*42;}
          this.weatherPositions[i*stride]=x;this.weatherPositions[i*stride+1]=y;this.weatherPositions[i*stride+2]=z;
          if(rain){this.weatherPositions[i*stride+3]=x-.1;this.weatherPositions[i*stride+4]=y-.48;this.weatherPositions[i*stride+5]=z;}
        }
        this.weatherGeometry.attributes.position.needsUpdate=true;
      }
    }
  }

  applyQuality(settings) {
    const coarse=matchMedia('(pointer: coarse)').matches;
    const tier=settings.quality||'medium';
    // Mobile used to be hard-capped at 0.62 DPR, which made the entire scene visibly soft.
    // Keep normal quality at native CSS-pixel resolution; adaptive scaling is a small safety margin.
    const cap=coarse?(tier==='high'?1.7:tier==='low'?1.05:1.45):(tier==='high'?1.35:tier==='low'?.82:1.0);
    const adaptive=THREE.MathUtils.clamp(Number(settings.resolutionScale)||1,coarse?.93:.70,1);
    const dpr=Math.min(cap*adaptive,window.devicePixelRatio||1);
    this.renderer.setPixelRatio(dpr);
    this.qualityHideClouds=coarse&&tier==='low';if(this.cloudGroup)this.cloudGroup.visible=this.mapKey!=='Moon'&&this.environment.clouds!==false&&!this.qualityHideClouds;
    // Real-time shadow maps caused visible shadow acne/shimmer on textured props.
    // Keep direct sunlight and material shading, but disable shadow-map sampling until
    // a stable cascaded shadow implementation is available.
    this.renderer.shadowMap.enabled=false;
    this.renderer.shadowMap.autoUpdate=false;
    this.sunLight.castShadow=false;
    this.sunLight.shadow.autoUpdate=false;
    this.sunLight.shadow.needsUpdate=false;
    if(coarse){this.renderer.toneMapping=THREE.NoToneMapping;this.renderer.toneMappingExposure=1;}
    else{this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1;}
    this.renderer.setSize(window.innerWidth,window.innerHeight,false);
  }

  async restoreObjects(items=[]) {
    for(const item of items){if(item.kind==='nexbot'||item.kind==='trigger'||item.kind==='logic-wire')continue;try{await this.addProp(item.modelKey,{x:item.x,y:item.y,z:item.z},{id:item.id,rx:item.rx,ry:item.ry,rz:item.rz,scale:item.scale,physicsEnabled:item.physicsEnabled,frozen:item.frozen,groupId:item.groupId,spawnConfig:item.spawnConfig,spawnSourceId:item.spawnSourceId,allowUnderGround:item.allowUnderGround,mass:item.mass,friction:item.friction,restitution:item.restitution,logicDeviceType:item.logicDeviceType,logicConfig:item.logicConfig,signText:item.signText,logicTargetId:item.logicTargetId,inventoryItemKey:item.inventoryItemKey,supportFromProps:false});}catch(e){console.warn('Skipped saved prop',item.modelKey,e);}}
  }

  serialize() {
    return this.props.filter(obj=>!obj.userData?.ghost&&!obj.userData?.placementPreview).map(obj=>({kind:'prop',id:obj.userData.id,modelKey:obj.userData.modelKey,x:obj.position.x,y:obj.position.y,z:obj.position.z,rx:obj.rotation.x,ry:obj.rotation.y,rz:obj.rotation.z,physicsEnabled:obj.userData.physicsEnabled,frozen:obj.userData.frozen,scale:obj.userData.targetScale||1,groupId:obj.userData.groupId||null,spawnConfig:obj.userData.spawnConfig||null,spawnSourceId:obj.userData.spawnSourceId||null,allowUnderGround:!!obj.userData.allowUnderGround,mass:obj.userData.mass,friction:obj.userData.friction,restitution:obj.userData.restitution,logicDeviceType:obj.userData.logicDeviceType||null,logicConfig:obj.userData.logicConfig||null,signText:obj.userData.signText||'',logicTargetId:obj.userData.logicTargetId||null,inventoryItemKey:obj.userData.inventoryItemKey||null}));
  }
}
