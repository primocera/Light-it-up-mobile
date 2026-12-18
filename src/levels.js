// Town layouts: snowy cabins in the woods, all dark until you light them.
// Houses with `face: [x, z]` turn their front door toward that point.
// Coins are [x, y, z] (y≈1 = walk into them, higher = tap them). Spawn is [x, z, yaw].
// Merchant is [x, z, rotY]. Rocks [x, z, size], fences [x1, z1, x2, z2], bareTrees [x, z, size].
// `goal` is the town-wide cheer (0..1) needed to unlock the next town on the map.

/** The whole map is one town; each level is one of its neighbourhoods. */
export const TOWN_NAME = 'Bellflower';

const RAW_LEVELS = [
  {
    name: 'Pinewood Hollow',
    zone: 'hollow',
    subtitle: 'Light up the 5 cabins in the hollow',
    goal: 0.68,
    spawn: [0, 12, 0],
    // Chapter 1 has no shop: Old Pip walks you through the basics.
    guide: [2.6, 9.6],
    roads: [{ x: 0, z: 4.2, w: 44, l: 3.2 }],
    // Deep drifts only the ratrak can plow, snowing in a little coin stash behind Pine Lodge.
    drifts: [[-1.6, -21, 1.6], [1.6, -21, 1.6], [0, -23.2, 1.6], [-2.4, -18.6, 1.3], [2.4, -18.6, 1.3]],
    houses: [
      { name: 'Birch Cabin', x: -10.5, z: -2, w: 7, d: 5, h: 3.0, color: 0x8c7f86, face: [0, 9] },
      { name: 'Pine Lodge', garage: -1, stories: 2, porch: false, x: 1, z: -7.5, w: 8.5, d: 5.6, h: 3.3, color: 0x7f7a8c, face: [0, 9], reward: 8 },
      { name: 'Fox Cabin', x: 11.5, z: -1.5, w: 6.6, d: 5, h: 2.9, color: 0x8f8070, face: [0, 9] },
      { name: 'Maple Cabin', garage: 1, stories: 2, x: -8, z: 13.5, w: 6.5, d: 5, h: 3.0, color: 0x86808c, face: [-8, 4] },
      { name: 'Hare Cottage', x: 14, z: 13, w: 6, d: 4.6, h: 2.9, color: 0x8a7c78, face: [14, 4] },
    ],
    // Trampolines throw you high enough to land on the roofs.
    trampolines: [['Birch Cabin', -1], ['Hare Cottage', 1]],
    cars: [[-15, 4.3, 0, 0], [16.5, 4.1, Math.PI, 1]],
    trees: [[-17, -9, 1.3], [16.5, -10, 1.25], [-6, -15.5, 1.45], [9, -16, 1.2], [-18, 7, 1.1], [18, 8, 1.05], [-2.5, 18, 1.0], [-3.5, -1.5, 0.75]],
    bareTrees: [[-17, 14, 1.0], [13, -13, 1.1]],
    lamps: [[-4.5, 2.2], [4.5, 2.2], [-12, 6.6], [12, 6.6]],
    // Small + big boulder pairs by the cabins: hop up to reach the eaves.
    rocks: [[-2.6, 8.8, 1.1], [4.5, 15, 0.9], [-15, 10.5, 1.4], [20, 14, 1.1], [5.5, 1.8, 0.7], [-6.6, 1.9, 0.6], [-5.4, 0.4, 1.05], [6.0, -1.3, 0.6], [4.6, -2.4, 1.05], [7.8, 1.0, 1.0]],
    fences: [[-20, 6.2, -14.5, 6.4], [15, 6.4, 20.5, 6.2]],
    mounds: [[-9, 7.5, 1], [11, 8, 0.8], [0, 18, 1.4]],
    coins: [[0, 1, -20.6], [-0.6, 1, -21.4], [0.6, 1, -21.4], [-10.5, 6.6, -2], [1, 7.4, -7.5], [11.5, 6.4, -1.5], [-5, 1, 4], [5, 1, 4], [0, 1, 7], [-12, 1, 5.5], [12, 1, 5.5], [-3, 1, -2.5], [6, 1, -3], [-16, 1, -2], [16, 1, -4]],
  },
  {
    name: 'Frostbrook Lane',
    zone: 'brook', // frozen brook, wooden bridge, skating pond
    subtitle: 'Light up the 6 cabins along the lane',
    goal: 0.7,
    spawn: [-19, 0, -Math.PI / 2],
    // Hazel the shopkeeper sells lights from the porch of her house.
    shopHouse: 'Brook House',
    roads: [{ x: 0, z: 0, w: 48, l: 3.4 }],
    houses: [
      { name: 'Miller Cabin', x: -9, z: -7.5, w: 7, d: 5, h: 3.0, color: 0x857d8c, face: [-9, 0] },
      { name: 'Brook House', stories: 2, x: 5, z: -8, w: 8, d: 5.4, h: 3.2, color: 0x8a7f74, face: [5, 0] },
      { name: 'Snowdrop Cabin', x: -6, z: 7.5, w: 6.5, d: 5, h: 2.9, color: 0x7d8090, face: [-6, 0] },
      { name: 'Otter Lodge', stories: 2, porch: false, x: 9.5, z: 7.5, w: 7.4, d: 5.2, h: 3.1, color: 0x8d8478, face: [9.5, 0], reward: 8 },
      { name: 'Heron House', garage: -1, stories: 2, x: 17, z: -8, w: 6.5, d: 5, h: 3.0, color: 0x80828e, face: [17, 0] },
      { name: 'Pike Cabin', x: -17, z: 8, w: 6, d: 4.6, h: 2.9, color: 0x8c8274, face: [-17, 0] },
    ],
    // Trampolines throw you high enough to land on the roofs.
    trampolines: [['Miller Cabin', 1], ['Otter Lodge', 1]],
    cars: [[5.5, 0.85, 0, 2], [13, -0.9, Math.PI, 3]],
    trees: [[-18, -10, 1.2], [21, -13.5, 1.3], [-6.8, -15.5, 1.4], [17, 13, 1.1], [-18, 13.5, 1.2], [-2, -5, 0.8], [3.2, 5, 0.75]],
    bareTrees: [[-13, 13, 1.0], [11.5, -3.6, 0.9]],
    lamps: [[-12, 2.3], [-2, 2.3], [8, 2.3], [16, 2.3]],
    rocks: [[-22, 3.5, 1.2], [22.6, -2.4, 1.2], [-4, -16, 1.1], [14.5, 3.2, 0.7], [-5, -3.4, 1.0], [-3.9, -2.6, 0.6], [3.8, 3.6, 1.0], [4.9, 2.7, 0.6]],
    fences: [[-17, 3.4, -13.5, 3.4], [13, -3.2, 20, -3.2]],
    mounds: [[-12, 5, 0.9], [13, -5, 0.8], [3, 3.5, 0.6]],
    coins: [[-9, 6.5, -7.5], [5, 6.9, -8], [-6, 6.3, 7.5], [9.5, 6.6, 7.5], [-14, 1, 0], [-6, 1, 0], [2, 1, 0], [10, 1, 0], [18, 1, 0], [-2, 1, -3], [3, 1, 3], [0, 1, -12]],
  },
  {
    name: 'Snowberry Ridge',
    zone: 'ridge', // steep chalets, snowmobile
    subtitle: 'Light up the 7 cabins around the ridge',
    goal: 0.72,
    spawn: [0, 13, 0],
    shopHouse: 'Wren Cabin',
    roads: [
      { x: 0, z: -3, w: 12, l: 12 },
      { x: 0, z: 9, w: 3, l: 14 },
    ],
    houses: [
      { name: 'Holly Cabin', style: 'chalet', x: -11.5, z: -3, w: 6, d: 4.6, h: 2.9, color: 0x8c7d80, face: [0, -3] },
      { name: 'Larch Cabin', style: 'chalet', x: -8.1, z: -11.1, w: 6, d: 4.6, h: 3.0, color: 0x7f8090, face: [0, -3] },
      { name: 'Ridge Lodge', stories: 2, porch: false, x: 0, z: -14.8, w: 8.5, d: 5.4, h: 3.4, color: 0x82786e, face: [0, -3], reward: 8 },
      { name: 'Juniper Cabin', style: 'chalet', x: 8.1, z: -11.1, w: 6, d: 4.6, h: 3.0, color: 0x88807a, face: [0, -3] },
      { name: 'Wren Cabin', style: 'chalet', x: 11.5, z: -3, w: 6, d: 4.6, h: 2.9, color: 0x7c7f8c, face: [0, -3] },
      { name: 'Aspen Cabin', style: 'chalet', x: -10, z: 11.5, w: 6, d: 4.6, h: 2.9, color: 0x8a7f86, face: [0, 11.5] },
      { name: 'Fern Cottage', garage: 1, stories: 2, porch: false, x: 12, z: 13, w: 6, d: 4.6, h: 2.9, color: 0x7f868a, face: [0, 13] },
    ],
    // Trampolines throw you high enough to land on the roofs.
    trampolines: [['Holly Cabin', -1], ['Wren Cabin', 1]],
    cars: [[0, 7.5, Math.PI / 2, 4], [-2.5, -0.5, 0, 5]],
    trees: [[-4.5, -9, 1.0], [4.5, -9, 1.0], [-15, -12, 1.4], [15, -12, 1.4], [-6, 5.5, 0.9], [-16, 4, 1.2], [16.5, 5, 1.1], [0, -21, 1.5]],
    bareTrees: [[-15.5, 16, 1.0], [17, 17, 0.9]],
    lamps: [[-5, 2.4], [5, 2.4], [-2.3, 11], [2.3, 15]],
    rocks: [[-9, 3.5, 1.1], [9.5, 3, 1.0], [-4, 16.5, 1.2], [17, -1, 1.3], [-17, -1, 1.3], [-6.8, 0.6, 1.0], [-6.2, 1.8, 0.6], [6.8, -0.2, 1.0], [7.4, 1.0, 0.6]],
    fences: [[-3.5, 4, -3.5, 15], [3.5, 15, 3.5, 13]],
    mounds: [[-8, 10, 1], [10, 6.5, 0.7]],
    coins: [[0, 7.4, -14.8], [-11.5, 6, -3], [11.5, 6, -3], [-3, 1, -3], [3, 1, -3], [0, 1, 4], [-6, 1, -6.5], [6, 1, -6.5], [0, 1, -9], [-1.5, 1, 11], [1.5, 1, 11], [-14, 1, 1], [14, 1, 1]],
  },
  {
    name: 'Old Mill Square',
    zone: 'plaza', // the town centre: plaza + two shopping streets lined with townhouses
    spread: 1, // the town centre: buildings close together with snowy gaps
    stallRing: 11,
    plazaR: 14.5,
    penguin: [3.9, 2.4], // right beside the tree, facing the lane in
    penguinFace: 0,
    shopHouse: 'Toy Shop',
    subtitle: 'The town centre! Light up the shops along the high street',
    goal: 0.62,
    spawn: [0, 26, 0],
    forestInner: 56,
    roads: [
      { x: 0, z: 0, w: 92, l: 8 },
      { x: 0, z: 17, w: 6.5, l: 30 }, // the lane in from the south; the square's north side is the hero row
      { x: -32.5, z: -27, w: 3.6, l: 23 }, // a narrow cobbled alley between the shops, running north
    ],
    bigTree: { name: 'Town Tree', x: 0, z: 0, H: 6, R: 2.0, planter: true },
    cobbles: false, // snowy square, like the PC game's
    houses: [
      // Narrow alley off the high street (between Toy Shop and Book Nook), houses close on both sides.
      { name: 'Alley Cottage', style: 'town', shop: false, shutter: 0x3a2a4a, x: -38.6, z: -23, w: 5.6, d: 6, h: 3.0, color: 0xd88a5a, face: [-32.5, -23] },
      { name: 'Lantern House', style: 'town', shop: false, shutter: 0x2f4a3a, x: -38.6, z: -30.5, w: 5.6, d: 6, h: 3.4, color: 0x8aa07a, face: [-32.5, -30.5] },
      { name: 'Clockwork Corner', style: 'town', shop: false, shutter: 0x2f3f6a, x: -26.4, z: -23, w: 5.6, d: 6, h: 3.4, color: 0xe8dcc0, face: [-32.5, -23] },
      { name: 'Little Bookbinder', style: 'town', shop: false, shutter: 0x6a2a2a, x: -26.4, z: -30.5, w: 5.6, d: 6, h: 3.0, color: 0x5a7ab0, face: [-32.5, -30.5] },
      // The three buildings facing the Town Tree (like the PC game's square).
      { name: 'Holly House', style: 'town', shop: false, shutter: 0x2f3f2a, x: -10.5, z: -22, w: 6.4, d: 7, h: 3.0, color: 0xc8706a, face: [-10.5, 0] },
      { name: 'Grocery', style: 'town', shop: true, awning: 0xc8303c, shutter: 0x2f5a3a, x: 0, z: -22.4, w: 7, d: 7, h: 3.4, color: 0xe6c46a, face: [0, 0], reward: 8 },
      { name: 'Mercantile', style: 'shop', stories: 2, porch: false, awning: 0x2f7a5a, x: 11, z: -22, w: 8.6, d: 7, h: 3.0, color: 0xa8483a, face: [11, 0], reward: 8 },
      { name: 'Bakery', style: 'town', shop: true, awning: 0xc8303c, shutter: 0x2f4a3a, x: -16, z: -11.5, w: 6.4, d: 7, h: 3.0, color: 0xe0b860, face: [-16, 0] },
      { name: 'Hat Shop', style: 'town', shop: false, awning: 0x2f7a5a, shutter: 0x2f4a3a, x: -16, z: 11.5, w: 6.4, d: 7, h: 3.0, color: 0xc8584a, face: [-16, 0] },
      { name: 'Cocoa Café', style: 'town', shop: false, awning: 0x2f5aa8, shutter: 0x2f4a3a, x: 16, z: -11.5, w: 6.4, d: 7, h: 3.5, color: 0x4f8f8a, face: [16, 0] },
      { name: 'Tailor', style: 'town', shop: true, awning: 0xd88a2a, shutter: 0x2f4a3a, x: 16, z: 11.5, w: 6.4, d: 7, h: 3.0, color: 0xe8dcc0, face: [16, 0] },
      { name: 'Toy Shop', style: 'town', shop: false, awning: 0x8a4a2a, shutter: 0x2f4a3a, x: -27, z: -11.5, w: 6.4, d: 7, h: 3.0, color: 0x8aa07a, face: [-27, 0] },
      { name: 'Corner Inn', style: 'town', shop: true, awning: 0x6a3a8a, shutter: 0x2f4a3a, x: -27, z: 11.5, w: 6.4, d: 7, h: 3.5, color: 0x5a7ab0, face: [-27, 0] },
      { name: 'Post Office', style: 'shop', awning: 0xc8303c, x: 27, z: -11.5, w: 6.4, d: 7, h: 5.4, color: 0xd88a5a, face: [27, 0] },
      { name: 'Candle Corner', style: 'town', shop: false, awning: 0x2f7a5a, shutter: 0x2f4a3a, x: 27, z: 11.5, w: 6.4, d: 7, h: 3.0, color: 0xb8483a, face: [27, 0] },
      { name: 'Book Nook', style: 'shop', awning: 0x2f5aa8, x: -38, z: -11.5, w: 6.4, d: 7, h: 5.9, color: 0xe0b860, face: [-38, 0] },
      { name: 'Music Box', style: 'town', shop: false, awning: 0xd88a2a, shutter: 0x2f4a3a, x: -38, z: 11.5, w: 6.4, d: 7, h: 3.0, color: 0xc8584a, face: [-38, 0] },
      { name: 'Tea Room', style: 'town', shop: false, awning: 0x8a4a2a, shutter: 0x2f4a3a, x: 38, z: -11.5, w: 6.4, d: 7, h: 3.0, color: 0x4f8f8a, face: [38, 0] },
      { name: 'Toymaker', style: 'town', shop: true, awning: 0x6a3a8a, shutter: 0x2f4a3a, x: 38, z: 11.5, w: 6.4, d: 7, h: 3.5, color: 0xe8dcc0, face: [38, 0] },
    ],
    benches: [[0, 4.9, 0], [18.6, -6.3, 0], [-18.6, 6.3, Math.PI], [-18.6, -6.3, 0], [18.6, 6.3, Math.PI], [29.6, -6.3, 0], [-29.6, 6.3, Math.PI], [-29.6, -6.3, 0], [29.6, 6.3, Math.PI], [40.6, -6.3, 0], [-40.6, 6.3, Math.PI], [-40.6, -6.3, 0], [40.6, 6.3, Math.PI], [-8.5, -16.2, 0], [8.5, -16.2, 0]],
    trampolines: [['Music Box', 1], ['Toymaker', -1]],
    cars: [[2.1, 17, Math.PI / 2, 1], [-2.1, 23, -Math.PI / 2, 2]],
    trees: [[-8, 22, 1.1], [8, 22, 1.0], [-20, -26, 1.2], [20, -26, 1.2], [-44, 0, 1.2], [44, 0, 1.2]],
    bareTrees: [[-6, 16, 0.9], [-16, -22, 0.9]],
    // Lamp posts down both sides of the high street (and the lane): string lights lamp to lamp.
    lamps: [[-3.9, 3.6], [-30.5, -19.5], [-34.5, -26.8], [-30.5, -33.5], [-13, 5.8], [-13, -5.8], [13, 5.8], [13, -5.8], [-23.5, 5.8], [-23.5, -5.8], [23.5, 5.8], [23.5, -5.8], [-35, 5.8], [-35, -5.8], [35, 5.8], [35, -5.8], [-5.5, -16], [5.5, -16], [-4.6, 14], [4.6, 14], [-4.6, 24], [4.6, 24]],
    rocks: [[-11, 24, 1.0], [-10, 25.8, 0.6]],
    fences: [],
    mounds: [[-40, 8, 1], [40, -8, 1]],
    coins: [[-16, 9.5, -11.5], [27, 9.5, 11.5], [0, 10.5, 0], [-20, 1, 0], [20, 1, 0], [-34, 1, 0], [34, 1, 0], [0, 1, 18], [0, 9.5, -22.4], [-10, 1, 3], [10, 1, -3], [-20.5, 1, 9], [20.5, 1, -9]],
  },
  {
    name: 'Evergreen Market',
    zone: 'market', // brick storefronts, stalls
    stalls: [[-4.6, 4.0, Math.PI], [4.6, 4.0, Math.PI], [-4.8, -3.9, 0]],
    subtitle: 'Light 7 shops and the Market Tree',
    goal: 0.76,
    spawn: [-21, 0, -Math.PI / 2],
    shopHouse: 'Candle Shop',
    roads: [{ x: 0, z: 0, w: 50, l: 3.6 }],
    bigTree: { name: 'Market Tree', x: 0, z: 8.5, H: 7, R: 2.4 },
    houses: [
      { name: 'Bookshop', style: 'town', shop: true, awning: 0x2f5aa8, shutter: 0x2f3f6a, stories: 2, porch: false, x: -11, z: -7.5, w: 7, d: 5, h: 3.0, color: 0x4f8f8a, face: [-11, 0] },
      { name: 'Town Hall', stories: 2, porch: false, x: 0, z: -8.5, w: 9, d: 5.8, h: 3.5, color: 0x8c8278, face: [0, 0], reward: 10 },
      { name: 'Florist', style: 'shop', awning: 0xd85a8a, x: 11, z: -7.5, w: 7, d: 5, h: 3.0, color: 0x8e7f84, face: [11, 0] },
      { name: 'Candle Shop', style: 'town', shop: true, awning: 0xd88a2a, shutter: 0x6a2a2a, x: -11.5, z: 8, w: 7, d: 5, h: 2.9, color: 0xc8584a, face: [-11.5, 0] },
      { name: 'Clockmaker', style: 'town', shop: true, awning: 0x2f7a5a, shutter: 0x2f4a3a, stories: 2, porch: false, x: 11.5, z: 8, w: 7, d: 5, h: 2.9, color: 0xe0b860, face: [11.5, 0] },
      { name: 'Post Office', style: 'shop', awning: 0xc8303c, stories: 2, porch: false, x: 19.5, z: -8, w: 6.5, d: 5, h: 3.1, color: 0x88808a, face: [19.5, 0] },
      { name: 'Tailor', style: 'shop', awning: 0x6a3a8a, x: 19.5, z: 9, w: 6, d: 4.6, h: 2.9, color: 0x8a8478, face: [19.5, 0] },
    ],
    forestInner: 28,
    // Trampolines throw you high enough to land on the roofs.
    trampolines: [['Bookshop', -1], ['Florist', 1]],
    cars: [[8, 1.0, 0, 0], [-10.5, -1.0, Math.PI, 3]],
    trees: [[-18, 10, 1.1], [24, -14, 1.1], [-5.5, -15, 1.3], [5.5, -15, 1.3], [25, 14, 1.0], [-19, -10, 1.2], [5.5, 14, 0.9]],
    bareTrees: [[-5, 14, 1.0], [23.5, 3.5, 0.9]],
    lamps: [[-15, 2.4], [-5, 2.4], [5, 2.4], [15, 2.4]],
    rocks: [[-5.5, 6.5, 0.8], [-6.6, 5.2, 0.55], [5.5, 5.5, 0.7], [24.5, -3.5, 1.1], [-22, 6, 1.1], [4.2, -3.7, 1.0], [5.4, -2.9, 0.6]],
    fences: [[-21, -2.6, -19, -2.6], [16, -2.6, 22, -2.6]],
    mounds: [[-5, 10, 0.8], [21, -6, 1]],
    coins: [[0, 7.6, -8.5], [-11, 6.4, -7.5], [11, 6.4, -7.5], [0, 9.2, 8.5], [-14, 1, 0], [-7, 1, 0], [7, 1, 0], [14, 1, 0], [-11, 1, 3.5], [11, 1, 3.5], [0, 1, -3], [-21, 1, 6], [22, 1, 0]],
  },
  {
    name: 'Frostfall Lake',
    zone: 'lake', // a big frozen lake with igloos round the shore
    spread: 1,
    subtitle: 'Light up the igloos round the frozen lake',
    goal: 0.62,
    spawn: [0, 38, 0],
    forestInner: 50,
    lake: { r: 21 },
    roads: [],
    houses: [],
    igloos: [[-28.2, -10.3, 2.6], [-20.1, -22.3, 2.6], [-7.3, -29.1, 2.6], [7.3, -29.1, 2.6], [20.1, -22.3, 2.6], [28.2, -10.3, 2.6], [29.7, 4.2, 2.6], [24.3, 17.6, 2.6], [-7, -5, 2.4], [8, 6, 2.2]],
    penguins: [[-4, 26], [5, 27]],
    trees: [[38.6, 10.4, 1.2], [22.9, 32.8, 1.3], [-3.5, 39.8, 1.4], [-28.3, 28.3, 1.2], [-39.8, 3.5, 1.3], [-32.8, -22.9, 1.4], [-10.4, -38.6, 1.2], [16.9, -36.3, 1.3], [36.3, -16.9, 1.4]],
    bareTrees: [[-20, 34, 1.0], [24, 33, 1.0]],
    lamps: [[25.5, 0.0], [22.1, 12.7], [12.8, 22.1], [-12.7, 22.1], [-22.1, 12.7], [-25.5, 0.0], [-22.1, -12.8], [-12.8, -22.1], [-0.0, -25.5], [12.8, -22.1], [22.1, -12.8]],
    rocks: [[12, 34, 1.0], [13.4, 35.6, 0.6], [-14, 33, 1.1]],
    fences: [],
    mounds: [[-36, 10, 1.2], [36, -12, 1.2]],
    coins: [[0, 1, 0], [-10, 1, 8], [12, 1, -9], [6, 1, -15], [-14, 1, -12], [16, 1, 10], [-3, 1, 16], [0, 4, -30], [-26, 4, -15], [26, 4, -15]],
  },
];

// ---------------------------------------------------------------------------
// Spread every street out (like the PC game: big snowy yards, houses set well
// back from the road). Positions scale; sizes of things don't.
// ---------------------------------------------------------------------------
const SPREAD = 1.45;
function spread(L) {
  const SPREAD = L.spread ?? 1.45;
  const xz = ([x, z, ...rest]) => [x * SPREAD, z * SPREAD, ...rest];
  const o = { ...L };
  o.spawn = xz(L.spawn);
  if (L.guide) o.guide = xz(L.guide);
  o.roads = (L.roads ?? []).map((r) => ({ ...r, x: r.x * SPREAD, z: r.z * SPREAD, w: r.w * SPREAD, l: r.l * SPREAD }));
  o.houses = L.houses.map((h) => ({ ...h, x: h.x * SPREAD, z: h.z * SPREAD, face: h.face && [h.face[0] * SPREAD, h.face[1] * SPREAD] }));
  if (L.bigTree) o.bigTree = { ...L.bigTree, x: L.bigTree.x * SPREAD, z: L.bigTree.z * SPREAD };
  for (const k of ['trees', 'bareTrees', 'lamps', 'rocks', 'mounds', 'cars']) if (L[k]) o[k] = L[k].map(xz);
  if (L.trampolines) o.trampolines = L.trampolines.map((t) => (typeof t[0] === 'string' ? t : xz(t)));
  if (L.fences) o.fences = L.fences.map(([a, b, c, d]) => [a * SPREAD, b * SPREAD, c * SPREAD, d * SPREAD]);
  if (L.coins) o.coins = L.coins.map(([x, y, z]) => [x * SPREAD, y, z * SPREAD]);
  o.forestInner = (L.forestInner ?? 25) * SPREAD;
  o.spread = SPREAD;
  if (L.gazebo) o.gazebo = xz(L.gazebo);
  if (L.stalls) o.stalls = L.stalls.map(xz);
  if (L.benches) o.benches = L.benches.map(xz);
  if (L.drifts) o.drifts = L.drifts.map(([x, z, r]) => [x * SPREAD, z * SPREAD, r * Math.min(SPREAD, 1.25)]);
  return o;
}

export const LEVELS = RAW_LEVELS.map(spread);
