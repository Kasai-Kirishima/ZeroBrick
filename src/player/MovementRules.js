// Shared, deterministic movement rules used by PlayerController and input tests.
export function resolveMovementState(move={}, stamina=100, speeds={walk:5.2,run:8.1,crouch:2.5}){
  const hasMoveInput=Math.abs(Number(move.x)||0)+Math.abs(Number(move.z)||0)>.04;
  const crouching=!!move.crouch;
  const sprinting=!!move.sprint&&!crouching&&hasMoveInput&&stamina>.1;
  return {
    sprinting,
    speed:crouching?speeds.crouch:(sprinting?speeds.run:speeds.walk)
  };
}

export function advanceStamina(stamina,maxStamina,sprinting,dt,drain=30,regen=22){
  const current=Math.max(0,Math.min(maxStamina,Number(stamina)||0));
  const step=Math.max(0,Number(dt)||0);
  return sprinting?Math.max(0,current-drain*step):Math.min(maxStamina,current+regen*step);
}
