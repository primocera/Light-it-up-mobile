// Level layouts. Houses with `face: [x, z]` turn their front door toward that point.
// Coins are [x, y, z] (y≈1 = walk into them, higher = tap them). Spawn is [x, z, yaw]. Merchant is [x, z, rotY].

export const LEVELS = [
  {
    name: 'Maple Lane',
    subtitle: 'Light up 3 cottages',
    spawn: [0, 11, 0],
    merchant: [6, 8, -0.9],
    roads: [{ x: 0, z: 4.6, w: 40, l: 2.6 }],
    houses: [
      { name: 'Red Cottage', x: -7, z: -0.5, w: 4, d: 3.4, h: 2.5, color: 0xd9826a, face: [0, 14] },
      { name: 'Blue House', x: 0, z: -2.5, w: 4.6, d: 3.8, h: 2.9, color: 0x86a9d6, face: [0, 14] },
      { name: 'Mint Cottage', x: 7, z: -0.5, w: 3.6, d: 3.2, h: 2.4, color: 0xb9d68f, face: [0, 14] },
    ],
    trees: [[-11, -5, 1.2], [11, -5, 1.1], [-3.6, -7, 1.3], [4, -8, 1], [-12.5, 3, 0.9], [12.5, 3.5, 1], [-14, 9, 0.8]],
    lamps: [[-3.6, 3], [3.6, 3]],
    mounds: [[-9.5, 2.5, 0.8], [9.5, 2.4, 0.7], [2.5, 7.5, 1]],
    coins: [[-4.5, 1, 2.2], [4.5, 1, 2.2], [0, 1, 6.5], [-9.5, 1, 4.5], [9.5, 1, 4.5], [0, 5.2, -2.5], [-7, 4.5, -0.5], [-2, 1, 9], [2, 1, 9], [-12, 1, -1], [12, 1, -1], [0, 1, -6.5]],
  },
  {
    name: 'Hollyberry Row',
    subtitle: 'Light up 5 houses',
    spawn: [0, 10, 0],
    merchant: [-7.5, 8, 0.9],
    roads: [{ x: 0, z: 3.8, w: 46, l: 2.8 }],
    houses: [
      { name: 'Plum House', x: -12, z: 1.5, w: 3.6, d: 3.2, h: 2.4, color: 0xb48ccf, face: [0, 10] },
      { name: 'Peach Cottage', x: -6.4, z: -2.8, w: 4.2, d: 3.6, h: 2.7, color: 0xf0a882, face: [0, 10] },
      { name: 'Town Bakery', x: 0, z: -4.6, w: 5.2, d: 4, h: 3.2, color: 0xe6c27a, face: [0, 10], reward: 8 },
      { name: 'Sage House', x: 6.4, z: -2.8, w: 4.2, d: 3.6, h: 2.7, color: 0x9fc49a, face: [0, 10] },
      { name: 'Teal Cottage', x: 12, z: 1.5, w: 3.6, d: 3.2, h: 2.4, color: 0x7fc1c4, face: [0, 10] },
    ],
    trees: [[-9.5, -6, 1.2], [9.5, -6, 1.2], [-3.2, -9, 1.4], [3.4, -9.5, 1.3], [-15, -3, 1], [15, -3, 1], [-16, 8, 0.9]],
    lamps: [[-8, 2.2], [-2.5, 2], [2.5, 2], [8, 2.2]],
    mounds: [[-4, 7, 1], [5, 7.5, 0.8], [-14, 6, 0.9]],
    coins: [[-12, 4.2, 1.5], [12, 4.2, 1.5], [0, 5.6, -4.6], [-5, 1, 1.5], [5, 1, 1.5], [0, 1, 7], [-9, 1, 6], [9, 1, 6], [-3, 1, -9], [3, 1, -9], [-14, 1, -6], [14, 1, -6]],
  },
  {
    name: 'Town Square',
    subtitle: 'Light 4 houses and the Town Tree',
    spawn: [0, 15, 0],
    merchant: [-5, 13, 0.6],
    roads: [
      { x: 0, z: 0, w: 8, l: 8 },
      { x: 0, z: 0, w: 46, l: 2.4 },
      { x: 0, z: 0, w: 2.4, l: 46 },
    ],
    bigTree: { x: 0, z: 0, H: 7.5, R: 2.6 },
    houses: [
      { name: 'Corner Inn', x: -9, z: -8, w: 4.8, d: 3.8, h: 3.1, color: 0xc98a6a, face: [0, 0], reward: 8 },
      { name: 'Post Office', x: 9, z: -8, w: 4.4, d: 3.6, h: 2.9, color: 0x8fa9d9, face: [0, 0] },
      { name: 'Toy Shop', x: -9, z: 8, w: 4, d: 3.4, h: 2.6, color: 0xe3a1b5, face: [0, 0] },
      { name: 'Cocoa Café', x: 9, z: 8, w: 4, d: 3.4, h: 2.6, color: 0xd6b48a, face: [0, 0] },
    ],
    trees: [[-15, -2, 1.2], [15, 2, 1.2], [-3, -14, 1.3], [3, 14, 1.1], [-14, 13, 1], [14, -13, 1]],
    lamps: [[-4.6, -4.6], [4.6, -4.6], [-4.6, 4.6], [4.6, 4.6]],
    mounds: [[-6, 2.5, 0.7], [6, -2.5, 0.7]],
    coins: [[0, 9.6, 0], [-9, 5.6, -8], [9, 5.4, -8], [-6, 1, 0], [6, 1, 0], [0, 1, 6], [0, 1, -6], [-12, 1, 3], [12, 1, -3], [-9, 1, -2], [9, 1, 2], [0, 1, 12], [0, 1, -12]],
  },
];
