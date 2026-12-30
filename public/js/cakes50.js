// 50 distinct, appetizing 3D cake recipes.
// Pure data (no DOM / THREE) so it can be imported by node tests.

const sp = (c, h, extra = {}) => ({ t: 'sponge', c, h, ...extra });
const cr = (c, h, extra = {}) => ({ t: 'cream', c, h, ...extra });
const jm = (c, h, extra = {}) => ({ t: 'jam', c, h, ...extra });
const ch = (c, h, extra = {}) => ({ t: 'cheese', c, h, ...extra });
const mo = (c, h, extra = {}) => ({ t: 'mousse', c, h, ...extra });
const ga = (c, h, extra = {}) => ({ t: 'ganache', c, h, ...extra });
const bi = (c, h, extra = {}) => ({ t: 'biscuit', c, h, ...extra });
const br = (c, h, extra = {}) => ({ t: 'brownie', c, h, ...extra });
const rc = (c, h, extra = {}) => ({ t: 'ricecake', c, h, ...extra });
const cu = (c, h, extra = {}) => ({ t: 'crust', c, h, ...extra });

const D = 'round';

const list = [
  // 1 딸기 생크림
  { id: 'strawberry-fresh-cream', name: '딸기 생크림', tags: ['생크림', '딸기'], shape: D, height: 1.08,
    layers: [sp('#f3d79b', 1, { chunks: [{ c: '#e84a5f', size: 5 }] }), cr('#fff8ef', 1.1), jm('#e63b55', 0.42, { c2: '#b71f3a' }), sp('#f3d79b', 1), cr('#fff8ef', 1.1), sp('#f3d79b', 0.9)],
    side: 'frosting', sideColor: '#fff6ec', top: { style: 'frosting', color: '#fff8f0' },
    piping: { kind: 'rosettes', color: '#fffdf8', n: 9, size: 0.17 },
    toppings: [{ kind: 'strawberryHalf', n: 6, color: '#e8354f' }, { kind: 'mintLeaf', n: 2 }], accent: '#e8475f' },

  // 2 초코 가나슈
  { id: 'choco-ganache', name: '초코 가나슈', tags: ['초콜릿', '가나슈'], shape: D, height: 1.06,
    layers: [sp('#5a3422', 1, { c2: '#3c2014' }), ga('#6e4128', 0.9), sp('#5a3422', 1, { c2: '#3c2014' }), ga('#7d4b2c', 0.8), sp('#5a3422', 0.9)],
    side: 'glaze', sideColor: '#4a2818', top: { style: 'glaze', color: '#5b3019' },
    drips: { color: '#4a2513', n: 16, len: [0.25, 0.72], thick: 0.075, gloss: true },
    toppings: [{ kind: 'chocoShard', n: 7, color: '#3a1c0e' }, { kind: 'chocoCurl', n: 5, color: '#8a5a34' }, { kind: 'goldFleck', n: 5 }], accent: '#5b3019' },

  // 3 말차 크림
  { id: 'matcha-cream', name: '말차 크림', tags: ['말차', '생크림'], shape: D, height: 1.05,
    layers: [sp('#c9d18a', 1, { c2: '#9fae5e' }), cr('#eef2dc', 1.0), jm('#7f9a3c', 0.42), sp('#c9d18a', 1, { c2: '#9fae5e' }), cr('#eef2dc', 1.0), sp('#bfca7d', 0.9)],
    side: 'frosting', sideColor: '#dfe7c4', top: { style: 'frosting', color: '#e7edcf', dust: '#7d9a3e', dustAmt: 0.85 },
    piping: { kind: 'rosettes', color: '#f4f8e6', n: 8, size: 0.16 },
    toppings: [{ kind: 'creamDollop', n: 3, color: '#f7faea' }, { kind: 'mintLeaf', n: 2 }, { kind: 'matchaDust', n: 1 }], accent: '#7f9a3c' },

  // 4 블루베리 치즈
  { id: 'blueberry-cheese', name: '블루베리 치즈', tags: ['블루베리', '치즈케이크'], shape: D, height: 1.02,
    layers: [cu('#b98a56', 0.55), ch('#f2ead9', 2.2, { gloss: true }), jm('#4a3b8c', 0.55, { c2: '#2c2263' }), ch('#efe4d2', 0.7)],
    side: 'frosting', sideColor: '#e9dcc6', top: { style: 'glaze', color: '#51449a' },
    drips: { color: '#3e3283', n: 12, len: [0.15, 0.45], thick: 0.06, gloss: true },
    toppings: [{ kind: 'blueberry', n: 13 }, { kind: 'creamDollop', n: 3, color: '#f6f0e4' }, { kind: 'mintLeaf', n: 1 }], accent: '#4d3f96' },

  // 5 티라미수
  { id: 'tiramisu', name: '티라미수', tags: ['커피', '마스카포네'], shape: 'squareSmall', height: 0.98,
    layers: [bi('#d8b47f', 0.8, { c2: '#a37a45' }), cr('#f5e6c8', 1.0), bi('#c79d68', 0.7, { c2: '#8a6335' }), cr('#f3dfbe', 1.0), bi('#d8b47f', 0.7, { c2: '#a37a45' }), cr('#f6ead0', 0.9)],
    side: 'naked', top: { style: 'cream', color: '#f4e6ca', dust: '#6b4227', dustAmt: 1.3 },
    toppings: [{ kind: 'cocoaPile', n: 1 }, { kind: 'chocoCurl', n: 3, color: '#5a3520' }], accent: '#6b4227' },

  // 6 레드벨벳
  { id: 'red-velvet', name: '레드벨벳', tags: ['레드벨벳', '크림치즈'], shape: D, height: 1.1,
    layers: [sp('#9e1b2c', 1, { c2: '#6f0f1e' }), cr('#fbf1e6', 1.15), sp('#a51e30', 1, { c2: '#75101f' }), cr('#fbf1e6', 1.15), sp('#9e1b2c', 1, { c2: '#6f0f1e' })],
    side: 'frosting', sideColor: '#f8ece0', top: { style: 'frosting', color: '#fdf4ea' },
    piping: { kind: 'shells', color: '#fff8f0', n: 22, size: 0.11 },
    toppings: [{ kind: 'rosette', n: 5, color: '#fff7ee', size: 0.2 }, { kind: 'redCrumb', n: 1, color: '#a51e30' }], accent: '#a51e30' },

  // 7 당근 케이크
  { id: 'carrot-cake', name: '당근 케이크', tags: ['당근', '크림치즈'], shape: D, height: 1.04,
    layers: [sp('#c67b3c', 1, { c2: '#8f5224', chunks: [{ c: '#e8a04c', size: 3 }] }), cr('#fbf0e0', 1.0), sp('#c67b3c', 1, { c2: '#8f5224' }), cr('#fbf0e0', 1.0), sp('#b96f34', 0.9)],
    side: 'naked', top: { style: 'frosting', color: '#fcf2e4' },
    piping: { kind: 'rosettes', color: '#fffaf2', n: 8, size: 0.17 },
    toppings: [{ kind: 'walnut', n: 7 }, { kind: 'carrot', n: 3 }], accent: '#d5813c' },

  // 8 망고 무스
  { id: 'mango-mousse', name: '망고 무스', tags: ['망고', '무스'], shape: D, height: 1.08,
    layers: [sp('#f0d49a', 0.7), mo('#ffcf5c', 1.5), jm('#ff9a2e', 0.5, { c2: '#e87a12' }), mo('#ffd978', 1.3), mo('#ffe49a', 0.4)],
    side: 'glaze', sideColor: '#ffd35e', top: { style: 'mirror', color: '#ffbe3d' },
    drips: { color: '#ffab1f', n: 10, len: [0.1, 0.3], thick: 0.05, gloss: true },
    toppings: [{ kind: 'mangoCube', n: 10 }, { kind: 'mintLeaf', n: 2 }, { kind: 'creamDollop', n: 2, color: '#fff4d8' }], accent: '#ffb52e' },

  // 9 오레오 쿠키
  { id: 'oreo-cookie', name: '오레오 쿠키', tags: ['오레오', '초코'], shape: D, height: 1.06,
    layers: [sp('#3f2a22', 1, { c2: '#24140f' }), cr('#f4ece4', 1.0), sp('#463029', 1, { c2: '#2a1812' }), cr('#f4ece4', 1.0), sp('#3f2a22', 0.9)],
    side: 'frosting', sideColor: '#efe5db', top: { style: 'crunch', color: '#f3ebe2' },
    piping: { kind: 'rosettes', color: '#f8f1e9', n: 8, size: 0.17 },
    toppings: [{ kind: 'oreo', n: 7 }, { kind: 'oreoCrumb', n: 1 }], accent: '#3a2a24' },

  // 10 얼그레이 시폰
  { id: 'earl-grey-chiffon', name: '얼그레이 시폰', tags: ['홍차', '시폰'], shape: D, height: 1.14,
    layers: [sp('#d8b88e', 1, { c2: '#b08a5e', seeds: '#5a3d28', seedAmt: 0.6 }), cr('#f6ede0', 1.2), sp('#d3b086', 1, { c2: '#a57f54', seeds: '#5a3d28', seedAmt: 0.6 }), cr('#f6ede0', 1.2), sp('#d8b88e', 0.9, { c2: '#b08a5e', seeds: '#5a3d28', seedAmt: 0.6 })],
    side: 'frosting', sideColor: '#f1e6d6', top: { style: 'frosting', color: '#f8efe2', dust: '#8a6a4a', dustAmt: 0.45 },
    piping: { kind: 'shells', color: '#fffaf2', n: 22, size: 0.1 },
    toppings: [{ kind: 'creamDollop', n: 4, color: '#fffaf0' }, { kind: 'goldFleck', n: 4 }], accent: '#c9a578' },

  // 11 바스크 치즈
  { id: 'basque-cheesecake', name: '바스크 치즈', tags: ['치즈', '바스크'], shape: D, height: 1.04,
    layers: [ch('#f0e2c4', 1.4), ch('#f6ead0', 1.5), ch('#eedebc', 1.1)],
    side: 'naked', top: { style: 'cheesecake', color: '#a3652c' },
    toppings: [{ kind: 'figHalf', n: 3 }, { kind: 'mintLeaf', n: 2 }], accent: '#a3652c' },

  // 12 흑임자
  { id: 'black-sesame', name: '흑임자', tags: ['흑임자', '고소함'], shape: D, height: 1.05,
    layers: [sp('#6a6560', 1, { c2: '#3d3a36', seeds: '#1f1d1b', seedAmt: 1.6 }), cr('#e8e4dd', 1.0), sp('#75706a', 1, { c2: '#46423d', seeds: '#1f1d1b', seedAmt: 1.6 }), cr('#e8e4dd', 1.0), sp('#6a6560', 0.9, { c2: '#3d3a36', seeds: '#1f1d1b', seedAmt: 1.6 })],
    side: 'frosting', sideColor: '#d9d5cf', top: { style: 'frosting', color: '#e2ded7', dust: '#2c2a28', dustAmt: 1.0 },
    piping: { kind: 'rosettes', color: '#f0ede8', n: 8, size: 0.16 },
    toppings: [{ kind: 'sesame', n: 1, color: '#232120' }, { kind: 'creamDollop', n: 2, color: '#f3f0eb' }], accent: '#4d4a46' },

  // 13 인절미
  { id: 'injeolmi', name: '인절미', tags: ['인절미', '콩고물'], shape: D, height: 1.02,
    layers: [rc('#efe0c2', 1.2), cr('#fbf6ea', 0.9), rc('#e9d6b2', 1.1), cr('#fbf6ea', 0.9), rc('#efe0c2', 1.0)],
    side: 'naked', top: { style: 'frosting', color: '#f7f0e0', dust: '#c8a468', dustAmt: 1.6 },
    toppings: [{ kind: 'injeolmi', n: 6 }, { kind: 'soyDust', n: 1 }], accent: '#c8a468' },

  // 14 고구마
  { id: 'sweet-potato', name: '고구마', tags: ['고구마', '무스'], shape: D, height: 1.08,
    layers: [sp('#e2b25e', 0.7), mo('#f3cf7a', 1.4), jm('#c8782a', 0.45, { c2: '#98551a', chunk: 3 }), mo('#f6d98e', 1.2), mo('#f0c56a', 0.35)],
    side: 'frosting', sideColor: '#f0d28a', top: { style: 'frosting', color: '#f7dc9a', dust: '#b8722a', dustAmt: 0.4 },
    piping: { kind: 'rosettes', color: '#fff3d2', n: 7, size: 0.17 },
    toppings: [{ kind: 'sweetPotatoCube', n: 6 }, { kind: 'sesame', n: 1, color: '#2a2622' }], accent: '#d9912e' },

  // 15 피스타치오 라즈베리
  { id: 'pistachio-raspberry', name: '피스타치오 라즈베리', tags: ['피스타치오', '라즈베리'], shape: D, height: 1.06,
    layers: [sp('#c2cc8f', 1, { c2: '#95a35f' }), cr('#eef0d8', 1.0), jm('#c22a55', 0.45, { c2: '#8a1438' }), sp('#c2cc8f', 1, { c2: '#95a35f' }), cr('#eef0d8', 1.0), sp('#b7c383', 0.9)],
    side: 'frosting', sideColor: '#dfe5c1', top: { style: 'frosting', color: '#e9edd5' },
    piping: { kind: 'rosettes', color: '#f3f6e6', n: 7, size: 0.16 },
    toppings: [{ kind: 'raspberry', n: 7 }, { kind: 'pistachio', n: 1 }, { kind: 'mintLeaf', n: 2 }], accent: '#b02a52' },

  // 16 레몬 머랭
  { id: 'lemon-meringue', name: '레몬 머랭', tags: ['레몬', '머랭'], shape: D, height: 1.1,
    layers: [cu('#b8824e', 0.5), ch('#f6e7b8', 1.3), jm('#f5d24a', 0.55, { c2: '#dfae1f' }), cr('#fff5c8', 0.8)],
    side: 'frosting', sideColor: '#f6e6b2', top: { style: 'cream', color: '#fff1b8' },
    toppings: [{ kind: 'meringue', n: 7, color: '#fff4cf' }, { kind: 'lemonTartSlice', n: 2 }], accent: '#f0cf4a' },

  // 17 뉴욕 치즈
  { id: 'new-york-cheesecake', name: '뉴욕 치즈', tags: ['치즈', '뉴욕'], shape: D, height: 1.0,
    layers: [cu('#b07f4c', 0.5), ch('#f6efdd', 2.4, { gloss: true }), ch('#fbf5e6', 0.9)],
    side: 'naked', top: { style: 'cream', color: '#fbf5e8' },
    toppings: [{ kind: 'strawberryWhole', n: 5, color: '#e23a52' }, { kind: 'mintLeaf', n: 2 }, { kind: 'creamDollop', n: 2, color: '#fffaf0' }], accent: '#f2e3b6' },

  // 18 몽블랑
  { id: 'mont-blanc', name: '몽블랑', tags: ['밤', '몽블랑'], shape: D, height: 1.14,
    layers: [bi('#d9b47f', 0.7), cr('#f7ecd8', 1.0), br('#6b4a2c', 0.45), cr('#f7ecd8', 1.0), bi('#d9b47f', 0.6)],
    side: 'frosting', sideColor: '#c9964e', top: { style: 'vermicelli', color: '#c9964e' },
    toppings: [{ kind: 'chestnut', n: 5 }, { kind: 'goldFleck', n: 3 }, { kind: 'creamDollop', n: 1, color: '#fff6e6' }], accent: '#c9964e' },

  // 19 카라멜 솔티드
  { id: 'salted-caramel', name: '카라멜 솔티드', tags: ['카라멜', '솔티드'], shape: D, height: 1.06,
    layers: [sp('#e2c28e', 1, { c2: '#bd9862' }), ga('#c88a3c', 0.85), sp('#e2c28e', 1, { c2: '#bd9862' }), ga('#b87a2e', 0.8), sp('#dbba82', 0.9)],
    side: 'glaze', sideColor: '#b8792f', top: { style: 'glaze', color: '#c88a3c' },
    drips: { color: '#b06e24', n: 14, len: [0.2, 0.62], thick: 0.07, gloss: true },
    toppings: [{ kind: 'caramelPopcorn', n: 1 }, { kind: 'creamDollop', n: 3, color: '#fff2d6' }, { kind: 'saltFlake', n: 1 }], accent: '#c88a3c' },

  // 20 복숭아 요거트
  { id: 'peach-yogurt', name: '복숭아 요거트', tags: ['복숭아', '요거트'], shape: D, height: 1.06,
    layers: [sp('#f6d9b8', 1, { c2: '#dcb086' }), mo('#fdf1e6', 1.3), jm('#f6a07a', 0.48, { c2: '#e07a54' }), mo('#fbe9dc', 1.1), mo('#fdf2e8', 0.35)],
    side: 'frosting', sideColor: '#fbeadf', top: { style: 'frosting', color: '#fdf2ea' },
    piping: { kind: 'shells', color: '#fff9f3', n: 20, size: 0.1 },
    toppings: [{ kind: 'peachSlice', n: 7 }, { kind: 'mintLeaf', n: 2 }], accent: '#f6a07a' },

  // 21 체리 포레 누아
  { id: 'cherry-foret-noire', name: '체리 포레 누아', tags: ['체리', '초코'], shape: D, height: 1.1,
    layers: [sp('#3d2418', 1, { c2: '#21100a' }), ga('#4a2c1c', 0.8), cr('#f8ece2', 0.7), jm('#8a1228', 0.55, { c2: '#5a0a1a', chunk: 4 }), sp('#3d2418', 0.8), ga('#3f2416', 0.6)],
    side: 'naked', top: { style: 'glaze', color: '#5a1420' },
    drips: { color: '#4a0f1a', n: 12, len: [0.2, 0.55], thick: 0.065, gloss: true },
    toppings: [{ kind: 'cherry', n: 9, color: '#a3132c' }, { kind: 'chocoCurl', n: 4, color: '#5a3520' }], accent: '#7c1226' },

  // 22 헤이즐넛 프랄린
  { id: 'hazelnut-praline', name: '헤이즐넛 프랄린', tags: ['헤이즐넛', '프랄린'], shape: D, height: 1.08,
    layers: [sp('#c99d6c', 1, { c2: '#9a7044' }), ga('#a86c38', 0.85), sp('#c99d6c', 1, { c2: '#9a7044' }), ga('#9a5f2e', 0.8), sp('#c2966a', 0.9)],
    side: 'frosting', sideColor: '#b98755', top: { style: 'crunch', color: '#a9743e' },
    drips: { color: '#8f5a2c', n: 12, len: [0.15, 0.45], thick: 0.06, gloss: true },
    toppings: [{ kind: 'hazelnut', n: 9 }, { kind: 'goldFleck', n: 4 }, { kind: 'chocoShard', n: 3, color: '#4a2a16' }], accent: '#a9743e' },

  // 23 유자 생크림
  { id: 'yuja-fresh-cream', name: '유자 생크림', tags: ['유자', '생크림'], shape: D, height: 1.06,
    layers: [sp('#f2de9e', 1, { chunks: [{ c: '#f2c93c', size: 3 }] }), cr('#fff9ec', 1.15), jm('#f4c534', 0.45, { c2: '#d99d14' }), sp('#f2de9e', 1), cr('#fff9ec', 1.1), sp('#eed792', 0.9)],
    side: 'frosting', sideColor: '#fff7e4', top: { style: 'frosting', color: '#fffaf0', dust: '#f0c63a', dustAmt: 0.5 },
    piping: { kind: 'rosettes', color: '#fffdf6', n: 8, size: 0.16 },
    toppings: [{ kind: 'citrusSlice', n: 4, color: '#f4c534' }, { kind: 'mintLeaf', n: 2 }], accent: '#f4c534' },

  // 24 커피 모카
  { id: 'coffee-mocha', name: '커피 모카', tags: ['커피', '모카'], shape: D, height: 1.1,
    layers: [sp('#b9875a', 1, { c2: '#8a5f38' }), cr('#d9b48a', 1.1), cr('#8a5a38', 0.5), sp('#b9875a', 1, { c2: '#8a5f38' }), cr('#d9b48a', 1.1), sp('#b07c50', 0.9)],
    side: 'frosting', sideColor: '#cfa77c', top: { style: 'frosting', color: '#dcb88e', dust: '#5a371f', dustAmt: 1.0 },
    piping: { kind: 'rosettes', color: '#f0d6b4', n: 8, size: 0.17 },
    toppings: [{ kind: 'coffeeBean', n: 7 }, { kind: 'chocoCurl', n: 3, color: '#4a2a16' }], accent: '#b9875a' },

  // 25 자몽 무스
  { id: 'grapefruit-mousse', name: '자몽 무스', tags: ['자몽', '무스'], shape: D, height: 1.08,
    layers: [sp('#f6d7c4', 0.7), mo('#f9a597', 1.4), jm('#e85a5a', 0.42, { c2: '#b8333a' }), mo('#fbb4a4', 1.2), mo('#fcc4b4', 0.34)],
    side: 'glaze', sideColor: '#f8a093', top: { style: 'mirror', color: '#f79186' },
    drips: { color: '#ee7568', n: 10, len: [0.1, 0.3], thick: 0.05, gloss: true },
    toppings: [{ kind: 'citrusSlice', n: 4, color: '#f0605a' }, { kind: 'creamDollop', n: 3, color: '#fff2ea' }, { kind: 'mintLeaf', n: 1 }], accent: '#f08070' },

  // 26 바닐라 빈
  { id: 'vanilla-bean', name: '바닐라 빈', tags: ['바닐라', '생크림'], shape: D, height: 1.12,
    layers: [sp('#f5e3bd', 1, { seeds: '#3a2a1a', seedAmt: 0.35 }), cr('#fffaf0', 1.2, { seeds: '#3a2a1a', seedAmt: 0.4 }), sp('#f5e3bd', 1), cr('#fffaf0', 1.2, { seeds: '#3a2a1a', seedAmt: 0.4 }), sp('#f2dcae', 0.9)],
    side: 'frosting', sideColor: '#fff8ec', top: { style: 'frosting', color: '#fffbf3' },
    piping: { kind: 'shells', color: '#fffefb', n: 24, size: 0.1 },
    toppings: [{ kind: 'rosette', n: 5, color: '#fffdf8', size: 0.19 }, { kind: 'vanillaPod', n: 2 }, { kind: 'goldFleck', n: 3 }], accent: '#f3e3bc' },

  // 27 화이트 초코
  { id: 'white-chocolate', name: '화이트 초코', tags: ['화이트초코', '라즈베리'], shape: D, height: 1.06,
    layers: [sp('#f3e6cf', 1, { c2: '#d9c39e' }), ga('#f6ecd8', 0.9, { gloss: true }), jm('#c22a55', 0.4, { c2: '#8a1438' }), sp('#f3e6cf', 1), ga('#f8efe0', 0.85), sp('#efdfc2', 0.9)],
    side: 'glaze', sideColor: '#f5ebd9', top: { style: 'glaze', color: '#f8efe0' },
    drips: { color: '#f2e4cc', n: 14, len: [0.2, 0.6], thick: 0.07, gloss: true },
    toppings: [{ kind: 'raspberry', n: 6 }, { kind: 'chocoShard', n: 5, color: '#f4e8d4' }, { kind: 'goldFleck', n: 3 }], accent: '#f5ebd9' },

  // 28 다크 트러플
  { id: 'dark-truffle', name: '다크 트러플', tags: ['다크초코', '트러플'], shape: D, height: 1.1,
    layers: [sp('#2c1a12', 1, { c2: '#160b07' }), ga('#332018', 1.0, { gloss: true }), ga('#24130c', 0.7), sp('#2c1a12', 1), ga('#3a241a', 0.9), ga('#1f100a', 0.4)],
    side: 'glaze', sideColor: '#24140d', top: { style: 'mirror', color: '#2a1710', dust: '#7a4a2a', dustAmt: 0.7 },
    drips: { color: '#1c0f0a', n: 16, len: [0.25, 0.7], thick: 0.07, gloss: true },
    toppings: [{ kind: 'truffleBall', n: 5 }, { kind: 'chocoShard', n: 5, color: '#120805' }, { kind: 'goldFleck', n: 6 }], accent: '#2a1710' },

  // 29 딸기 티라미수
  { id: 'strawberry-tiramisu', name: '딸기 티라미수', tags: ['딸기', '티라미수'], shape: 'squareSmall', height: 1.0,
    layers: [bi('#d6ad79', 0.7, { c2: '#a37a45' }), cr('#fbe6e6', 1.0), jm('#e84762', 0.45, { c2: '#b72341' }), bi('#d6ad79', 0.7, { c2: '#a37a45' }), cr('#fbe6e6', 1.0), cr('#fdeeee', 0.9)],
    side: 'naked', top: { style: 'cream', color: '#fde8e6', dust: '#d95b74', dustAmt: 0.9 },
    toppings: [{ kind: 'strawberryHalf', n: 4, color: '#e8354f' }, { kind: 'mintLeaf', n: 1 }], accent: '#e84762' },

  // 30 로투스 비스코프
  { id: 'lotus-biscoff', name: '로투스 비스코프', tags: ['로투스', '카라멜'], shape: D, height: 1.06,
    layers: [sp('#d9b382', 1, { c2: '#b08555' }), cr('#f4e2c8', 1.0), ch('#f6ebd8', 0.5), sp('#d9b382', 1), cr('#f4e2c8', 1.0), cr('#e8c89c', 0.6)],
    side: 'frosting', sideColor: '#e6c496', top: { style: 'crunch', color: '#c98a48' },
    drips: { color: '#b47832', n: 12, len: [0.15, 0.48], thick: 0.06, gloss: true },
    toppings: [{ kind: 'biscoff', n: 6 }, { kind: 'biscoffCrumb', n: 1 }, { kind: 'creamDollop', n: 2, color: '#fff1da' }], accent: '#c98a48' },

  // 31 사과 시나몬
  { id: 'apple-cinnamon', name: '사과 시나몬', tags: ['사과', '시나몬'], shape: D, height: 1.06,
    layers: [sp('#d9a774', 1, { c2: '#a97845', chunks: [{ c: '#e8b25c', size: 4 }] }), cr('#f7e9d2', 1.0), jm('#c9843a', 0.45, { c2: '#96561c', chunk: 4 }), sp('#d9a774', 1), cr('#f7e9d2', 1.0), sp('#d29e6a', 0.9)],
    side: 'frosting', sideColor: '#f0dcbe', top: { style: 'frosting', color: '#f7e6cc', dust: '#8a5024', dustAmt: 0.7 },
    piping: { kind: 'rosettes', color: '#fff5e4', n: 8, size: 0.16 },
    toppings: [{ kind: 'appleSlice', n: 7 }, { kind: 'cinnamonStick', n: 3 }], accent: '#c9843a' },

  // 32 배 타르트
  { id: 'pear-tart', name: '배 타르트', tags: ['배', '타르트'], shape: D, height: 0.78,
    layers: [cu('#b98452', 0.8, { c2: '#8f5f34' }), ch('#f3dfb8', 1.2), ch('#f7e8c6', 0.4)],
    side: 'crumb', sideColor: '#b98452', top: { style: 'tart', color: '#f0d79c' },
    toppings: [{ kind: 'pearSlice', n: 9 }, { kind: 'almond', n: 1 }, { kind: 'goldFleck', n: 2 }], accent: '#e8c98a' },

  // 33 무화과 크림
  { id: 'fig-cream', name: '무화과 크림', tags: ['무화과', '생크림'], shape: D, height: 1.06,
    layers: [sp('#e6c9a8', 1, { c2: '#b89872' }), cr('#fbf1e6', 1.15), jm('#7c3c5c', 0.44, { c2: '#511e3c', chunk: 3 }), sp('#e6c9a8', 1), cr('#fbf1e6', 1.1), sp('#e2c29e', 0.9)],
    side: 'frosting', sideColor: '#f7e8da', top: { style: 'frosting', color: '#fdf3e9' },
    piping: { kind: 'shells', color: '#fffaf4', n: 22, size: 0.1 },
    toppings: [{ kind: 'figHalf', n: 6 }, { kind: 'mintLeaf', n: 1 }], accent: '#7c3c5c' },

  // 34 크렘 브륄레
  { id: 'creme-brulee', name: '크렘 브륄레', tags: ['커스터드', '캐러멜'], shape: D, height: 0.86,
    layers: [ch('#f2d999', 1.4, { gloss: true }), ch('#f6e2ab', 1.6), ch('#f1d58e', 0.9)],
    side: 'naked', top: { style: 'glaze', color: '#c07a2a' },
    toppings: [{ kind: 'raspberry', n: 5 }, { kind: 'mintLeaf', n: 2 }, { kind: 'goldFleck', n: 2 }], accent: '#c07a2a' },

  // 35 민트 초코
  { id: 'mint-choco', name: '민트 초코', tags: ['민트', '초코칩'], shape: D, height: 1.08,
    layers: [sp('#5a3c2c', 1, { c2: '#34201a', chunks: [{ c: '#2a7a5c', size: 2.4 }] }), cr('#bfe8d8', 1.0), jm('#7a4a32', 0.4, { c2: '#4a2a1a' }), sp('#5a3c2c', 1, { chunks: [{ c: '#2a7a5c', size: 2.4 }] }), cr('#bfe8d8', 1.0), sp('#523526', 0.9)],
    side: 'frosting', sideColor: '#b8e4d2', top: { style: 'frosting', color: '#c8ecdd' },
    piping: { kind: 'rosettes', color: '#dff6ec', n: 8, size: 0.16 },
    toppings: [{ kind: 'chocoChip', n: 12 }, { kind: 'mintLeaf', n: 2 }, { kind: 'peppermint', n: 3 }], accent: '#7fcbb0' },

  // 36 샤인머스캣
  { id: 'shine-muscat', name: '샤인머스캣', tags: ['샤인머스캣', '생크림'], shape: D, height: 1.1,
    layers: [sp('#dce8b4', 1, { c2: '#aec47c' }), cr('#fbfaf0', 1.15), jm('#9cc35a', 0.42, { c2: '#6a9432' }), sp('#dce8b4', 1), cr('#fbfaf0', 1.1), sp('#d2e0a4', 0.9)],
    side: 'frosting', sideColor: '#f4f6e4', top: { style: 'frosting', color: '#fbfbf0' },
    piping: { kind: 'shells', color: '#ffffff', n: 22, size: 0.1 },
    toppings: [{ kind: 'grape', n: 13, color: '#a8d05c' }, { kind: 'mintLeaf', n: 2 }], accent: '#a8d05c' },

  // 37 쑥 인절미
  { id: 'ssuk-injeolmi', name: '쑥 인절미', tags: ['쑥', '인절미'], shape: D, height: 1.02,
    layers: [rc('#b8c48e', 1.2, { c2: '#8a9a62' }), cr('#f8f4e4', 0.9), rc('#aab880', 1.1, { c2: '#7c8c54' }), cr('#f8f4e4', 0.9), rc('#b8c48e', 1.0, { c2: '#8a9a62' })],
    side: 'naked', top: { style: 'frosting', color: '#eef0dc', dust: '#c8b078', dustAmt: 1.3 },
    toppings: [{ kind: 'injeolmi', n: 5, color: '#a8b87a' }, { kind: 'soyDust', n: 1 }], accent: '#9aaa6c' },

  // 38 팥 생크림
  { id: 'red-bean-cream', name: '팥 생크림', tags: ['팥', '생크림'], shape: D, height: 1.08,
    layers: [sp('#f0dcb2', 1), cr('#fff8ee', 1.1), jm('#6a2a34', 0.5, { c2: '#3f121b', chunk: 4.5 }), sp('#f0dcb2', 1), cr('#fff8ee', 1.1), sp('#ebd5a8', 0.9)],
    side: 'frosting', sideColor: '#fbf1e4', top: { style: 'frosting', color: '#fff9f1' },
    piping: { kind: 'rosettes', color: '#fffdf9', n: 8, size: 0.17 },
    toppings: [{ kind: 'redBean', n: 4 }, { kind: 'injeolmi', n: 3 }], accent: '#7a2f3c' },

  // 39 밤 크림
  { id: 'chestnut-cream', name: '밤 크림', tags: ['밤', '생크림'], shape: D, height: 1.08,
    layers: [sp('#dcc49a', 1, { c2: '#b09368' }), cr('#f8f0e0', 1.1), jm('#a67c46', 0.45, { c2: '#755228', chunk: 4 }), sp('#dcc49a', 1), cr('#f8f0e0', 1.1), sp('#d6bd90', 0.9)],
    side: 'frosting', sideColor: '#eedfc2', top: { style: 'frosting', color: '#f8eedb' },
    piping: { kind: 'rosettes', color: '#fff6e6', n: 8, size: 0.17 },
    toppings: [{ kind: 'chestnut', n: 6 }, { kind: 'goldFleck', n: 2 }], accent: '#a67c46' },

  // 40 코코넛
  { id: 'coconut', name: '코코넛', tags: ['코코넛', '생크림'], shape: D, height: 1.08,
    layers: [sp('#f6efdd', 1, { c2: '#d6c9ac' }), cr('#fffdf8', 1.15), jm('#f4e2b8', 0.4, { c2: '#d9c188' }), sp('#f6efdd', 1), cr('#fffdf8', 1.1), sp('#f2e9d2', 0.9)],
    side: 'frosting', sideColor: '#fffcf6', top: { style: 'frosting', color: '#ffffff' },
    toppings: [{ kind: 'coconutFlake', n: 1 }, { kind: 'creamDollop', n: 3, color: '#ffffff' }, { kind: 'mintLeaf', n: 1 }], accent: '#f4efdf' },

  // 41 파인애플
  { id: 'pineapple', name: '파인애플', tags: ['파인애플', '생크림'], shape: D, height: 1.06,
    layers: [sp('#f4dd94', 1, { chunks: [{ c: '#f6cf3c', size: 4 }] }), cr('#fff9e8', 1.1), jm('#f6cf3c', 0.45, { c2: '#d19a14' }), sp('#f4dd94', 1), cr('#fff9e8', 1.1), sp('#efd586', 0.9)],
    side: 'frosting', sideColor: '#fff6dc', top: { style: 'frosting', color: '#fffbea' },
    piping: { kind: 'rosettes', color: '#fffef5', n: 8, size: 0.16 },
    toppings: [{ kind: 'pineapple', n: 7 }, { kind: 'mintLeaf', n: 2 }], accent: '#f6cf3c' },

  // 42 키위
  { id: 'kiwi', name: '키위', tags: ['키위', '생크림'], shape: D, height: 1.06,
    layers: [sp('#dfe6a8', 1, { c2: '#b4c070' }), cr('#fbf9ef', 1.15), jm('#8fbf3c', 0.42, { c2: '#5f8a1c' }), sp('#dfe6a8', 1), cr('#fbf9ef', 1.1), sp('#d6df9c', 0.9)],
    side: 'frosting', sideColor: '#f2f5e0', top: { style: 'frosting', color: '#fbfbf2' },
    piping: { kind: 'shells', color: '#ffffff', n: 22, size: 0.1 },
    toppings: [{ kind: 'kiwiSlice', n: 6 }, { kind: 'mintLeaf', n: 1 }], accent: '#8fbf3c' },

  // 43 오렌지 쇼콜라
  { id: 'orange-chocolat', name: '오렌지 쇼콜라', tags: ['오렌지', '초코'], shape: D, height: 1.08,
    layers: [sp('#4a2c1c', 1, { c2: '#2a1710' }), ga('#c87a2c', 0.7, { gloss: true }), sp('#4a2c1c', 1, { c2: '#2a1710' }), ga('#5a3420', 0.9), sp('#40261a', 0.9)],
    side: 'glaze', sideColor: '#5a3420', top: { style: 'glaze', color: '#3a2014' },
    drips: { color: '#2e1810', n: 14, len: [0.2, 0.6], thick: 0.07, gloss: true },
    toppings: [{ kind: 'citrusSlice', n: 5, color: '#f39a2c' }, { kind: 'chocoShard', n: 5, color: '#241209' }, { kind: 'goldFleck', n: 3 }], accent: '#c87a2c' },

  // 44 자색고구마
  { id: 'purple-sweet-potato', name: '자색고구마', tags: ['자색고구마', '무스'], shape: D, height: 1.08,
    layers: [sp('#c9a8c8', 0.7), mo('#a479b0', 1.4), jm('#6d3f7c', 0.45, { c2: '#48254f', chunk: 3 }), mo('#b48ac0', 1.2), mo('#c39ccb', 0.34)],
    side: 'frosting', sideColor: '#c5a2cc', top: { style: 'frosting', color: '#d4b4d8' },
    piping: { kind: 'rosettes', color: '#f1e2f4', n: 8, size: 0.16 },
    toppings: [{ kind: 'sweetPotatoCube', n: 6, color: '#6d3f7c' }, { kind: 'goldFleck', n: 3 }], accent: '#9a6ba8' },

  // 45 크림치즈 브라우니
  { id: 'creamcheese-brownie', name: '크림치즈 브라우니', tags: ['브라우니', '크림치즈'], shape: 'squareSmall', height: 0.98,
    layers: [br('#3a2218', 1.3, { c2: '#1f100a' }), ch('#fbf0dc', 0.8), br('#40261b', 1.2, { c2: '#231209' }), ch('#f8e8cf', 0.6)],
    side: 'naked', top: { style: 'marbleCream', color: '#3a2218', color2: '#f7e8d0' },
    toppings: [{ kind: 'brownieCube', n: 4 }, { kind: 'chocoCurl', n: 4, color: '#6a4228' }], accent: '#3a2218' },

  // 46 쿠키앤크림 치즈
  { id: 'cookies-cream-cheese', name: '쿠키앤크림 치즈', tags: ['쿠키앤크림', '치즈'], shape: D, height: 1.04,
    layers: [cu('#3a2a24', 0.5, { c2: '#1c1210' }), ch('#f6f1e8', 1.7, { chunks: [{ c: '#2a1e1a', size: 4 }] }), ch('#f2ebe0', 1.1, { chunks: [{ c: '#2a1e1a', size: 4 }] })],
    side: 'frosting', sideColor: '#f2ede4', top: { style: 'crunch', color: '#f6f1e8' },
    piping: { kind: 'shells', color: '#fffdf9', n: 22, size: 0.1 },
    toppings: [{ kind: 'oreo', n: 5 }, { kind: 'oreoCrumb', n: 1 }, { kind: 'creamDollop', n: 2, color: '#ffffff' }], accent: '#4a3c36' },

  // 47 로즈 리치
  { id: 'rose-lychee', name: '로즈 리치', tags: ['로즈', '리치'], shape: D, height: 1.1,
    layers: [sp('#f6d9dc', 0.7), mo('#f7c4cd', 1.4), jm('#e8708a', 0.44, { c2: '#b83d5a', chunk: 3.4 }), mo('#fad2d8', 1.2), mo('#fbdde2', 0.34)],
    side: 'glaze', sideColor: '#f7b8c4', top: { style: 'mirror', color: '#f49cb0' },
    drips: { color: '#ea7e97', n: 10, len: [0.1, 0.3], thick: 0.05, gloss: true },
    toppings: [{ kind: 'lychee', n: 6 }, { kind: 'rosePetal', n: 5 }, { kind: 'goldFleck', n: 3 }], accent: '#f08fa6' },

  // 48 허니 레몬
  { id: 'honey-lemon', name: '허니 레몬', tags: ['레몬', '허니'], shape: D, height: 1.06,
    layers: [sp('#f3e09c', 1), cr('#fffaea', 1.15), jm('#f6d23c', 0.45, { c2: '#d6a812' }), sp('#f3e09c', 1), cr('#fffaea', 1.1), sp('#eed784', 0.9)],
    side: 'frosting', sideColor: '#fff8e2', top: { style: 'glaze', color: '#f7d75a' },
    drips: { color: '#e8b92c', n: 10, len: [0.12, 0.38], thick: 0.055, gloss: true },
    toppings: [{ kind: 'citrusSlice', n: 5, color: '#f5d23a' }, { kind: 'honeycomb', n: 3 }, { kind: 'mintLeaf', n: 2 }], accent: '#f5d23a' },

  // 49 메론 생크림
  { id: 'melon-cream', name: '메론 생크림', tags: ['메론', '생크림'], shape: D, height: 1.1,
    layers: [sp('#dcebb8', 1, { chunks: [{ c: '#f4a0a8', size: 4 }] }), cr('#fffaf2', 1.15), jm('#f6b0b0', 0.4, { c2: '#e07a84' }), sp('#dcebb8', 1), cr('#fffaf2', 1.1), sp('#d2e4a8', 0.9)],
    side: 'frosting', sideColor: '#f6f8e8', top: { style: 'frosting', color: '#fcfcf4' },
    piping: { kind: 'rosettes', color: '#ffffff', n: 8, size: 0.17 },
    toppings: [{ kind: 'melonBall', n: 9, color: '#f4a0a8' }, { kind: 'mintLeaf', n: 2 }], accent: '#f0a8b0' },

  // 50 아몬드 카라멜
  { id: 'almond-caramel', name: '아몬드 카라멜', tags: ['아몬드', '카라멜'], shape: D, height: 1.08,
    layers: [sp('#e0be8c', 1, { c2: '#b8925e' }), ga('#c2863a', 0.85), sp('#e0be8c', 1), ga('#b0702a', 0.8), sp('#d9b47e', 0.9)],
    side: 'glaze', sideColor: '#b97a30', top: { style: 'crunch', color: '#c98c40' },
    drips: { color: '#a86a22', n: 14, len: [0.2, 0.6], thick: 0.07, gloss: true },
    toppings: [{ kind: 'almond', n: 11 }, { kind: 'creamDollop', n: 3, color: '#fff0d4' }, { kind: 'saltFlake', n: 1 }], accent: '#c98c40' },
];

export const CAKES = list.map((r, i) => ({
  ...r,
  height: +(r.height * 0.82).toFixed(3),
  index: i,
  radius: r.radius || (r.shape === 'oval' ? 1.0 : r.shape === 'loaf' ? 0.95 : r.shape === 'squareSmall' ? 0.9 : 1.0),
}));

export const CAKE_COUNT = CAKES.length;
export function getCakeById(id) { return CAKES.find((c) => c.id === id) || null; }
export function getCakeByIndex(i) { return CAKES[((i % CAKES.length) + CAKES.length) % CAKES.length]; }
