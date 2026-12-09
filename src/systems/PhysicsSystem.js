import * as THREE from 'three';

// Bounded fixed-step prop physics. Narrow-phase contacts use oriented bounds (SAT),
// point velocities and world-space inertia. Mesh roots rotate around their centre of mass.
export class PhysicsSystem {
  constructor(world, settings = {}) {
    this.world = world;
    this.settings = settings;
    this.gravity = THREE.MathUtils.clamp(Number.isFinite(Number(settings.gravity)) ? Number(settings.gravity) : 9.81, 0, 30);
    this.mobile = matchMedia('(pointer: coarse)').matches;
    this.stepSize = this.mobile ? 1 / 90 : 1 / 120;
    this.maxSubsteps = this.mobile ? 7 : 10;
    this.accumulator = 0;
    this.scanTimer = 0;
    this.cellSize = 3.5;
    this.hasAwakeDynamic = false;
    this.boxPool = [];
    this.maxLinearSpeed = 14;
    this.maxAngularSpeed = 1.7;
    this.maxWorldHeight = 24;
    this._axis = new THREE.Vector3();
    this._comOffset = new THREE.Vector3();
    this._worldTorque = new THREE.Vector3();
    this._localTorque = new THREE.Vector3();
    this._localDelta = new THREE.Vector3();
    this._impulse = new THREE.Vector3();
    this._contact = new THREE.Vector3();
    this._otherCenter = new THREE.Vector3();
    this._qInv = new THREE.Quaternion();
    this._rotationStep = new THREE.Quaternion();
    this._comWorld = new THREE.Vector3();
    this._otherComWorld = new THREE.Vector3();
    this._contactPoint = new THREE.Vector3();
    this._lever = new THREE.Vector3();
    this._otherLever = new THREE.Vector3();
    this._otherImpulse = new THREE.Vector3();
    this._upWorld = new THREE.Vector3();
    this._origin = new THREE.Vector3();
    this._sweepCenter = new THREE.Vector3();
    this._sweepHalf = new THREE.Vector3();
    this._sweepMin = new THREE.Vector3();
    this._sweepMax = new THREE.Vector3();
    this._sweepDisplacement = new THREE.Vector3();
    this._normal = new THREE.Vector3();
    this._relativeVelocity = new THREE.Vector3();
    this._pointVelocityA = new THREE.Vector3();
    this._pointVelocityB = new THREE.Vector3();
    this._tangent = new THREE.Vector3();
    this._pointImpulse = new THREE.Vector3();
    this._rA = new THREE.Vector3();
    this._rB = new THREE.Vector3();
    this._obbA = { center:new THREE.Vector3(), half:new THREE.Vector3(), axes:[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()] };
    this._obbB = { center:new THREE.Vector3(), half:new THREE.Vector3(), axes:[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()] };
    this._satAxes = Array.from({length:15},()=>new THREE.Vector3());
    this._satResult = { normal:new THREE.Vector3(), point:new THREE.Vector3(), depth:0 };
    this._supportA = new THREE.Vector3();
    this._supportB = new THREE.Vector3();
    this._fallbackBoxA = new THREE.Box3();
    this._fallbackBoxB = new THREE.Box3();
    this._zero = new THREE.Vector3();
    this.dynamicScratch = [];
    this.boxLookup = new Map();
    this.gridLookup = new Map();
    this.candidateScratch = new Set();
    this.propIndices = new Map();
    this.activeBodies = new Set();
    this.groundedBodies = new Set();
    this._moveA = new THREE.Vector3();
    this._moveB = new THREE.Vector3();
    this._relativeMove = new THREE.Vector3();
    this._impactCenterA = new THREE.Vector3();
    this._impactCenterB = new THREE.Vector3();
    this._floorPoint = new THREE.Vector3();
    this._floorAccum = new THREE.Vector3();
    this._floorVertex = new THREE.Vector3();
    this._floorNormal = new THREE.Vector3(0, 1, 0);
    this._sphereScale = new THREE.Vector3();
    this._sphereA = { center:new THREE.Vector3(), radius:0 };
    this._sphereB = { center:new THREE.Vector3(), radius:0 };
    this._sphereDelta = new THREE.Vector3();
    this._sphereClosest = new THREE.Vector3();
    this._sphereProjection = new THREE.Vector3();
  }

  setGravity(value) {
    const n = Number(value);
    this.gravity = THREE.MathUtils.clamp(Number.isFinite(n) ? n : 9.81, 0, 30);
    this.wakeAll();
  }

  wakeAll() {
    for (const obj of this.world.props) {
      const d = obj.userData;
      if (d?.physicsEnabled && !d.frozen) { d.sleeping = false; d._stableTimer = 0; }
    }
    this.hasAwakeDynamic = true;
  }

  update(dt) {
    const frameDt = THREE.MathUtils.clamp(Number(dt) || 0, 0, 0.1);
    this.scanTimer += frameDt;
    if (this.scanTimer >= 0.04) {
      this.scanTimer = 0;
      this.hasAwakeDynamic = this.world.props.some(obj => {
        const d = obj.userData;
        return d?.physicsEnabled && !d.frozen && !d.held && !d.ghost && !d.sleeping;
      });
    }
    if (!this.hasAwakeDynamic) { this.accumulator = 0; return; }
    this.accumulator = Math.min(this.accumulator + frameDt, this.stepSize * this.maxSubsteps);
    let steps = 0;
    while (this.accumulator >= this.stepSize && steps < this.maxSubsteps) {
      this.step(this.stepSize);
      this.accumulator -= this.stepSize;
      steps++;
    }
    if (steps === this.maxSubsteps) this.accumulator = Math.min(this.accumulator, this.stepSize * 0.25);
  }

  getBox(obj, poolIndex) {
    const box = this.boxPool[poolIndex] || (this.boxPool[poolIndex] = new THREE.Box3());
    obj.updateMatrixWorld(true);
    box.setFromObject(obj);
    return box;
  }

  getCenterOfMassWorld(obj, out) {
    const d = obj.userData || {};
    obj.updateMatrixWorld(true);
    if (d.centerOfMassLocal?.isVector3) return out.copy(d.centerOfMassLocal).applyMatrix4(obj.matrixWorld);
    return out.copy(obj.position);
  }

  rotateAroundCenterOfMass(obj, deltaRotation) {
    const d = obj.userData || {};
    if (!d.centerOfMassLocal?.isVector3) {
      obj.quaternion.premultiply(deltaRotation).normalize();
      return;
    }
    // A rigid body rotates around its centre of mass, not the model's bottom pivot.
    // Keeping the COM fixed prevents long props from orbiting/jumping while tipping.
    this.getCenterOfMassWorld(obj, this._comWorld);
    obj.quaternion.premultiply(deltaRotation).normalize();
    this._localDelta.copy(d.centerOfMassLocal).multiply(obj.scale).applyQuaternion(obj.quaternion);
    obj.position.copy(this._comWorld).sub(this._localDelta);
  }

  applyInverseInertiaWorld(obj, torque, out) {
    const inertia = obj.userData?.inertiaLocal;
    if (!inertia) return out.set(0, 0, 0);
    this._qInv.copy(obj.quaternion).invert();
    out.copy(torque).applyQuaternion(this._qInv);
    const minimumInertia=obj.userData?.colliderShape==='sphere' ? 0.0001 : 0.12;
    out.set(
      out.x / Math.max(minimumInertia, inertia.x),
      out.y / Math.max(minimumInertia, inertia.y),
      out.z / Math.max(minimumInertia, inertia.z)
    );
    return out.applyQuaternion(obj.quaternion);
  }

  getPointVelocity(obj, point, out, leverOut) {
    const d = obj.userData || {};
    out.copy(d.velocity?.isVector3 ? d.velocity : this._zero);
    this.getCenterOfMassWorld(obj, this._comWorld);
    leverOut.subVectors(point, this._comWorld);
    if (d.angularVelocity?.isVector3) {
      this._contact.crossVectors(d.angularVelocity, leverOut);
      out.add(this._contact);
    }
    return out;
  }

  getAngularInverseMass(obj, lever, axis) {
    if (!obj.userData?.inertiaLocal) return 0;
    this._worldTorque.crossVectors(lever, axis);
    this.applyInverseInertiaWorld(obj, this._worldTorque, this._localDelta);
    this._contact.crossVectors(this._localDelta, lever);
    return Math.max(0, axis.dot(this._contact));
  }

  applyPointImpulse(obj, impulse, lever, mass) {
    const d = obj.userData || {};
    d.velocity ||= new THREE.Vector3();
    d.angularVelocity ||= new THREE.Vector3();
    d.velocity.addScaledVector(impulse, 1 / Math.max(0.1, mass));
    this._worldTorque.crossVectors(lever, impulse);
    this.applyInverseInertiaWorld(obj, this._worldTorque, this._localDelta);
    d.angularVelocity.add(this._localDelta).clampLength(0, d.colliderShape === 'sphere' ? 12 : this.maxAngularSpeed);
    d.sleeping = false;
    d._stableTimer = 0;
  }

  fillOBB(obj, target, fallbackBox) {
    const d = obj.userData || {};
    obj.updateMatrixWorld(true);
    if (d.colliderCenterLocal?.isVector3 && d.colliderHalfExtents?.isVector3) {
      target.center.copy(d.colliderCenterLocal).applyMatrix4(obj.matrixWorld);
      target.half.copy(d.colliderHalfExtents).multiply(obj.scale);
      target.axes[0].set(1,0,0).applyQuaternion(obj.quaternion).normalize();
      target.axes[1].set(0,1,0).applyQuaternion(obj.quaternion).normalize();
      target.axes[2].set(0,0,1).applyQuaternion(obj.quaternion).normalize();
      return target;
    }
    // Backward-compatible fallback for older saved clones without local shape data.
    fallbackBox.setFromObject(obj);
    fallbackBox.getCenter(target.center);
    fallbackBox.getSize(target.half).multiplyScalar(0.5);
    target.axes[0].set(1,0,0);target.axes[1].set(0,1,0);target.axes[2].set(0,0,1);
    return target;
  }

  getWorldSphere(obj, target) {
    const d=obj.userData||{};
    obj.updateMatrixWorld(true);
    target.center.copy(d.colliderCenterLocal?.isVector3?d.colliderCenterLocal:this._zero);
    obj.localToWorld(target.center);
    obj.getWorldScale(this._sphereScale);
    const scale=Math.max(Math.abs(this._sphereScale.x),Math.abs(this._sphereScale.y),Math.abs(this._sphereScale.z),1e-4);
    target.radius=Math.max(.025,(Number(d.colliderRadius)||.25)*scale);
    return target;
  }

  sphereBoxContact(sphereObj, boxObj) {
    const sphere=this.getWorldSphere(sphereObj,this._sphereA);
    const box=this.fillOBB(boxObj,this._obbB,this._fallbackBoxB);
    const delta=this._sphereDelta.subVectors(sphere.center,box.center);
    const closest=this._sphereClosest.copy(box.center);
    const projection=this._sphereProjection;
    const values=[0,0,0];
    let inside=true;
    for(let i=0;i<3;i++){
      const axis=box.axes[i],extent=box.half.getComponent(i);
      const value=delta.dot(axis);values[i]=value;
      if(Math.abs(value)>extent)inside=false;
      closest.addScaledVector(axis,THREE.MathUtils.clamp(value,-extent,extent));
    }
    delta.subVectors(sphere.center,closest);
    const distanceSq=delta.lengthSq();
    if(!inside&&distanceSq>=sphere.radius*sphere.radius)return null;
    if(inside){
      let best=Infinity,bestIndex=0,bestSign=1;
      for(let i=0;i<3;i++){
        const faceDistance=box.half.getComponent(i)-Math.abs(values[i]);
        if(faceDistance<best){best=faceDistance;bestIndex=i;bestSign=values[i]>=0?1:-1;}
      }
      const axis=box.axes[bestIndex];
      this._satResult.normal.copy(axis).multiplyScalar(bestSign);
      this._satResult.point.copy(sphere.center).addScaledVector(this._satResult.normal,best);
      this._satResult.depth=sphere.radius+best;
      return this._satResult;
    }
    const distance=Math.sqrt(Math.max(1e-10,distanceSq));
    this._satResult.normal.copy(delta).multiplyScalar(1/distance);
    this._satResult.point.copy(closest);
    this._satResult.depth=Math.max(0,sphere.radius-distance);
    return this._satResult;
  }

  sphereSphereContact(a,b) {
    const A=this.getWorldSphere(a,this._sphereA),B=this.getWorldSphere(b,this._sphereB);
    const delta=this._sphereDelta.subVectors(A.center,B.center);
    const distanceSq=delta.lengthSq(),sum=A.radius+B.radius;
    if(distanceSq>=sum*sum)return null;
    const distance=Math.sqrt(Math.max(1e-10,distanceSq));
    if(distance>1e-5)this._satResult.normal.copy(delta).multiplyScalar(1/distance);
    else this._satResult.normal.set(0,1,0);
    this._satResult.point.copy(B.center).addScaledVector(this._satResult.normal,B.radius);
    this._satResult.depth=sum-distance;
    return this._satResult;
  }

  obbContact(a, b) {
    const aSphere=a.userData?.colliderShape==='sphere';
    const bSphere=b.userData?.colliderShape==='sphere';
    if(aSphere&&bSphere)return this.sphereSphereContact(a,b);
    if(aSphere)return this.sphereBoxContact(a,b);
    if(bSphere){
      const contact=this.sphereBoxContact(b,a);
      if(contact)contact.normal.negate();
      return contact;
    }
    const A = this.fillOBB(a, this._obbA, this._fallbackBoxA);
    const B = this.fillOBB(b, this._obbB, this._fallbackBoxB);
    const axes = this._satAxes;
    let count = 0;
    for (let i=0;i<3;i++) axes[count++].copy(A.axes[i]);
    for (let i=0;i<3;i++) axes[count++].copy(B.axes[i]);
    for (let i=0;i<3;i++) for (let j=0;j<3;j++) {
      const axis=axes[count++].crossVectors(A.axes[i],B.axes[j]);
      if(axis.lengthSq()<1e-8){count--;continue;}
      axis.normalize();
    }
    const delta=this._otherCenter.subVectors(A.center,B.center);
    let minOverlap=Infinity;
    const best=this._satResult.normal;
    for(let i=0;i<count;i++){
      const axis=axes[i];
      const ra=A.half.x*Math.abs(axis.dot(A.axes[0]))+A.half.y*Math.abs(axis.dot(A.axes[1]))+A.half.z*Math.abs(axis.dot(A.axes[2]));
      const rb=B.half.x*Math.abs(axis.dot(B.axes[0]))+B.half.y*Math.abs(axis.dot(B.axes[1]))+B.half.z*Math.abs(axis.dot(B.axes[2]));
      const signedDistance=delta.dot(axis);
      const overlap=ra+rb-Math.abs(signedDistance);
      if(overlap<=0)return null;
      if(overlap<minOverlap){minOverlap=overlap;best.copy(axis);if(signedDistance<0)best.negate();}
    }
    if(!Number.isFinite(minOverlap))return null;
    // Approximate one stable contact point from the two OBB support points.
    this._supportA.copy(A.center);
    this._supportB.copy(B.center);
    for(let i=0;i<3;i++){
      const sa=-best.dot(A.axes[i])>=0?1:-1;
      const sb= best.dot(B.axes[i])>=0?1:-1;
      this._supportA.addScaledVector(A.axes[i],A.half.getComponent(i)*sa);
      this._supportB.addScaledVector(B.axes[i],B.half.getComponent(i)*sb);
    }
    this._satResult.point.copy(this._supportA).add(this._supportB).multiplyScalar(0.5);
    this._satResult.depth=minOverlap;
    return this._satResult;
  }

  resolveSphereGroundContact(obj,data,mass,box) {
    const sphere=this.getWorldSphere(obj,this._sphereA);
    const penetration=sphere.radius-sphere.center.y;
    if(penetration<=0)return;
    // Correct the sphere centre onto the plane, then solve the actual bottom-point
    // velocity. This lets the contact friction create rolling instead of an AABB hop.
    obj.position.y+=penetration;
    obj.updateMatrixWorld(true);
    const corrected=this.getWorldSphere(obj,this._sphereA);
    this._floorPoint.copy(corrected.center);this._floorPoint.y=0;
    this._floorNormal.set(0,1,0);
    this.getPointVelocity(obj,this._floorPoint,this._pointVelocityA,this._rA);
    const normalSpeed=this._pointVelocityA.y;
    let normalImpulse=0;
    if(normalSpeed<-.012){
      const restitution=THREE.MathUtils.clamp(Number(data.restitution)||0,0,.45);
      const effectiveMass=1/mass+this.getAngularInverseMass(obj,this._rA,this._floorNormal);
      normalImpulse=-(1+restitution)*normalSpeed/Math.max(1e-6,effectiveMass);
      this._pointImpulse.copy(this._floorNormal).multiplyScalar(normalImpulse);
      this.applyPointImpulse(obj,this._pointImpulse,this._rA,mass);
      this.getPointVelocity(obj,this._floorPoint,this._pointVelocityA,this._rA);
      this._tangent.set(this._pointVelocityA.x,0,this._pointVelocityA.z);
      const tangentSpeed=this._tangent.length();
      if(tangentSpeed>.008){
        this._tangent.multiplyScalar(1/tangentSpeed);
        const tangentMass=1/mass+this.getAngularInverseMass(obj,this._rA,this._tangent);
        const friction=THREE.MathUtils.clamp(Number(data.friction??.32),0,.65);
        const jt=THREE.MathUtils.clamp(-tangentSpeed/Math.max(1e-6,tangentMass),-normalImpulse*friction,normalImpulse*friction);
        this._pointImpulse.copy(this._tangent).multiplyScalar(jt);
        this.applyPointImpulse(obj,this._pointImpulse,this._rA,mass);
      }
    }
    this.groundedBodies.add(obj);
    if(data.velocity.y<.025&&data.velocity.y>-.025)data.velocity.y=0;
    box.setFromObject(obj);
  }

  resolveGroundContact(obj, data, mass, box) {
    if(data.colliderShape==='sphere'){
      this.resolveSphereGroundContact(obj,data,mass,box);
      return;
    }
    // The old floor response only lifted the AABB vertically and erased Y
    // velocity. That removed penetration but could not transfer angular impulse
    // when a tilted prop landed on an edge or corner.
    const shape = this.fillOBB(obj, this._obbA, this._fallbackBoxA);
    let minY = Infinity;
    let count = 0;
    this._floorAccum.set(0, 0, 0);
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          this._floorVertex.copy(shape.center)
            .addScaledVector(shape.axes[0], sx * shape.half.x)
            .addScaledVector(shape.axes[1], sy * shape.half.y)
            .addScaledVector(shape.axes[2], sz * shape.half.z);
          if (this._floorVertex.y < minY - 0.0002) {
            minY = this._floorVertex.y;
            this._floorAccum.copy(this._floorVertex);
            count = 1;
          } else if (Math.abs(this._floorVertex.y - minY) <= 0.0002) {
            this._floorAccum.add(this._floorVertex);
            count++;
          }
        }
      }
    }
    if (count > 0) {
      this._floorPoint.copy(this._floorAccum).multiplyScalar(1 / count);
      this._floorPoint.y = 0;
      this._floorNormal.set(0, 1, 0);
      this.getPointVelocity(obj, this._floorPoint, this._pointVelocityA, this._rA);
      const normalSpeed = this._pointVelocityA.y;
      let normalImpulse = 0;
      if (normalSpeed < -0.015) {
        const restitution = THREE.MathUtils.clamp(Number(data.restitution) || 0, 0, 0.12);
        const effectiveMass = 1 / mass + this.getAngularInverseMass(obj, this._rA, this._floorNormal);
        normalImpulse = -(1 + restitution) * normalSpeed / Math.max(1e-6, effectiveMass);
        this._pointImpulse.copy(this._floorNormal).multiplyScalar(normalImpulse);
        this.applyPointImpulse(obj, this._pointImpulse, this._rA, mass);

        // Ground friction acts at the same point and cannot exceed μ times the
        // supporting normal impulse, so it will not create a sudden lateral hop.
        this.getPointVelocity(obj, this._floorPoint, this._pointVelocityA, this._rA);
        this._tangent.set(this._pointVelocityA.x, 0, this._pointVelocityA.z);
        const tangentSpeed = this._tangent.length();
        if (tangentSpeed > 0.012) {
          this._tangent.multiplyScalar(1 / tangentSpeed);
          const tangentMass = 1 / mass + this.getAngularInverseMass(obj, this._rA, this._tangent);
          const friction = THREE.MathUtils.clamp(Number(data.friction ?? 0.68), 0, 0.82);
          const jt = THREE.MathUtils.clamp(-tangentSpeed / Math.max(1e-6, tangentMass), -normalImpulse * friction, normalImpulse * friction);
          this._pointImpulse.copy(this._tangent).multiplyScalar(jt);
          this.applyPointImpulse(obj, this._pointImpulse, this._rA, mass);
        }
      }
    }

    // Correct only the remaining geometric penetration after the contact impulse.
    if (box.min.y < 0) {
      obj.position.y -= box.min.y;
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);
    }
    if (data.velocity.y <= 0.035) {
      data.velocity.y = 0;
      this.groundedBodies.add(obj);
    }
  }

  // Continuous swept-AABB test. This is a conservative box-based CCD fallback
  // for fast props; it prevents a thin wall from being skipped between fixed steps.
  sweepAABB(startBox, displacement, targetBox) {
    const center=startBox.getCenter(this._sweepCenter);
    const half=startBox.getSize(this._sweepHalf).multiplyScalar(.5);
    const min=this._sweepMin.copy(targetBox.min).sub(half);
    const max=this._sweepMax.copy(targetBox.max).add(half);
    let enter=0,exit=1,axis='y',sign=0;
    for(const name of ['x','y','z']){
      const delta=displacement[name],origin=center[name];
      if(Math.abs(delta)<1e-8){if(origin<min[name]||origin>max[name])return null;continue;}
      let t1=(min[name]-origin)/delta,t2=(max[name]-origin)/delta;
      if(t1>t2){const swap=t1;t1=t2;t2=swap;}
      if(t1>enter||(!sign&&Math.abs(t1-enter)<1e-8)){enter=t1;axis=name;sign=delta>0?-1:1;}
      exit=Math.min(exit,t2);
      if(enter>exit)return null;
    }
    if(enter<0||enter>1||exit<0||!sign)return null;
    return {time:enter,axis,sign};
  }

  step(step) {
    const props = this.world.props;
    const dynamic = this.dynamicScratch;
    dynamic.length = 0;
    this.boxLookup.clear();
    this.gridLookup.clear();
    this.propIndices.clear();
    this.activeBodies.clear();
    this.groundedBodies.clear();
    let poolIndex = 0;

    // Snapshot every collider before integrating anything. Contacts are solved
    // only after all moving bodies have completed this fixed step.
    for (let i = 0; i < props.length; i++) {
      const obj = props[i];
      const d = obj.userData;
      if (!d || d.ghost || d.held) continue;
      this.propIndices.set(obj, i);
      const box = this.getBox(obj, poolIndex++);
      this.boxLookup.set(obj, box);
      d._stepStartPosition ||= new THREE.Vector3();
      d._stepStartPosition.copy(obj.position);
      d._stepStartBox ||= new THREE.Box3();
      d._stepStartBox.copy(box);
      if (d.physicsEnabled && !d.frozen && !d.sleeping) {
        dynamic.push(obj);
        this.activeBodies.add(obj);
      }
    }

    if (!dynamic.length) {
      this.hasAwakeDynamic = false;
      return;
    }

    const worldHalf = this.world.worldHalf;

    // Phase 1 — semi-implicit Euler integration for every awake body.
    for (const obj of dynamic) {
      const d = obj.userData;
      if (!d?.physicsEnabled || d.frozen || d.held || d.ghost || d.sleeping) continue;
      const box = this.boxLookup.get(obj);
      if (!box) continue;
      if (!(d.velocity instanceof THREE.Vector3)) d.velocity = new THREE.Vector3();
      if (!(d.angularVelocity instanceof THREE.Vector3)) d.angularVelocity = new THREE.Vector3();
      const mass = THREE.MathUtils.clamp(Number(d.mass) || 10, 0.1, 500);
      d.velocity.clampLength(0, this.maxLinearSpeed);
      d.angularVelocity.clampLength(0, d.colliderShape === 'sphere' ? 12 : this.maxAngularSpeed);

      d.velocity.y -= this.gravity * step;
      obj.position.addScaledVector(d.velocity, step);

      const angularSpeed = d.angularVelocity.length();
      if (angularSpeed > 1e-5) {
        this._axis.copy(d.angularVelocity).multiplyScalar(1 / angularSpeed);
        this._rotationStep.setFromAxisAngle(this._axis, angularSpeed * step);
        this.rotateAroundCenterOfMass(obj, this._rotationStep);
      }
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);

      // Ground contact follows the active collider shape. A mesh AABB can
      // extend beyond a fitted sphere, so use the sphere's actual bottom point.
      if (!d.allowUnderGround) {
        if (d.colliderShape === 'sphere') {
          const sphere = this.getWorldSphere(obj, this._sphereA);
          if (sphere.center.y - sphere.radius < -1e-5) this.resolveGroundContact(obj, d, mass, box);
        } else if (box.min.y < 0) {
          this.resolveGroundContact(obj, d, mass, box);
        }
      }

      // Keep the playable world finite without injecting large rebound forces.
      if (box.min.x < -worldHalf) {
        obj.position.x += -worldHalf - box.min.x;
        d.velocity.x = Math.max(0, d.velocity.x) * 0.015;
      }
      if (box.max.x > worldHalf) {
        obj.position.x -= box.max.x - worldHalf;
        d.velocity.x = Math.min(0, d.velocity.x) * 0.015;
      }
      if (box.min.z < -worldHalf) {
        obj.position.z += -worldHalf - box.min.z;
        d.velocity.z = Math.max(0, d.velocity.z) * 0.015;
      }
      if (box.max.z > worldHalf) {
        obj.position.z -= box.max.z - worldHalf;
        d.velocity.z = Math.min(0, d.velocity.z) * 0.015;
      }
      if (obj.position.y > this.maxWorldHeight) {
        obj.position.y = this.maxWorldHeight;
        d.velocity.y = Math.min(0, d.velocity.y) * 0.05;
        d.velocity.x *= 0.25;
        d.velocity.z *= 0.25;
        d.angularVelocity.multiplyScalar(0.25);
      }
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);
    }

    // Rebuild broadphase from the whole step's swept bounds. This avoids the
    // old order-dependent grid where an early object collided with a later
    // object before that later object's transform had been integrated.
    const grid = this.gridLookup;
    const cell = n => Math.floor(n / this.cellSize);
    const key = (x, z) => `${x},${z}`;
    for (const obj of props) {
      const d = obj.userData;
      if (!d || d.ghost || d.held) continue;
      const box = this.boxLookup.get(obj) || this.getBox(obj, poolIndex++);
      this.boxLookup.set(obj, box);
      d._physicsSweptBox ||= new THREE.Box3();
      const swept = d._physicsSweptBox.copy(box);
      if (d._stepStartBox) swept.union(d._stepStartBox);
      const radius = Math.max(box.getSize(this._otherCenter).length() * 0.5, 0.25);
      const speed = d.velocity?.length?.() || 0;
      const spin = d.angularVelocity?.length?.() || 0;
      swept.expandByScalar(Math.min(0.85, 0.025 + speed * step + spin * radius * step));
      const minX = cell(swept.min.x), maxX = cell(swept.max.x);
      const minZ = cell(swept.min.z), maxZ = cell(swept.max.z);
      for (let x = minX; x <= maxX; x++) {
        for (let z = minZ; z <= maxZ; z++) {
          const bucketKey = key(x, z);
          let bucket = grid.get(bucketKey);
          if (!bucket) grid.set(bucketKey, bucket = []);
          bucket.push(obj);
        }
      }
    }

    // Phase 2 — solve each unordered contact pair once per iteration. The old
    // per-body loop solved A↔B twice and integrated B after its first impulse,
    // which caused energy gain, jitter and objects hopping off contact stacks.
    const solverIterations = 4;
    for (let iteration = 0; iteration < solverIterations; iteration++) {
      for (let i = 0; i < props.length; i++) {
        const a = props[i];
        const ad = a.userData;
        if (!ad || ad.ghost || ad.held) continue;
        const aSwept = ad._physicsSweptBox;
        if (!aSwept) continue;
        const candidates = this.candidateScratch;
        candidates.clear();
        const minX = cell(aSwept.min.x), maxX = cell(aSwept.max.x);
        const minZ = cell(aSwept.min.z), maxZ = cell(aSwept.max.z);
        for (let x = minX; x <= maxX; x++) {
          for (let z = minZ; z <= maxZ; z++) {
            for (const candidate of (grid.get(key(x, z)) || [])) {
              if (candidate !== a) candidates.add(candidate);
            }
          }
        }

        for (const b of candidates) {
          const j = this.propIndices.get(b);
          if (j === undefined || j <= i) continue;
          const bd = b.userData;
          if (!bd || bd.ghost || bd.held) continue;
          const aActive = this.activeBodies.has(a);
          const bActive = this.activeBodies.has(b);
          if (!aActive && !bActive) continue;

          const aCanMove = !!ad.physicsEnabled && !ad.frozen && !ad.held;
          const bCanMove = !!bd.physicsEnabled && !bd.frozen && !bd.held;
          if (!aCanMove && !bCanMove) continue;
          const aBox = this.boxLookup.get(a);
          const bBox = this.boxLookup.get(b);
          if (!aBox || !bBox) continue;

          let manifold = this.obbContact(a, b);

          // Translation CCD fallback for a fast body crossing a thin prop.
          // Rewind both movers to the first impact fraction, then solve at that
          // location; unlike an AABB impulse this still respects angular inertia.
          if (!manifold && iteration === 0 && ad._stepStartBox && bd._stepStartBox) {
            this._moveA.subVectors(a.position, ad._stepStartPosition);
            this._moveB.subVectors(b.position, bd._stepStartPosition);
            this._relativeMove.subVectors(this._moveA, this._moveB);
            if (this._relativeMove.lengthSq() > 0.0004) {
              const startA = ad._stepStartBox;
              const startB = bd._stepStartBox;
              const startsOverlap = startA.min.x < startB.max.x - 1e-6 && startA.max.x > startB.min.x + 1e-6 &&
                startA.min.y < startB.max.y - 1e-6 && startA.max.y > startB.min.y + 1e-6 &&
                startA.min.z < startB.max.z - 1e-6 && startA.max.z > startB.min.z + 1e-6;
              const hit = startsOverlap ? null : this.sweepAABB(startA, this._relativeMove, startB);
              if (hit) {
                const t = THREE.MathUtils.clamp(hit.time + 0.001, 0, 1);
                if (aCanMove) a.position.copy(ad._stepStartPosition).addScaledVector(this._moveA, t);
                if (bCanMove) b.position.copy(bd._stepStartPosition).addScaledVector(this._moveB, t);
                a.updateMatrixWorld(true);
                b.updateMatrixWorld(true);
                aBox.setFromObject(a);
                bBox.setFromObject(b);
                manifold = this.obbContact(a, b);
                if (!manifold) {
                  this._satResult.normal.set(0, 0, 0);
                  this._satResult.normal[hit.axis] = hit.sign;
                  aBox.getCenter(this._impactCenterA);
                  bBox.getCenter(this._impactCenterB);
                  this._satResult.point.copy(this._impactCenterA).add(this._impactCenterB).multiplyScalar(0.5);
                  this._satResult.depth = 0;
                  manifold = this._satResult;
                }
              }
            }
          }
          if (!manifold) continue;

          if (aCanMove && ad.sleeping) { ad.sleeping = false; ad._stableTimer = 0; }
          if (bCanMove && bd.sleeping) { bd.sleeping = false; bd._stableTimer = 0; }
          if (aCanMove) {
            ad.velocity ||= new THREE.Vector3();
            ad.angularVelocity ||= new THREE.Vector3();
          }
          if (bCanMove) {
            bd.velocity ||= new THREE.Vector3();
            bd.angularVelocity ||= new THREE.Vector3();
          }

          const massA = aCanMove ? THREE.MathUtils.clamp(Number(ad.mass) || 10, 0.1, 500) : Infinity;
          const massB = bCanMove ? THREE.MathUtils.clamp(Number(bd.mass) || 10, 0.1, 500) : Infinity;
          const invA = aCanMove ? 1 / massA : 0;
          const invB = bCanMove ? 1 / massB : 0;
          const invTotal = invA + invB;
          if (invTotal <= 0) continue;

          this._normal.copy(manifold.normal);
          if (manifold.depth > 0) {
            const correction = Math.min(0.22, Math.max(0, manifold.depth - 0.006) * 0.24);
            if (correction > 0) {
              if (aCanMove) a.position.addScaledVector(this._normal, correction * (invA / invTotal));
              if (bCanMove) b.position.addScaledVector(this._normal, -correction * (invB / invTotal));
              a.updateMatrixWorld(true);
              b.updateMatrixWorld(true);
              aBox.setFromObject(a);
              bBox.setFromObject(b);
            }
          }
          this._contactPoint.copy(manifold.point);

          if (this._normal.y > 0.55 && aCanMove) this.groundedBodies.add(a);
          if (this._normal.y < -0.55 && bCanMove) this.groundedBodies.add(b);

          // Contact-point velocities include ω×r. Inverse inertia is transformed
          // from body space to world space for a physically meaningful impulse.
          if (aCanMove) this.getPointVelocity(a, this._contactPoint, this._pointVelocityA, this._rA);
          else { this._pointVelocityA.set(0, 0, 0); this._rA.set(0, 0, 0); }
          if (bCanMove) this.getPointVelocity(b, this._contactPoint, this._pointVelocityB, this._rB);
          else { this._pointVelocityB.set(0, 0, 0); this._rB.set(0, 0, 0); }
          this._relativeVelocity.subVectors(this._pointVelocityA, this._pointVelocityB);
          const normalSpeed = this._relativeVelocity.dot(this._normal);

          if (normalSpeed < -0.025) {
            const restA = aCanMove ? THREE.MathUtils.clamp(Number(ad.restitution) || 0, 0, 0.18) : 0;
            const restB = bCanMove ? THREE.MathUtils.clamp(Number(bd.restitution) || 0, 0, 0.18) : 0;
            const restitution = Math.sqrt(restA * restB);
            const angularMass = (aCanMove ? this.getAngularInverseMass(a, this._rA, this._normal) : 0) +
              (bCanMove ? this.getAngularInverseMass(b, this._rB, this._normal) : 0);
            const effectiveMass = invTotal + angularMass;
            const jn = -(1 + restitution) * normalSpeed / Math.max(1e-6, effectiveMass);
            this._pointImpulse.copy(this._normal).multiplyScalar(jn);
            if (aCanMove) this.applyPointImpulse(a, this._pointImpulse, this._rA, massA);
            if (bCanMove) {
              this._pointImpulse.negate();
              this.applyPointImpulse(b, this._pointImpulse, this._rB, massB);
            }

            // Coulomb friction is limited by the normal impulse, preventing
            // the excessive sideways impulses that used to launch stacked props.
            if (aCanMove) this.getPointVelocity(a, this._contactPoint, this._pointVelocityA, this._rA);
            else this._pointVelocityA.set(0, 0, 0);
            if (bCanMove) this.getPointVelocity(b, this._contactPoint, this._pointVelocityB, this._rB);
            else this._pointVelocityB.set(0, 0, 0);
            this._relativeVelocity.subVectors(this._pointVelocityA, this._pointVelocityB);
            this._tangent.copy(this._relativeVelocity).addScaledVector(this._normal, -this._relativeVelocity.dot(this._normal));
            const tangentSpeed = this._tangent.length();
            if (tangentSpeed > 0.015 && jn > 0) {
              this._tangent.multiplyScalar(1 / tangentSpeed);
              const tangentAngularMass = (aCanMove ? this.getAngularInverseMass(a, this._rA, this._tangent) : 0) +
                (bCanMove ? this.getAngularInverseMass(b, this._rB, this._tangent) : 0);
              const tangentMass = invTotal + tangentAngularMass;
              const frictionA = Number.isFinite(Number(ad.friction)) ? THREE.MathUtils.clamp(Number(ad.friction), 0, 1) : 0.68;
              const frictionB = Number.isFinite(Number(bd.friction)) ? THREE.MathUtils.clamp(Number(bd.friction), 0, 1) : 0.68;
              const friction = THREE.MathUtils.clamp(Math.sqrt(frictionA * frictionB), 0, 0.88);
              const jt = THREE.MathUtils.clamp(-tangentSpeed / Math.max(1e-6, tangentMass), -jn * friction, jn * friction);
              this._pointImpulse.copy(this._tangent).multiplyScalar(jt);
              if (aCanMove) this.applyPointImpulse(a, this._pointImpulse, this._rA, massA);
              if (bCanMove) {
                this._pointImpulse.negate();
                this.applyPointImpulse(b, this._pointImpulse, this._rB, massB);
              }
            }
          }
          a.updateMatrixWorld(true);
          b.updateMatrixWorld(true);
          aBox.setFromObject(a);
          bBox.setFromObject(b);
        }
      }
    }

    // Phase 3 — damping, settle detection and sleeping are applied only after
    // all contacts have been resolved, so no body sleeps midway through a stack.
    for (const obj of dynamic) {
      const d = obj.userData;
      if (!d?.physicsEnabled || d.frozen || d.held || d.ghost) continue;
      d.velocity ||= new THREE.Vector3();
      d.angularVelocity ||= new THREE.Vector3();
      const grounded = this.groundedBodies.has(obj);
      const rollingSphere=d.colliderShape==='sphere';
      d.velocity.multiplyScalar(Math.exp(-(grounded ? (rollingSphere ? .12 : .45) : 0.035) * step));
      if (grounded) {
        const groundLinearDamping=rollingSphere?.38:1.25;
        d.velocity.x *= Math.exp(-groundLinearDamping * step);
        d.velocity.z *= Math.exp(-groundLinearDamping * step);
      }
      this._upWorld.set(0, 1, 0).applyQuaternion(obj.quaternion);
      const tiltDamping = rollingSphere ? (grounded ? .10 : .08) : (grounded ? 2.1 : 0.12);
      d.angularVelocity.x *= Math.exp(-tiltDamping * step);
      d.angularVelocity.z *= Math.exp(-tiltDamping * step);
      d.angularVelocity.y *= Math.exp(-(rollingSphere ? (grounded ? .16 : .14) : (grounded ? 2.8 : 0.22)) * step);


      d.velocity.clampLength(0, this.maxLinearSpeed);
      d.angularVelocity.clampLength(0, rollingSphere ? 12 : this.maxAngularSpeed);
      if (Math.abs(d.velocity.x) < 0.012) d.velocity.x = 0;
      if (Math.abs(d.velocity.y) < 0.015) d.velocity.y = 0;
      if (Math.abs(d.velocity.z) < 0.012) d.velocity.z = 0;
      if (Math.abs(d.angularVelocity.x) < 0.008) d.angularVelocity.x = 0;
      if (Math.abs(d.angularVelocity.y) < 0.008) d.angularVelocity.y = 0;
      if (Math.abs(d.angularVelocity.z) < 0.008) d.angularVelocity.z = 0;

      const verticalSafe = Number.isFinite(obj.position.x + obj.position.y + obj.position.z) && obj.position.y >= -24;
      if (!verticalSafe) {
        obj.position.y = Math.max(0, Number.isFinite(obj.position.y) ? obj.position.y : 0);
        d.velocity.set(0, 0, 0);
        d.angularVelocity.set(0, 0, 0);
        d.sleeping = true;
      }
      const nearlyStill = d.velocity.lengthSq() < 0.0016 && d.angularVelocity.lengthSq() < 0.0004;
      if (grounded && nearlyStill) {
        d._stableTimer = (d._stableTimer || 0) + step;
        if (d._stableTimer > 0.65) {
          d.velocity.set(0, 0, 0);
          d.angularVelocity.set(0, 0, 0);
          d.sleeping = true;
        } else {
          d.sleeping = false;
        }
      } else {
        d._stableTimer = 0;
        d.sleeping = false;
      }
      obj.updateMatrixWorld(true);
    }
  }

  setSettings(settings) {
    this.settings = settings;
    if (Number.isFinite(Number(settings?.gravity))) this.setGravity(settings.gravity);
  }
}
