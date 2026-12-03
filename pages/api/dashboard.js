/**
 * pages/api/dashboard.js — v7 (멀티 브랜드)
 * GET /api/dashboard?brand=samdae500|mxssive&startDate=&endDate=&level=
 */
import axios from 'axios';
import { resolveBrand, SNS_REGEX } from '../../lib/brandEnv';
import { parseUtm, allocateRevenue, getAdLinkTags } from '../../lib/ga4Match';

export const config = { maxDuration: 60 };

const META_BASE = 'https://graph.facebook.com/v20.0';
const BASE_STATUSES = ['ACTIVE','PAUSED','DELETED','ARCHIVED','IN_PROCESS','WITH_ISSUES'];
const ALL_STATUSES = {
  campaign: BASE_STATUSES,
  adset: [...BASE_STATUSES, 'CAMPAIGN_PAUSED'],
  ad: [...BASE_STATUSES, 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'DISAPPROVED', 'PENDING_REVIEW', 'PREAPPROVED', 'PENDING_BILLING_INFO'],
};

async function getGA4AccessToken() {
  const { GA4_CLIENT_ID, GA4_CLIENT_SECRET, GA4_REFRESH_TOKEN } = process.env;
  const { data } = await axios.post('https://oauth2.googleapis.com/token', {
    client_id: GA4_CLIENT_ID, client_secret: GA4_CLIENT_SECRET,
    refresh_token: GA4_REFRESH_TOKEN, grant_type: 'refresh_token',
  });
  return data.access_token;
}

// 페이지 넘김은 paging.next URL 대신 원래 파라미터 + after 커서로 다시 요청
// (삭제·보관 상태 필터가 들어간 next URL은 메타가 'Invalid parameter'로 거절함)
async function fetchMetaPages(url, params) {
  const all = [];
  let after;
  for (let i = 0; i < 200; i++) {
    const res = await axios.get(url, { params: { ...params, ...(after ? { after } : {}) }, timeout: 60000 });
    all.push(...(res.data.data || []));
    after = res.data.paging?.next ? res.data.paging?.cursors?.after : null;
    if (!after) break;
  }
  return all;
}

// 큰 조회(긴 기간 × 많은 광고)는 메타가 동기 조회를 거절(subcode 1487534) → 비동기 리포트로 재시도
async function fetchInsightsAsync(url, params) {
  const { data: job } = await axios.post(url, null, { params, timeout: 30000 });
  const id = job.report_run_id;
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, i < 5 ? 1000 : 2000));
    const { data: st } = await axios.get(`${META_BASE}/${id}`, { params: { access_token: params.access_token }, timeout: 15000 });
    if (st.async_status === 'Job Completed') break;
    if (st.async_status === 'Job Failed' || st.async_status === 'Job Skipped') throw new Error('메타 비동기 리포트 실패');
  }
  return fetchMetaPages(`${META_BASE}/${id}/insights`, { access_token: params.access_token, limit: 500 });
}

// 긴 기간은 31일 단위로 나눠 동시에 조회한 뒤 합침 (메타가 큰 동기 조회를 거절·지연시키는 문제)
function splitRange31(startDate, endDate) {
  const out = [];
  let s = new Date(startDate + 'T00:00:00Z');
  const e = new Date(endDate + 'T00:00:00Z');
  while (s <= e) {
    const c = new Date(Math.min(e.getTime(), s.getTime() + 30 * 86400000));
    out.push([s.toISOString().slice(0, 10), c.toISOString().slice(0, 10)]);
    s = new Date(c.getTime() + 86400000);
  }
  return out;
}

async function getMetaInsights(cfg, level, startDate, endDate, { withReach = true } = {}) {
  const fields = [
    'campaign_id','campaign_name',
    ...(level !== 'campaign' ? ['adset_id','adset_name'] : []),
    ...(level === 'ad' ? ['ad_id','ad_name'] : []),
    'spend', ...(withReach ? ['reach'] : []), 'impressions','inline_link_clicks',
  ].join(',');
  // 상태 무관 전부 (꺼진·삭제·보관 포함) — 과거 기간 광고비가 빠지지 않게. 단위별 광고비 합계가 일치해야 함
  const statusField = { campaign:'campaign.effective_status', adset:'adset.effective_status', ad:'ad.effective_status' }[level];
  const url = `${META_BASE}/act_${cfg.adAccountId}/insights`;
  const baseParams = {
    level, fields,
    filtering: JSON.stringify([{ field: statusField, operator: 'IN', value: ALL_STATUSES[level] }]),
    limit: 500, access_token: cfg.metaToken,
  };
  // 캠페인·세트 단위나 짧은 기간은 한 번에 조회 (호출 수 최소화)
  // 광고 단위 + 45일 초과는 메타가 오래 붙잡다 거절(1487534)하므로 처음부터 31일 단위로 나눔
  const days = (new Date(endDate) - new Date(startDate)) / 86400000 + 1;
  if (!(level === 'ad' && days > 45)) {
    try {
      return await fetchMetaPages(url, { ...baseParams, time_range: JSON.stringify({ since: startDate, until: endDate }) });
    } catch (e) {
      if (e?.response?.data?.error?.error_subcode !== 1487534) throw e;
    }
  }
  const ranges = splitRange31(startDate, endDate);
  const chunks = [];
  for (let i = 0; i < ranges.length; i += 13) { // 1년치(12~13구간)를 한 번에 — 함수 시간 제한(약 10초) 안에 끝내기
    chunks.push(...await Promise.all(ranges.slice(i, i + 13).map(([since, until]) =>
      fetchMetaPages(url, { ...baseParams, time_range: JSON.stringify({ since, until }) }))));
  }
  if (chunks.length === 1) return chunks[0];
  // 같은 캠페인/세트/광고 합치기 (도달은 기간별 합 — 기간이 길면 실제보다 크게 나올 수 있음)
  const idKey = { campaign: 'campaign_id', adset: 'adset_id', ad: 'ad_id' }[level];
  const m = new Map();
  chunks.flat().forEach(r => {
    const k = r[idKey];
    const cur = m.get(k);
    if (!cur) { m.set(k, { ...r }); return; }
    ['spend', 'reach', 'impressions', 'inline_link_clicks'].forEach(f => {
      if (r[f] != null) cur[f] = String((parseFloat(cur[f]) || 0) + (parseFloat(r[f]) || 0));
    });
  });
  return [...m.values()];
}

// 비디오 ID → 고화질 썸네일 + 재생 소스
async function getVideoAsset(videoId, token) {
  try {
    const res = await axios.get(`${META_BASE}/${videoId}`, {
      params: { fields: 'thumbnails,source,permalink_url,picture', access_token: token },
      timeout: 15000,
    });
    const thumbs = res.data?.thumbnails?.data || [];
    const best = thumbs.length
      ? thumbs.reduce((a, b) => ((b.width || 0) > (a.width || 0) ? b : a), thumbs[0])
      : null;
    return {
      thumb: best?.uri || res.data?.picture || null,
      source: res.data?.source || null,
      permalink: res.data?.permalink_url || null,
    };
  } catch {
    return { thumb: null, source: null, permalink: null };
  }
}

// image_hash → 원본 이미지 URL (adimages 조회)
async function getImageByHash(hashes, cfg) {
  const out = {};
  const list = [...new Set(hashes.filter(Boolean))];
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    try {
      const res = await axios.get(`${META_BASE}/act_${cfg.adAccountId}/adimages`, {
        params: {
          hashes: JSON.stringify(chunk),
          fields: 'hash,permalink_url,url,width,height',
          access_token: cfg.metaToken,
        },
        timeout: 20000,
      });
      (res.data.data || []).forEach(img => {
        out[img.hash] = img.permalink_url || img.url || null;
      });
    } catch {}
  }
  return out;
}

async function getMetaCreatives(cfg) {
  const token = cfg.metaToken;
  const ads = await fetchMetaPages(`${META_BASE}/act_${cfg.adAccountId}/ads`, {
    fields: [
      'id',
      'creative{id,name,image_url,thumbnail_url,image_hash,video_id,' +
      'object_story_spec{video_data{image_url,video_id},link_data{picture,image_hash}},' +
      'asset_feed_spec{images{hash,url},videos{video_id,thumbnail_url}}}',
    ].join(','),
    thumbnail_width: 1080,
    thumbnail_height: 1080,
    filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }]),
    limit: 100,
    access_token: token,
  });

  // 수집
  const hashes = [];
  const videoIds = [];
  const parsed = ads.map(a => {
    const c = a.creative || {};
    const oss = c.object_story_spec || {};
    const afs = c.asset_feed_spec || {};

    const hash =
      c.image_hash ||
      oss.link_data?.image_hash ||
      afs.images?.[0]?.hash ||
      null;
    const videoId =
      c.video_id ||
      oss.video_data?.video_id ||
      afs.videos?.[0]?.video_id ||
      null;
    const directImage =
      c.image_url ||
      oss.video_data?.image_url ||
      oss.link_data?.picture ||
      afs.images?.[0]?.url ||
      null;

    if (hash) hashes.push(hash);
    if (videoId) videoIds.push(videoId);
    return { adId: a.id, hash, videoId, directImage, thumb: c.thumbnail_url || null };
  });

  const [hashMap, videoEntries] = await Promise.all([
    getImageByHash(hashes, cfg),
    Promise.all([...new Set(videoIds)].map(async id => [id, await getVideoAsset(id, token)])),
  ]);
  const videoMap = Object.fromEntries(videoEntries);

  return Object.fromEntries(parsed.map(p => {
    const v = p.videoId ? videoMap[p.videoId] : null;
    // 큰 화면용 원본 (해시 원본 > 크리에이티브 이미지 > 비디오 썸네일 > 작은 썸네일)
    const full =
      (p.hash && hashMap[p.hash]) ||
      p.directImage ||
      v?.thumb ||
      p.thumb ||
      null;
    // 리스트용 (작아도 되지만 이왕이면 원본)
    const thumb = full || p.thumb || null;
    return [p.adId, {
      thumb,
      full,
      videoId: p.videoId || null,
      videoSource: v?.source || null,
      permalink: v?.permalink || null,
    }];
  }));
}

async function getAdsetBudgets(cfg) {
  const adsets = await fetchMetaPages(`${META_BASE}/act_${cfg.adAccountId}/adsets`, {
    fields: 'id,daily_budget',
    filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }]),
    limit: 100, access_token: cfg.metaToken,
  });
  return Object.fromEntries(adsets.map(a => [a.id, parseInt(a.daily_budget) || 0]));
}

// 캠페인/소재별 GA4 매출 — 카드의 'DA 광고매출'과 같은 기준(SNS 소스 + cpm/paid 매체)만 사용
async function getGA4Revenue(cfg, startDate, endDate, ga4Token) {
  const { data } = await axios.post(
    `https://analyticsdata.googleapis.com/v1beta/properties/${cfg.ga4PropertyId}:runReport`,
    {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: 'sessionCampaignName' }, { name: 'sessionManualAdContent' }, { name: 'sessionSourceMedium' }],
      metrics: [{ name: 'purchaseRevenue' }],
      dimensionFilter: { filter: { fieldName: 'sessionSourceMedium', stringFilter: { matchType: 'FULL_REGEXP', value: SNS_REGEX } } },
      limit: 100000,
    },
    { headers: { Authorization: `Bearer ${ga4Token}` }, timeout: 30000 }
  );
  const agg = {};
  (data.rows || []).forEach(r => {
    const medium = (r.dimensionValues[2].value.toLowerCase().split(' / ')[1] || '');
    if (!(medium.includes('cpm') || medium.includes('paid'))) return;
    const rev = parseFloat(r.metricValues[0].value) || 0;
    if (!rev) return;
    const k = r.dimensionValues[0].value + '\u0001' + r.dimensionValues[1].value;
    agg[k] = agg[k] || { campaign: r.dimensionValues[0].value, ad: r.dimensionValues[1].value, revenue: 0 };
    agg[k].revenue += rev;
  });
  return Object.values(agg);
}

async function getGA4RevenueSplit(cfg, startDate, endDate, ga4Token) {
  const { data } = await axios.post(
    `https://analyticsdata.googleapis.com/v1beta/properties/${cfg.ga4PropertyId}:runReport`,
    {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: 'sessionSourceMedium' }],
      metrics: [{ name: 'purchaseRevenue' }],
      dimensionFilter: {
        filter: {
          fieldName: 'sessionSourceMedium',
          stringFilter: { matchType: 'FULL_REGEXP', value: SNS_REGEX },
        },
      },
    },
    { headers: { Authorization: `Bearer ${ga4Token}` }, timeout: 30000 }
  );
  let adRevenue = 0, viralRevenue = 0;
  (data.rows || []).forEach(r => {
    const sm = r.dimensionValues[0].value.toLowerCase();
    const medium = sm.split(' / ')[1] || '';
    const rev = parseFloat(r.metricValues[0].value) || 0;
    // cpm = 수동 UTM, paid = 메타 자동 태그(ig/paid — 상품태그·샵 경유 등) → 둘 다 유료 광고 매출
    if (medium.includes('cpm') || medium.includes('paid')) adRevenue += rev;
    else viralRevenue += rev;
  });
  return { adRevenue, viralRevenue };
}

function calcRoas(revenue, spend) {
  return spend > 0 ? Math.round((revenue / spend) * 100 * 10) / 10 : 0;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end();
  const { startDate, endDate, level = 'campaign', brand = 'samdae500' } = req.query;
  if (!startDate || !endDate) return res.status(400).json({ error: '날짜를 선택해주세요.' });

  const cfg = resolveBrand(brand);
  if (cfg.missing.length > 0)
    return res.status(500).json({ error: `환경변수 미설정: ${cfg.missing.join(', ')}` });

  try {
    // 지난 기간은 결과가 안 바뀌므로 15분 캐시 (메타 API 호출 한도 보호)
    const todayKst = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    if (endDate < todayKst && !req.query.debug) res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
    const t0 = Date.now(); const timing = {};
    const lap = k => { timing[k] = Date.now() - t0; };
    const ga4Token = await getGA4AccessToken();
    const [adInsights, ga4Data, revenueSplit, thumbnails, budgets, levelInsightsPre] = await Promise.all([
      getMetaInsights(cfg, 'ad', startDate, endDate, { withReach: level === 'ad' }).then(r => (lap('metaAd'), r)),
      getGA4Revenue(cfg, startDate, endDate, ga4Token).then(r => (lap('ga4'), r)),
      getGA4RevenueSplit(cfg, startDate, endDate, ga4Token),
      level === 'ad' ? getMetaCreatives(cfg) : Promise.resolve({}),
      level === 'adset' ? getAdsetBudgets(cfg) : Promise.resolve({}),
      level !== 'ad' ? getMetaInsights(cfg, level, startDate, endDate).then(r => (lap('metaLevel'), r)) : Promise.resolve(null),
    ]);

    // 링크 UTM은 이름·ID로 바로 안 붙는 GA4 매출이 있을 때, 그 후보가 될 광고만 조회 (속도)
    const directKeys = new Set(ga4Data.map(g => g.ad));
    const needUtm = ga4Data.some(g => !adInsights.some(a => a.ad_id === g.ad || a.ad_name === g.ad));
    const tagTargets = needUtm ? adInsights.filter(a => !directKeys.has(a.ad_name) && !directKeys.has(a.ad_id) && (parseFloat(a.spend) || 0) > 0) : [];
    const linkTags = tagTargets.length ? await getAdLinkTags(tagTargets.map(a => a.ad_id), cfg.metaToken) : {};
    lap('linkTags');
    const utmByAd = Object.fromEntries(Object.entries(linkTags).map(([id, t]) => [id, parseUtm(t)]));
    const alloc = allocateRevenue(ga4Data,
      adInsights.map(ad => ({ adId: ad.ad_id, campaignName: ad.campaign_name, adName: ad.ad_name, spend: parseFloat(ad.spend) || 0 })),
      utmByAd);
    const adWithRevenue = adInsights.map(ad => ({ ...ad, revenue: alloc.byAd[ad.ad_id] || 0 }));
    // DA 광고매출 중 어떤 광고에도 연결 못 한 금액 (UTM 누락·이름 불일치) — 표 합계 + 이 금액 = DA 광고매출(±GA4 반올림)
    const unmatchedRevenue = Math.round(alloc.unmatched);
    const dbg = req.query.debug ? { timing, ads: adInsights.length, tagTargets: tagTargets.length } : undefined;

    if (level === 'ad') {
      const data = adWithRevenue.map(ad => ({
        id: ad.ad_id, name: ad.ad_name,
        campaignName: ad.campaign_name, adsetName: ad.adset_name, adsetId: ad.adset_id,
        spend: parseFloat(ad.spend)||0, revenue: ad.revenue,
        roas: calcRoas(ad.revenue, parseFloat(ad.spend)||0),
        reach: parseInt(ad.reach)||0, impressions: parseInt(ad.impressions)||0,
        clicks: parseInt(ad.inline_link_clicks)||0,
        thumbnail: thumbnails[ad.ad_id]?.thumb || null,
        fullImage: thumbnails[ad.ad_id]?.full || null,
        videoSource: thumbnails[ad.ad_id]?.videoSource || null,
        videoId: thumbnails[ad.ad_id]?.videoId || null,
        permalink: thumbnails[ad.ad_id]?.permalink || null,
      }));
      return res.json({ data, ...revenueSplit, unmatchedRevenue, dbg });
    }

    const levelInsights = levelInsightsPre;
    const revenueMap = {};
    adWithRevenue.forEach(ad => {
      const key = level === 'adset' ? ad.adset_id : ad.campaign_id;
      revenueMap[key] = (revenueMap[key]||0) + ad.revenue;
    });

    const data = levelInsights.map(item => {
      const id = level === 'adset' ? item.adset_id : item.campaign_id;
      const revenue = revenueMap[id]||0, spend = parseFloat(item.spend)||0;
      return {
        id, name: level==='adset' ? item.adset_name : item.campaign_name,
        campaignName: item.campaign_name, adsetName: level==='adset'?item.adset_name:null,
        spend, revenue, roas: calcRoas(revenue, spend),
        reach: parseInt(item.reach)||0, impressions: parseInt(item.impressions)||0,
        clicks: parseInt(item.inline_link_clicks)||0,
        dailyBudget: level==='adset'?(budgets[item.adset_id]||0):null,
        thumbnail: null,
      };
    });
    res.json({ data, ...revenueSplit, unmatchedRevenue, dbg });
  } catch (err) {
    console.error('[dashboard API error]', err?.response?.data || err.message);
    res.status(req.query.debug ? 200 : 500).json({ error: err?.response?.data?.error?.message || err?.message || '오류 발생', where: err?.config?.url?.split('?')[0]?.slice(-60), detail: req.query.debug ? { ...(err?.response?.data?.error || {}), params: err?.config?.params && { ...err.config.params, access_token: undefined } } : undefined });
  }
}
