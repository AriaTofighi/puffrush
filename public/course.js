// Metres. Heading zero looks along -Z. Both physics and the court use this surface.
const { abs, min, max, hypot } = Math;
export const curve = (x) => {
  x = min(1, max(0, x));
  return x * x * (3 - 2 * x);
};
export function floorY(x, z) {
  x = abs(x);
  z = abs(z);
  const hill = 2.25 * curve((6.3 - hypot(x, z)) / 4.15);
  const bank = 1.09 * curve((3.15 - min(27 - x, 18 - z)) / 3.15);
  const ridge = 2.08 * curve((4.5 - abs(x - 14.5)) / 3.7) * curve((12.6 - z) / 5.4);
  const ramp = 1.54 * curve((5.6 - x) / 4.5) * curve((4 - abs(z - 13)) / 3.6);
  return hill + max(bank, ridge, ramp);
}
export const pads = [
  [-14.5, -8.75],
  [14.5, -8.75],
  [-14.5, 8.75],
  [14.5, 8.75],
  [0, -13],
  [0, 13],
];
export function onPad(x, z) {
  for (const [px, pz] of pads) if ((x - px) ** 2 + (z - pz) ** 2 < 1.54 ** 2) return true;
  return false;
}
