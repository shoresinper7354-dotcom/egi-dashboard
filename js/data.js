// 預設資料：釣場座標與朝向為「概估」，請在 App 內修正。
// facing = 釣場面向海的方向（度，0=北、90=東）。maxHs = 可接受的近岸有效浪高（m）。maxGust = 可接受陣風（m/s）。
// access = 交通便利 1–5。cwa = 氣象署潮汐預報要比對的地點名稱關鍵字。
window.EGI_DEFAULTS = {
  spots: [
    { id: 's01', name: '淡水 沙崙、漁人碼頭', area: '北海岸', lat: 25.183, lon: 121.411, facing: 270, type: '漁港', maxHs: 1.2, maxGust: 13, access: 5, cwa: '淡水', note: '季風期避風；河口水色常混濁' },
    { id: 's02', name: '三芝 白沙灣、麟山鼻', area: '北海岸', lat: 25.287, lon: 121.509, facing: 315, type: '磯場', maxHs: 0.8, maxGust: 10, access: 4, cwa: '石門', note: '潮差大' },
    { id: 's03', name: '石門 富基漁港', area: '北海岸', lat: 25.293, lon: 121.537, facing: 0, type: '漁港', maxHs: 1.2, maxGust: 13, access: 4, cwa: '石門', note: '退潮礁盤外露，夜間只站堤防' },
    { id: 's04', name: '石門 老梅', area: '北海岸', lat: 25.288, lon: 121.545, facing: 340, type: '磯場', maxHs: 0.7, maxGust: 10, access: 4, cwa: '石門', note: '礁盤寬，退潮危險' },
    { id: 's05', name: '金山 磺港漁港', area: '北海岸', lat: 25.229, lon: 121.640, facing: 30, type: '漁港', maxHs: 1.2, maxGust: 13, access: 4, cwa: '金山', note: '' },
    { id: 's06', name: '萬里 野柳漁港', area: '北海岸', lat: 25.205, lon: 121.689, facing: 290, type: '漁港', maxHs: 1.2, maxGust: 13, access: 4, cwa: '萬里', note: '地質公園夜間不開放' },
    { id: 's07', name: '萬里 龜吼漁港', area: '北海岸', lat: 25.196, lon: 121.685, facing: 60, type: '漁港', maxHs: 1.2, maxGust: 13, access: 4, cwa: '萬里', note: '' },
    { id: 's08', name: '基隆 外木山、大武崙', area: '基隆', lat: 25.155, lon: 121.710, facing: 0, type: '磯場', maxHs: 0.9, maxGust: 11, access: 5, cwa: '安樂', note: '步道平台與漁港堤防' },
    { id: 's09', name: '基隆 長潭里漁港', area: '基隆', lat: 25.144, lon: 121.800, facing: 20, type: '漁港', maxHs: 1.2, maxGust: 13, access: 4, cwa: '中正', note: '' },
    { id: 's10', name: '基隆 八斗子漁港', area: '基隆', lat: 25.145, lon: 121.792, facing: 20, type: '漁港', maxHs: 1.2, maxGust: 13, access: 5, cwa: '中正', note: '鄰近望海巷潮境保育區（禁止採捕），確認界線' },
    { id: 's11', name: '瑞芳 深澳漁港', area: '東北角', lat: 25.130, lon: 121.819, facing: 0, type: '漁港', maxHs: 1.2, maxGust: 13, access: 4, cwa: '瑞芳', note: '港燈聚魚；不要上消波塊' },
    { id: 's12', name: '瑞芳 鼻頭漁港、鼻頭角', area: '東北角', lat: 25.122, lon: 121.917, facing: 30, type: '磯場', maxHs: 0.8, maxGust: 10, access: 3, cwa: '瑞芳', note: '岬角流強' },
    { id: 's13', name: '貢寮 龍洞灣、龍洞南口', area: '東北角', lat: 25.108, lon: 121.920, facing: 60, type: '磯場', maxHs: 0.8, maxGust: 10, access: 3, cwa: '貢寮', note: '名場，越波風險高' },
    { id: 's14', name: '貢寮 澳底漁港', area: '東北角', lat: 25.050, lon: 121.926, facing: 45, type: '漁港', maxHs: 1.2, maxGust: 13, access: 3, cwa: '貢寮', note: '沙地多，花枝' },
    { id: 's15', name: '貢寮 卯澳、馬崗', area: '東北角', lat: 25.016, lon: 121.993, facing: 90, type: '磯場', maxHs: 0.8, maxGust: 10, access: 3, cwa: '貢寮', note: '' },
    { id: 's16', name: '頭城 大溪、北關', area: '宜蘭北', lat: 24.930, lon: 121.888, facing: 120, type: '漁港', maxHs: 1.2, maxGust: 13, access: 3, cwa: '頭城', note: '季風期常見的避風點' }
  ],
  // 規格：3.5 號出自 YAMASHITA 官方頁（經搜尋摘要轉述）；3.0 號出自第三方整理。請以包裝標示為準並在 App 內改為「已核對」。
  egis: [
    { id: 'e01', name: 'エギ王K ベーシック', size: '3.5', weight: 22, sink: 3.0, type: '標準型', colors: '', verified: false },
    { id: 'e02', name: 'エギ王K シャロー', size: '3.5', weight: 20, sink: 6.0, type: '淺場型', colors: '', verified: false },
    { id: 'e03', name: 'エギ王K ディープ', size: '3.5', weight: 25, sink: 2.0, type: '深場型', colors: '', verified: false },
    { id: 'e04', name: 'エギ王K ベーシック', size: '3.0', weight: 15, sink: 3.0, type: '標準型', colors: '', verified: false }
  ]
};
