// Pure coordinate constraint for copy-placement modes. Mutates and returns desired.
export function constrainDuplicatePosition(desired, source, axis = 'free') {
  switch (axis) {
    case 'x': desired.y = source.y; desired.z = source.z; break;
    case 'y': desired.x = source.x; desired.z = source.z; break;
    case 'z': desired.x = source.x; desired.y = source.y; break;
    case 'xy': desired.z = source.z; break;
    case 'xz': desired.y = source.y; break;
    case 'yz': desired.x = source.x; break;
    default: break;
  }
  return desired;
}
