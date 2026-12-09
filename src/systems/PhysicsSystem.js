import * as THREE from 'three';

// Bounded fixed-step prop physics. Collision response is deliberately inelastic:
// contact removes inward velocity rather than adding energy. Model mass properties
// are supplied by WorldManager from every mesh part, not a single root point.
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
    this.dynamicScratch = [];
    this.boxLookup = new Map();
    this.gridLookup = new Map();
    this.candidateScratch = new Set();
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

  applyTorque(obj, torque, scale = 1) {
    const d = obj.userData;
    const inertia = d.inertiaLocal;
    if (!inertia) return;
    this._qInv.copy(obj.quaternion).invert();
    this._localTorque.copy(torque).applyQuaternion(this._qInv);
    this._localDelta.set(
      this._localTorque.x / Math.max(0.12, inertia.x),
      this._localTorque.y / Math.max(0.12, inertia.y),
      this._localTorque.z / Math.max(0.12, inertia.z)
    ).multiplyScalar(scale).applyQuaternion(obj.quaternion);
    d.angularVelocity.add(this._localDelta).clampLength(0, this.maxAngularSpeed);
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
    const dynamic = this.dynamicScratch;dynamic.length=0;
    const boxes = this.boxLookup;boxes.clear();
    const grid = this.gridLookup;grid.clear();
    const cell = n => Math.floor(n / this.cellSize);
    const key = (x, z) => `${x},${z}`;
    let poolIndex = 0;

    // Build one broadphase snapshot for this fixed step. It is refreshed again
    // for moving neighbours immediately before narrow-phase intersection.
    for (const obj of props) {
      const d = obj.userData;
      if (!d || d.ghost || d.held) continue;
      const box = this.getBox(obj, poolIndex++);
      boxes.set(obj, box);
      if (d.physicsEnabled && !d.frozen && !d.sleeping) dynamic.push(obj);
      // Insert a swept horizontal AABB. A prop can cross a grid-cell boundary
      // during this step; padding prevents fast-moving bodies from disappearing
      // from the candidate set before the narrow-phase collision test.
      const speed = d.velocity?.length?.() || 0;
      const spin = d.angularVelocity?.length?.() || 0;
      const radius = Math.max(box.getSize(this._otherCenter).length() * .5, .25);
      const sweep = Math.min(1.0, .06 + speed * step + spin * radius * step);
      const minX = cell(box.min.x - sweep), maxX = cell(box.max.x + sweep);
      const minZ = cell(box.min.z - sweep), maxZ = cell(box.max.z + sweep);
      for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
        const bucketKey = key(x, z);
        let bucket = grid.get(bucketKey);
        if (!bucket) grid.set(bucketKey, bucket = []);
        bucket.push(obj);
      }
    }
    if (!dynamic.length) { this.hasAwakeDynamic = false; return; }

    const worldHalf = this.world.worldHalf;
    for (const obj of dynamic) {
      const d = obj.userData;
      if (!d.physicsEnabled || d.frozen || d.held || d.ghost || d.sleeping) continue;
      let box = boxes.get(obj);
      if (!box) continue;
      if (!(d.velocity instanceof THREE.Vector3)) d.velocity = new THREE.Vector3();
      if (!(d.angularVelocity instanceof THREE.Vector3)) d.angularVelocity = new THREE.Vector3();
      const mass = THREE.MathUtils.clamp(Number(d.mass) || 10, 0.1, 500);
      d._stepStartPosition ||= new THREE.Vector3();d._stepStartPosition.copy(obj.position);
      d._stepStartBox ||= new THREE.Box3();d._stepStartBox.copy(box);
      d.velocity.clampLength(0, this.maxLinearSpeed);
      d.angularVelocity.clampLength(0, this.maxAngularSpeed);

      d.velocity.y -= this.gravity * step;
      obj.position.addScaledVector(d.velocity, step);

      // Angular velocity represents a world-space axis. It is tightly bounded;
      // ground friction quickly kills yaw spin so chairs cannot rotate forever.
      const angularSpeed = d.angularVelocity.length();
      if (angularSpeed > 1e-5) {
        this._axis.copy(d.angularVelocity).multiplyScalar(1 / angularSpeed);
        this._rotationStep.setFromAxisAngle(this._axis, angularSpeed * step);
        obj.quaternion.premultiply(this._rotationStep);
      }
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);

      let grounded = false;
      if (!d.allowUnderGround && box.min.y < 0) {
        obj.position.y -= box.min.y;
        if (d.velocity.y < 0) {
          const bounce=THREE.MathUtils.clamp(Number(d.restitution)||0,0,.88);
          const impactSpeed=-d.velocity.y;
          d.velocity.y=impactSpeed>.48&&bounce>.02?impactSpeed*bounce:0;
          grounded=d.velocity.y<=.001;
        }
        d.velocity.x *= Math.exp(-5.5 * step);
        d.velocity.z *= Math.exp(-5.5 * step);
        d.angularVelocity.x *= Math.exp(-5.2 * step);
        d.angularVelocity.y *= Math.exp(-14.0 * step);
        d.angularVelocity.z *= Math.exp(-5.2 * step);
        grounded = d.velocity.y <= .001;
        obj.updateMatrixWorld(true);
        box.setFromObject(obj);
      }

      // Hard world envelope prevents impulse accumulation from ever sending
      // a prop into orbit or beyond the playable arena.
      if (box.min.x < -worldHalf) { obj.position.x += -worldHalf - box.min.x; d.velocity.x = Math.max(0, d.velocity.x) * 0.02; }
      if (box.max.x > worldHalf) { obj.position.x -= box.max.x - worldHalf; d.velocity.x = Math.min(0, d.velocity.x) * 0.02; }
      if (box.min.z < -worldHalf) { obj.position.z += -worldHalf - box.min.z; d.velocity.z = Math.max(0, d.velocity.z) * 0.02; }
      if (box.max.z > worldHalf) { obj.position.z -= box.max.z - worldHalf; d.velocity.z = Math.min(0, d.velocity.z) * 0.02; }
      if (obj.position.y > this.maxWorldHeight) {
        obj.position.y = this.maxWorldHeight;
        d.velocity.y = Math.min(0, d.velocity.y) * 0.08;
        d.velocity.x *= 0.35;d.velocity.z *= 0.35;
        d.angularVelocity.multiplyScalar(0.2);
      }
      obj.updateMatrixWorld(true);
      box.setFromObject(obj);

      const candidates = this.candidateScratch;candidates.clear();
      const querySpeed = d.velocity.length();
      const querySpin = d.angularVelocity.length();
      const queryRadius = Math.max(box.getSize(this._otherCenter).length() * .5, .25);
      const querySweep = Math.min(1.0, .06 + querySpeed * step + querySpin * queryRadius * step);
      const minX = cell(box.min.x - querySweep), maxX = cell(box.max.x + querySweep);
      const minZ = cell(box.min.z - querySweep), maxZ = cell(box.max.z + querySweep);
      for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
        for (const other of (grid.get(key(x, z)) || [])) if (other !== obj) candidates.add(other);
      }

      // Final-position AABB overlap misses very fast objects that crossed a
      // thin collider in one step. Search the swept path for the earliest hit.
      let sweptContact=null;
      const startPosition=d._stepStartPosition;
      const displacement=this._sweepDisplacement.subVectors(obj.position,startPosition);
      if(displacement.lengthSq()>.0004){
        const startBox=d._stepStartBox;
        for(const other of candidates){
          const od=other.userData;if(!od||od.ghost||od.held)continue;
          const otherBox=boxes.get(other);if(!otherBox)continue;
          const startsOverlapped=startBox.min.x<otherBox.max.x-1e-6&&startBox.max.x>otherBox.min.x+1e-6&&startBox.min.y<otherBox.max.y-1e-6&&startBox.max.y>otherBox.min.y+1e-6&&startBox.min.z<otherBox.max.z-1e-6&&startBox.max.z>otherBox.min.z+1e-6;
          if(startsOverlapped)continue;
          if(box.intersectsBox(otherBox))continue;
          const hit=this.sweepAABB(startBox,displacement,otherBox);
          if(hit&&(!sweptContact||hit.time<sweptContact.hit.time))sweptContact={other,hit};
        }
        if(sweptContact){
          const safeTime=Math.max(0,sweptContact.hit.time-.0015);
          obj.position.copy(startPosition).addScaledVector(displacement,safeTime);
          obj.updateMatrixWorld(true);box.setFromObject(obj);
        }
      }

      let contactCount = 0;
      for (const other of candidates) {
        if (contactCount >= 48) break;
        const od = other.userData;
        if (!od || od.ghost || od.held) continue;
        let otherBox = boxes.get(other);
        if (!otherBox) continue;
        if (od.physicsEnabled && !od.frozen) {
          other.updateMatrixWorld(true);
          otherBox.setFromObject(other);
        }
        const isSwept=sweptContact?.other===other;
        if (!box.intersectsBox(otherBox) && !isSwept) continue;

        const px = Math.min(box.max.x - otherBox.min.x, otherBox.max.x - box.min.x);
        const py = Math.min(box.max.y - otherBox.min.y, otherBox.max.y - box.min.y);
        const pz = Math.min(box.max.z - otherBox.min.z, otherBox.max.z - box.min.z);
        if (!isSwept && (px <= 0 || py <= 0 || pz <= 0)) continue;

        const otherCanMove = !!od.physicsEnabled && !od.frozen && !od.held;
        // A contact is an external interaction: wake a sleeping dynamic body
        // before applying impulses, otherwise its new velocity would never be integrated.
        if (otherCanMove && od.sleeping) { od.sleeping = false; od._stableTimer = 0; }
        const otherMass = otherCanMove ? THREE.MathUtils.clamp(Number(od.mass) || 10, 0.1, 500) : Infinity;
        const invA = 1 / mass;
        const invB = otherCanMove ? 1 / otherMass : 0;
        const invTotal = invA + invB;
        const centerA = box.getCenter(this._contact);
        const centerB = otherBox.getCenter(this._otherCenter);
        let axis = isSwept?sweptContact.hit.axis:'y';
        if(!isSwept){if (px < py && px <= pz) axis = 'x';else if (pz < py && pz < px) axis = 'z';}
        const sign = isSwept?sweptContact.hit.sign:(Math.sign(centerA[axis] - centerB[axis]) || 1);
        const penetration = isSwept?0:(axis === 'x' ? px : axis === 'y' ? py : pz);
        const correction = isSwept?0:Math.max(0, penetration - 0.008) * 0.72;
        if (correction > 0) {
          obj.position[axis] += sign * correction * (invA / invTotal);
          if (otherCanMove) {
            other.position[axis] -= sign * correction * (invB / invTotal);
            od.sleeping = false;
            od._stableTimer = 0;
            other.updateMatrixWorld(true);
            otherBox.setFromObject(other);
            other.updateMatrixWorld(true);
            otherBox.setFromObject(other);
          }
        }

        const otherVelocity = od.velocity instanceof THREE.Vector3 ? od.velocity[axis] : 0;
        const relative = (d.velocity[axis] - otherVelocity) * sign;
        // Restitution is limited per body and capped; Coulomb friction is
        // bounded by the normal impulse, so tangential
        // velocity is reduced without multiplying an entire body's speed.
        if (relative < 0) {
          const restitution=THREE.MathUtils.clamp(Math.max(Number(d.restitution)||0,Number(od.restitution)||0),0,.88);
          const normalImpulse = -(1+restitution) * relative / invTotal;
          const signedNormalImpulse = sign * normalImpulse;
          d.velocity[axis] += signedNormalImpulse * invA;
          if (otherCanMove) {
            od.velocity ||= new THREE.Vector3();
            od.velocity[axis] -= signedNormalImpulse * invB;
          }
          const tangentAxes = axis === 'x' ? ['y','z'] : axis === 'y' ? ['x','z'] : ['x','y'];
          const frictionA = Number.isFinite(Number(d.friction)) ? THREE.MathUtils.clamp(Number(d.friction), 0, 1) : .68;
          const frictionB = Number.isFinite(Number(od.friction)) ? THREE.MathUtils.clamp(Number(od.friction), 0, 1) : .68;
          const friction = THREE.MathUtils.clamp(Math.sqrt(frictionA * frictionB), 0, .92);
          const maxFrictionImpulse = normalImpulse * friction;
          for (const tangent of tangentAxes) {
            const otherTangent = od.velocity instanceof THREE.Vector3 ? od.velocity[tangent] : 0;
            const tangentRelative = d.velocity[tangent] - otherTangent;
            const tangentImpulse = THREE.MathUtils.clamp(-tangentRelative / invTotal, -maxFrictionImpulse, maxFrictionImpulse);
            d.velocity[tangent] += tangentImpulse * invA;
            if (otherCanMove) od.velocity[tangent] -= tangentImpulse * invB;
          }
          // Off-centre contact applies a small torque at the overlap point. The
          // reduced factor avoids the artificial spinning caused by AABB contacts.
          if(isSwept){
            this._contactPoint.copy(centerA);
            this._contactPoint[axis]=sign<0?otherBox.min[axis]:otherBox.max[axis];
            const otherAxes=axis==='x'?['y','z']:axis==='y'?['x','z']:['x','y'];
            for(const name of otherAxes)this._contactPoint[name]=THREE.MathUtils.clamp(this._contactPoint[name],otherBox.min[name],otherBox.max[name]);
          }else{
            const overlapMinX=Math.max(box.min.x,otherBox.min.x),overlapMaxX=Math.min(box.max.x,otherBox.max.x);
            const overlapMinY=Math.max(box.min.y,otherBox.min.y),overlapMaxY=Math.min(box.max.y,otherBox.max.y);
            const overlapMinZ=Math.max(box.min.z,otherBox.min.z),overlapMaxZ=Math.min(box.max.z,otherBox.max.z);
            this._contactPoint.set((overlapMinX+overlapMaxX)*.5,
              axis==='y'?(sign>0?overlapMinY:overlapMaxY):(overlapMinY+overlapMaxY)*.5,
              (overlapMinZ+overlapMaxZ)*.5);
          }
          this._impulse.set(0,0,0);this._impulse[axis]=signedNormalImpulse;
          if(d.centerOfMassLocal){this._comWorld.copy(d.centerOfMassLocal).applyMatrix4(obj.matrixWorld);}else this._comWorld.copy(obj.position);
          this._lever.subVectors(this._contactPoint,this._comWorld);
          this._worldTorque.crossVectors(this._lever,this._impulse);
          this.applyTorque(obj,this._worldTorque,.20);
          if(otherCanMove){
            if(od.centerOfMassLocal)this._otherComWorld.copy(od.centerOfMassLocal).applyMatrix4(other.matrixWorld);else this._otherComWorld.copy(other.position);
            this._otherLever.subVectors(this._contactPoint,this._otherComWorld);
            this._otherImpulse.copy(this._impulse).negate();
            this._worldTorque.crossVectors(this._otherLever,this._otherImpulse);
            this.applyTorque(other,this._worldTorque,.20);
          }
        }
        if (axis === 'y' && sign > 0 && d.velocity.y <= .02) grounded = true;
        if (otherCanMove && od.velocity instanceof THREE.Vector3) od.velocity.clampLength(0, this.maxLinearSpeed);
        contactCount++;
        obj.updateMatrixWorld(true);
        box.setFromObject(obj);
      }

      // Restore stable resting contact; no bounce and no synthetic yaw torque.
      d.velocity.multiplyScalar(Math.exp(-(grounded ? 2.2 : 0.18) * step));
      if (grounded) { d.velocity.x *= Math.exp(-5.8 * step); d.velocity.z *= Math.exp(-5.8 * step); }
      this._upWorld.set(0,1,0).applyQuaternion(obj.quaternion);
      const lean=Math.hypot(this._upWorld.x,this._upWorld.z);
      const unstableUpright=!!d.unstableStanding&&this._upWorld.y>.14&&lean<.94;
      const tiltDamping=grounded?(unstableUpright?.48:7.2):1.25;
      d.angularVelocity.x *= Math.exp(-tiltDamping * step);
      d.angularVelocity.y *= Math.exp(-(grounded ? 18.0 : 3.2) * step);
      d.angularVelocity.z *= Math.exp(-tiltDamping * step);
      if (grounded && unstableUpright && this.gravity>.05) {
        // Keep tall panels from sleeping while balanced on an edge. Gravity
        // continuously increases their existing lean until the centre of mass
        // passes the support edge; lying panels then settle normally.
        const tipAccel=Math.min(2.4,this.gravity*.24);
        d.angularVelocity.x+=this._upWorld.z*tipAccel*step;
        d.angularVelocity.z-=this._upWorld.x*tipAccel*step;
        d._stableTimer=0;
        d.sleeping=false;
      }
      d.velocity.clampLength(0, this.maxLinearSpeed);
      d.angularVelocity.clampLength(0, this.maxAngularSpeed);
      if (Math.abs(d.velocity.x) < 0.02) d.velocity.x = 0;
      if (Math.abs(d.velocity.y) < 0.025) d.velocity.y = 0;
      if (Math.abs(d.velocity.z) < 0.02) d.velocity.z = 0;
      if (Math.abs(d.angularVelocity.x) < 0.012) d.angularVelocity.x = 0;
      if (Math.abs(d.angularVelocity.y) < 0.012) d.angularVelocity.y = 0;
      if (Math.abs(d.angularVelocity.z) < 0.012) d.angularVelocity.z = 0;

      const verticalSafe = Number.isFinite(obj.position.x + obj.position.y + obj.position.z) && obj.position.y >= -24;
      if (!verticalSafe) {
        obj.position.y = Math.max(0, Number.isFinite(obj.position.y) ? obj.position.y : 0);
        d.velocity.set(0, 0, 0);
        d.angularVelocity.set(0, 0, 0);
        d.sleeping = true;
      }
      const nearlyStill = d.velocity.lengthSq() < 0.0025 && d.angularVelocity.lengthSq() < 0.0009;
      if (grounded && nearlyStill && !unstableUpright) {
        d._stableTimer = (d._stableTimer || 0) + step;
        if (d._stableTimer > 0.45) {
          d.velocity.set(0, 0, 0);
          d.angularVelocity.set(0, 0, 0);
          d.sleeping = true;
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
