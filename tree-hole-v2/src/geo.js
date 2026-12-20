const PRIVATE_IP_PATTERNS = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^fe80:/i,
];

const REGION_NAMES = new Map(
  Object.entries({
    beijing: '北京',
    tianjin: '天津',
    hebei: '河北',
    shanxi: '山西',
    'inner mongolia': '内蒙古',
    neimenggu: '内蒙古',
    liaoning: '辽宁',
    jilin: '吉林',
    heilongjiang: '黑龙江',
    shanghai: '上海',
    jiangsu: '江苏',
    zhejiang: '浙江',
    anhui: '安徽',
    fujian: '福建',
    jiangxi: '江西',
    shandong: '山东',
    henan: '河南',
    hubei: '湖北',
    hunan: '湖南',
    guangdong: '广东',
    guangxi: '广西',
    hainan: '海南',
    chongqing: '重庆',
    sichuan: '四川',
    guizhou: '贵州',
    yunnan: '云南',
    tibet: '西藏',
    xizang: '西藏',
    shaanxi: '陕西',
    gansu: '甘肃',
    qinghai: '青海',
    ningxia: '宁夏',
    xinjiang: '新疆',
    'hong kong': '香港',
    hongkong: '香港',
    macau: '澳门',
    macao: '澳门',
    taiwan: '台湾',
    singapore: '新加坡',
    malaysia: '马来西亚',
    japan: '日本',
    'south korea': '韩国',
    korea: '韩国',
    'united states': '美国',
    usa: '美国',
    'united kingdom': '英国',
    uk: '英国',
    australia: '澳大利亚',
    canada: '加拿大',
    germany: '德国',
    france: '法国',
    thailand: '泰国',
    vietnam: '越南',
    philippines: '菲律宾',
    indonesia: '印度尼西亚',
    india: '印度',
    russia: '俄罗斯',
  }),
);

const locationCache = new Map();

function getClientIp(request) {
  const forwarded = request.headers['x-forwarded-for'];
  const rawIp =
    request.headers['cf-connecting-ip'] ||
    request.headers['x-real-ip'] ||
    (typeof forwarded === 'string' ? forwarded.split(',')[0] : '') ||
    request.socket?.remoteAddress ||
    '';

  return normalizeIp(rawIp);
}

function normalizeIp(value) {
  let ip = String(value || '').trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
  }
  if (ip === '::1') {
    return '127.0.0.1';
  }
  return ip;
}

function isPrivateIp(ip) {
  return !ip || PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(ip));
}

function maskIp(ip) {
  if (!ip || isPrivateIp(ip)) {
    return '本地访问';
  }

  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    return `${parts.slice(0, 2).join(':')}:*:*`;
  }

  const parts = ip.split('.');
  if (parts.length !== 4) {
    return 'IP 已隐藏';
  }
  return `${parts[0]}.${parts[1]}.*.*`;
}

async function lookupIpLocation(ip, enabled = true) {
  const fallback = {
    province: isPrivateIp(ip) ? '本地网络' : '未知',
    masked: maskIp(ip),
  };

  if (!enabled || isPrivateIp(ip)) {
    return fallback;
  }

  const cachedProvince = locationCache.get(ip);
  if (cachedProvince) {
    return { province: cachedProvince, masked: maskIp(ip) };
  }

  const providers = [
    async () => {
      const data = await fetchJson(`https://ipwho.is/${encodeURIComponent(ip)}?lang=zh-CN`);
      if (!data?.success) {
        throw new Error('Location lookup failed');
      }
      return data.country_code === 'CN'
        ? data.region || data.city
        : data.country || data.region || data.city;
    },
    async () => {
      const data = await fetchJson(
        `http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,country,countryCode,regionName,city`,
      );
      if (data?.status !== 'success') {
        throw new Error('Location lookup failed');
      }
      return data.countryCode === 'CN'
        ? data.regionName || data.city
        : data.country || data.regionName || data.city;
    },
    async () => {
      const data = await fetchJson(`https://ipapi.co/${encodeURIComponent(ip)}/json/`);
      if (data?.error) {
        throw new Error('Location lookup failed');
      }
      return data.country_code === 'CN'
        ? data.region || data.city
        : data.country_name || data.region || data.city;
    },
  ];

  try {
    const province = await Promise.any(
      providers.map(async (provider) => {
        const value = await provider();
        if (!value) {
          throw new Error('No province returned');
        }
        return normalizeRegionName(value);
      }),
    );
    if (province && province !== '未知') {
      locationCache.set(ip, province);
      return { province, masked: maskIp(ip) };
    }
  } catch {
    // All providers failed or rate-limited; posting still succeeds with an unknown province.
  }

  return fallback;
}

function normalizeRegionName(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return '未知';
  }

  const chineseClean = raw
    .replace(/(壮族|回族|维吾尔)自治区$/, '')
    .replace(/特别行政区$/, '')
    .replace(/自治区$/, '')
    .replace(/省$|市$/, '')
    .trim();
  if (/[\u3400-\u9fff]/.test(chineseClean)) {
    return chineseClean;
  }

  const key = raw
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/\b(province|municipality|autonomous region|region|state|country)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return REGION_NAMES.get(key) || raw;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(2800),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'TreeHoleCourseApp/2.0',
    },
  });
  if (!response.ok) {
    throw new Error(`Location service returned ${response.status}`);
  }
  return response.json();
}

module.exports = {
  getClientIp,
  lookupIpLocation,
  normalizeIp,
  maskIp,
  normalizeRegionName,
};
